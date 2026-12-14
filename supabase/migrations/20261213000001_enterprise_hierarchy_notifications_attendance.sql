-- ============================================================================
-- TechStood EdTech Platform - Enterprise Hierarchy, Notifications & Attendance
-- ============================================================================
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/tijglddlmatjzlyiaaqa/sql/new
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. STRICT ROLE HIERARCHY (Admin-only role promotion & Admin-only batch CRUD)
-- ----------------------------------------------------------------------------

-- All new self-signups strictly default to 'student'
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone, avatar_url, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.phone, NEW.raw_user_meta_data ->> 'phone'),
    NEW.raw_user_meta_data ->> 'avatar_url',
    'student' 
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = CASE
      WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name
      ELSE public.profiles.full_name
    END,
    email = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone);

  RETURN NEW;
END;
$$;

-- Drop testing role-switcher RPC
DROP FUNCTION IF EXISTS public.switch_my_test_role(text);

-- Restore strict anti-escalation trigger: only Admins (or service_role) can change profiles.role
CREATE OR REPLACE FUNCTION public.prevent_role_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text;
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF auth.uid() IS NOT NULL THEN
      SELECT role INTO actor_role FROM public.profiles WHERE id = auth.uid();
      IF actor_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'Only administrators may change user roles';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_self_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_self_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_role_self_escalation();

-- Courses CRUD strictly restricted to Admin (Teachers can only view their assigned courses)
DROP POLICY IF EXISTS "courses_insert_teacher_or_admin" ON public.courses;
DROP POLICY IF EXISTS "courses_update_owner_or_admin" ON public.courses;
DROP POLICY IF EXISTS "courses_delete_owner_or_admin" ON public.courses;

CREATE POLICY "courses_insert_admin_only"
  ON public.courses FOR INSERT
  WITH CHECK (public.current_user_role() = 'admin');

CREATE POLICY "courses_update_admin_only"
  ON public.courses FOR UPDATE
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

CREATE POLICY "courses_delete_admin_only"
  ON public.courses FOR DELETE
  USING (public.current_user_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 2. SUBJECT & CHAPTER ORGANIZATION FOR RECORDED LESSONS
-- ----------------------------------------------------------------------------

ALTER TABLE public.recorded_lessons
  ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS chapter text NOT NULL DEFAULT '';

DROP FUNCTION IF EXISTS public.get_course_curriculum_preview(uuid);
CREATE FUNCTION public.get_course_curriculum_preview(p_course_id uuid)
RETURNS TABLE (
  id uuid,
  title text,
  subject text,
  chapter text,
  duration integer,
  order_index integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT rl.id, rl.title, rl.subject, rl.chapter, rl.duration, rl.order_index
  FROM public.recorded_lessons rl
  JOIN public.courses c ON c.id = rl.course_id
  WHERE rl.course_id = p_course_id
    AND (
      c.is_published = true
      OR c.teacher_id = auth.uid()
      OR public.is_enrolled(c.id)
      OR public.current_user_role() = 'admin'
    )
  ORDER BY rl.order_index ASC, rl.created_at ASC;
$$;

-- ----------------------------------------------------------------------------
-- 3. REAL-TIME IN-APP NOTIFICATIONS TABLE & TRIGGERS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  type text NOT NULL
    CHECK (type IN ('live_started', 'new_lecture', 'batch_assigned', 'announcement')),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own_or_broadcast" ON public.notifications;
CREATE POLICY "notifications_select_own_or_broadcast"
  ON public.notifications FOR SELECT
  USING (
    user_id = auth.uid()
    OR (
      user_id IS NULL
      AND (
        course_id IS NULL
        OR public.is_enrolled(course_id)
        OR public.is_course_teacher(course_id)
        OR public.current_user_role() = 'admin'
      )
    )
  );

DROP POLICY IF EXISTS "notifications_update_own_read" ON public.notifications;
CREATE POLICY "notifications_update_own_read"
  ON public.notifications FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "notifications_insert_teacher_or_admin" ON public.notifications;
CREATE POLICY "notifications_insert_teacher_or_admin"
  ON public.notifications FOR INSERT
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR (
      course_id IS NOT NULL
      AND public.is_course_teacher(course_id)
    )
  );

-- Trigger 1: Notify Teacher when Admin assigns a Batch to them
CREATE OR REPLACE FUNCTION public.notify_teacher_on_batch_assigned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.teacher_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.teacher_id IS DISTINCT FROM OLD.teacher_id AND NEW.teacher_id IS NOT NULL) THEN
    INSERT INTO public.notifications (user_id, course_id, title, message, type)
    VALUES (
      NEW.teacher_id,
      NEW.id,
      'New Batch Assigned',
      'Admin assigned you to teach "' || NEW.title || '".',
      'batch_assigned'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_teacher_batch_assigned ON public.courses;
CREATE TRIGGER trg_notify_teacher_batch_assigned
  AFTER INSERT OR UPDATE OF teacher_id ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_teacher_on_batch_assigned();

-- Trigger 2: Notify Enrolled Students when a Live Class starts (`status` -> `'live'`)
CREATE OR REPLACE FUNCTION public.notify_students_on_live_started()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course_title text;
BEGIN
  IF NEW.status = 'live' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'live') THEN
    SELECT title INTO v_course_title FROM public.courses WHERE id = NEW.course_id;

    INSERT INTO public.notifications (user_id, course_id, title, message, type)
    SELECT
      e.user_id,
      NEW.course_id,
      'Live Class Started!',
      '"' || NEW.title || '" is LIVE now in ' || COALESCE(v_course_title, 'your batch') || '.',
      'live_started'
    FROM public.enrollments e
    WHERE e.course_id = NEW.course_id
      AND e.status = 'active';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_students_live_started ON public.live_sessions;
CREATE TRIGGER trg_notify_students_live_started
  AFTER INSERT OR UPDATE OF status ON public.live_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_students_on_live_started();

-- Trigger 3: Notify Enrolled Students when a Recorded Lecture / PDF is uploaded
CREATE OR REPLACE FUNCTION public.notify_students_on_new_lecture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course_title text;
BEGIN
  SELECT title INTO v_course_title FROM public.courses WHERE id = NEW.course_id;

  INSERT INTO public.notifications (user_id, course_id, title, message, type)
  SELECT
    e.user_id,
    NEW.course_id,
    'New Lecture Uploaded',
    'New class "' || NEW.title || '" added to ' || COALESCE(v_course_title, 'your batch') || '.',
    'new_lecture'
  FROM public.enrollments e
  WHERE e.course_id = NEW.course_id
    AND e.status = 'active';

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_students_new_lecture ON public.recorded_lessons;
CREATE TRIGGER trg_notify_students_new_lecture
  AFTER INSERT ON public.recorded_lessons
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_students_on_new_lecture();

-- ----------------------------------------------------------------------------
-- 4. TEACHER & STUDENT LIVE ATTENDANCE TABLE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.session_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'student'
    CHECK (role IN ('student', 'teacher', 'admin')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  status text NOT NULL DEFAULT 'present'
    CHECK (status IN ('present', 'left')),
  UNIQUE (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_session_attendance_session
  ON public.session_attendance (session_id, role);

CREATE INDEX IF NOT EXISTS idx_session_attendance_user
  ON public.session_attendance (user_id, course_id);

ALTER TABLE public.session_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "attendance_select_own_teacher_admin" ON public.session_attendance;
CREATE POLICY "attendance_select_own_teacher_admin"
  ON public.session_attendance FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "attendance_insert_own" ON public.session_attendance;
CREATE POLICY "attendance_insert_own"
  ON public.session_attendance FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.is_enrolled(course_id)
      OR public.is_course_teacher(course_id)
      OR public.current_user_role() = 'admin'
    )
  );

DROP POLICY IF EXISTS "attendance_update_own" ON public.session_attendance;
CREATE POLICY "attendance_update_own"
  ON public.session_attendance FOR UPDATE
  USING (user_id = auth.uid() OR public.current_user_role() = 'admin')
  WITH CHECK (user_id = auth.uid() OR public.current_user_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 5. REALTIME FOR NOTIFICATIONS & ATTENDANCE
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'session_attendance'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.session_attendance;
  END IF;
END $$;
