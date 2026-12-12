-- ============================================================================
-- TechStood EdTech Platform - Initial Supabase PostgreSQL Schema & RLS
-- ============================================================================
-- Run this migration in the Supabase SQL Editor or via `supabase db push`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

-- Profiles (linked 1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL UNIQUE,
  phone text,
  avatar_url text,
  role text NOT NULL DEFAULT 'student'
    CHECK (role IN ('student', 'teacher', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Courses / Batches
CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  thumbnail_url text,
  price numeric(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Student Enrollments (unlocked via Razorpay backend verification / webhook)
CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  payment_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'refunded', 'failed')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);

-- Live Classroom Sessions (100ms Stage + Audience)
CREATE TABLE IF NOT EXISTS public.live_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  hms_room_id text,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'ended')),
  recording_url text
);

-- Recorded VOD Lessons (Bunny.net Stream + PDF Notes)
CREATE TABLE IF NOT EXISTS public.recorded_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  bunny_video_id text NOT NULL,
  duration integer NOT NULL DEFAULT 0 CHECK (duration >= 0),
  pdf_notes_url text,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Live Classroom MCQ Polls
CREATE TABLE IF NOT EXISTS public.session_polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  question text NOT NULL,
  options_json jsonb NOT NULL,
  correct_option text,
  is_active boolean NOT NULL DEFAULT true
);

-- Live Poll Votes (1 vote per student per poll for real-time % bars)
CREATE TABLE IF NOT EXISTS public.poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.session_polls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  selected_option text NOT NULL,
  voted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_courses_published_teacher
  ON public.courses (is_published, teacher_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_user_course_status
  ON public.enrollments (user_id, course_id, status);

CREATE INDEX IF NOT EXISTS idx_live_sessions_course_status
  ON public.live_sessions (course_id, status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_recorded_lessons_course_order
  ON public.recorded_lessons (course_id, order_index);

CREATE INDEX IF NOT EXISTS idx_session_polls_session_active
  ON public.session_polls (session_id, is_active);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll
  ON public.poll_votes (poll_id);

-- ----------------------------------------------------------------------------
-- 3. AUTH TRIGGERS & ROLE PROTECTION
-- ----------------------------------------------------------------------------

-- Automatically create a student profile when a new auth.users row is created.
-- Role is always forced to 'student' on self-signup to prevent privilege escalation.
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
    NEW.phone,
    NEW.raw_user_meta_data ->> 'avatar_url',
    'student'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admin users from escalating their own role via direct Supabase client updates.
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
        RAISE EXCEPTION 'Only administrators may modify user roles';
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

-- ----------------------------------------------------------------------------
-- 4. RLS HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_enrolled(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments
    WHERE user_id = auth.uid()
      AND course_id = p_course_id
      AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_course_teacher(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.courses
    WHERE id = p_course_id
      AND teacher_id = auth.uid()
  );
$$;

-- ----------------------------------------------------------------------------
-- 5. ENABLE ROW LEVEL SECURITY & POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recorded_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;

-- PROFILES
CREATE POLICY "profiles_select_own_teacher_or_admin"
  ON public.profiles FOR SELECT
  USING (
    id = auth.uid()
    OR role = 'teacher'
    OR public.current_user_role() = 'admin'
  );

CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  USING (id = auth.uid() OR public.current_user_role() = 'admin')
  WITH CHECK (id = auth.uid() OR public.current_user_role() = 'admin');

-- COURSES
CREATE POLICY "courses_select_published_enrolled_teacher_admin"
  ON public.courses FOR SELECT
  USING (
    is_published = true
    OR teacher_id = auth.uid()
    OR public.is_enrolled(id)
    OR public.current_user_role() = 'admin'
  );

CREATE POLICY "courses_insert_teacher_or_admin"
  ON public.courses FOR INSERT
  WITH CHECK (
    public.current_user_role() IN ('teacher', 'admin')
    AND (teacher_id = auth.uid() OR public.current_user_role() = 'admin')
  );

CREATE POLICY "courses_update_owner_or_admin"
  ON public.courses FOR UPDATE
  USING (
    (teacher_id = auth.uid() AND public.current_user_role() = 'teacher')
    OR public.current_user_role() = 'admin'
  )
  WITH CHECK (
    (teacher_id = auth.uid() AND public.current_user_role() = 'teacher')
    OR public.current_user_role() = 'admin'
  );

CREATE POLICY "courses_delete_owner_or_admin"
  ON public.courses FOR DELETE
  USING (
    (teacher_id = auth.uid() AND public.current_user_role() = 'teacher')
    OR public.current_user_role() = 'admin'
  );

-- ENROLLMENTS (Inserts/Updates done strictly by Node.js service_role or Admin)
CREATE POLICY "enrollments_select_own_teacher_or_admin"
  ON public.enrollments FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

CREATE POLICY "enrollments_admin_manage"
  ON public.enrollments FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- LIVE SESSIONS
CREATE POLICY "live_sessions_select_marketplace_or_enrolled"
  ON public.live_sessions FOR SELECT
  USING (
    public.is_enrolled(course_id)
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_id AND c.is_published = true
    )
  );

CREATE POLICY "live_sessions_manage_teacher_or_admin"
  ON public.live_sessions FOR ALL
  USING (
    public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  )
  WITH CHECK (
    public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

-- RECORDED LESSONS (Strictly hidden from unenrolled students)
CREATE POLICY "recorded_lessons_select_enrolled_teacher_admin"
  ON public.recorded_lessons FOR SELECT
  USING (
    public.is_enrolled(course_id)
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

CREATE POLICY "recorded_lessons_manage_teacher_or_admin"
  ON public.recorded_lessons FOR ALL
  USING (
    public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  )
  WITH CHECK (
    public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

-- SESSION POLLS
CREATE POLICY "session_polls_select_enrolled_teacher_admin"
  ON public.session_polls FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.live_sessions ls
      WHERE ls.id = session_id
        AND (
          public.is_enrolled(ls.course_id)
          OR public.is_course_teacher(ls.course_id)
          OR public.current_user_role() = 'admin'
        )
    )
  );

CREATE POLICY "session_polls_manage_teacher_or_admin"
  ON public.session_polls FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.live_sessions ls
      WHERE ls.id = session_id
        AND (
          public.is_course_teacher(ls.course_id)
          OR public.current_user_role() = 'admin'
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.live_sessions ls
      WHERE ls.id = session_id
        AND (
          public.is_course_teacher(ls.course_id)
          OR public.current_user_role() = 'admin'
        )
    )
  );

-- POLL VOTES
CREATE POLICY "poll_votes_select_enrolled_teacher_admin"
  ON public.poll_votes FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.session_polls sp
      JOIN public.live_sessions ls ON ls.id = sp.session_id
      WHERE sp.id = poll_id
        AND (
          public.is_enrolled(ls.course_id)
          OR public.is_course_teacher(ls.course_id)
          OR public.current_user_role() = 'admin'
        )
    )
  );

CREATE POLICY "poll_votes_insert_enrolled_student"
  ON public.poll_votes FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.session_polls sp
      JOIN public.live_sessions ls ON ls.id = sp.session_id
      WHERE sp.id = poll_id
        AND sp.is_active = true
        AND (
          public.is_enrolled(ls.course_id)
          OR public.is_course_teacher(ls.course_id)
          OR public.current_user_role() = 'admin'
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. SUPABASE STORAGE BUCKET & POLICIES FOR PDF NOTES
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('course-notes', 'course-notes', false)
ON CONFLICT (id) DO NOTHING;

-- Object path convention: `{course_id}/{lesson_or_filename}.pdf`
CREATE POLICY "course_notes_read_enrolled_teacher_admin"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'course-notes'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
      OR public.is_enrolled((storage.foldername(name))[1]::uuid)
    )
  );

CREATE POLICY "course_notes_write_teacher_admin"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'course-notes'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

CREATE POLICY "course_notes_delete_teacher_admin"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'course-notes'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

-- ----------------------------------------------------------------------------
-- 7. ENABLE REALTIME FOR LIVE CLASSROOM POLLS
-- ----------------------------------------------------------------------------

ALTER PUBLICATION supabase_realtime ADD TABLE public.session_polls;
ALTER PUBLICATION supabase_realtime ADD TABLE public.poll_votes;
