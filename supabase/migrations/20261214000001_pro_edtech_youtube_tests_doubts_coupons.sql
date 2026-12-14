-- ============================================================================
-- TechStood EdTech Platform - Pro EdTech Upgrade Migration
-- Modules:
--   1. Stealth YouTube Engine (Live & Recorded + Free Demo flags)
--   2. Multi-Teacher Per Batch (course_teachers)
--   3. Free Demo Classes & Study Material RLS
--   4. Mock Tests & Online Quiz Engine (mock_tests, mock_questions, mock_attempts)
--   5. Doubt Engine (Text + Photo Q&A) & Batch Announcements + Triggers
--   6. Promo Codes & Discount Coupons (coupons + enrollment metadata)
-- ============================================================================
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/tijglddlmatjzlyiaaqa/sql/new
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. STEALTH YOUTUBE ENGINE & FREE DEMO COLUMNS
-- ----------------------------------------------------------------------------

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS stream_provider text NOT NULL DEFAULT 'livekit',
  ADD COLUMN IF NOT EXISTS youtube_video_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'live_sessions_stream_provider_check'
  ) THEN
    ALTER TABLE public.live_sessions
      ADD CONSTRAINT live_sessions_stream_provider_check
      CHECK (stream_provider IN ('livekit', 'youtube'));
  END IF;
END $$;

ALTER TABLE public.recorded_lessons
  ALTER COLUMN video_storage_path SET DEFAULT '',
  ADD COLUMN IF NOT EXISTS video_provider text NOT NULL DEFAULT 'supabase',
  ADD COLUMN IF NOT EXISTS youtube_video_id text,
  ADD COLUMN IF NOT EXISTS is_free_demo boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'recorded_lessons_video_provider_check'
  ) THEN
    ALTER TABLE public.recorded_lessons
      ADD CONSTRAINT recorded_lessons_video_provider_check
      CHECK (video_provider IN ('supabase', 'youtube'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. MULTI-TEACHER PER BATCH (`course_teachers`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.course_teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_name text NOT NULL DEFAULT 'General',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, teacher_id)
);

CREATE INDEX IF NOT EXISTS idx_course_teachers_course
  ON public.course_teachers (course_id);

CREATE INDEX IF NOT EXISTS idx_course_teachers_teacher
  ON public.course_teachers (teacher_id, course_id);

ALTER TABLE public.course_teachers ENABLE ROW LEVEL SECURITY;

-- Update helper so all downstream RLS (sessions, lessons, polls, attendance, storage)
-- treats both the lead teacher (`courses.teacher_id`) and subject faculty (`course_teachers`)
-- as batch teachers.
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
  )
  OR EXISTS (
    SELECT 1
    FROM public.course_teachers
    WHERE course_id = p_course_id
      AND teacher_id = auth.uid()
  );
$$;

DROP POLICY IF EXISTS "course_teachers_select_public_or_faculty" ON public.course_teachers;
CREATE POLICY "course_teachers_select_public_or_faculty"
  ON public.course_teachers FOR SELECT
  USING (
    teacher_id = auth.uid()
    OR public.current_user_role() = 'admin'
    OR public.is_enrolled(course_id)
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_id AND c.is_published = true
    )
  );

DROP POLICY IF EXISTS "course_teachers_admin_manage" ON public.course_teachers;
CREATE POLICY "course_teachers_admin_manage"
  ON public.course_teachers FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- Allow co-teachers to view draft courses assigned to them
DROP POLICY IF EXISTS "courses_select_published_enrolled_teacher_admin" ON public.courses;
CREATE POLICY "courses_select_published_enrolled_teacher_admin"
  ON public.courses FOR SELECT
  USING (
    is_published = true
    OR public.is_course_teacher(id)
    OR public.is_enrolled(id)
    OR public.current_user_role() = 'admin'
  );

-- ----------------------------------------------------------------------------
-- 3. FREE DEMO LECTURES & CURRICULUM PREVIEW
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "recorded_lessons_select_enrolled_teacher_admin" ON public.recorded_lessons;
CREATE POLICY "recorded_lessons_select_enrolled_teacher_admin"
  ON public.recorded_lessons FOR SELECT
  USING (
    public.is_enrolled(course_id)
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
    OR (
      is_free_demo = true
      AND EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = course_id AND c.is_published = true
      )
    )
  );

DROP FUNCTION IF EXISTS public.get_course_curriculum_preview(uuid);
CREATE FUNCTION public.get_course_curriculum_preview(p_course_id uuid)
RETURNS TABLE (
  id uuid,
  title text,
  subject text,
  chapter text,
  duration integer,
  order_index integer,
  is_free_demo boolean,
  video_provider text,
  has_pdf boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    rl.id,
    rl.title,
    rl.subject,
    rl.chapter,
    rl.duration,
    rl.order_index,
    rl.is_free_demo,
    rl.video_provider,
    (rl.pdf_notes_url IS NOT NULL AND rl.pdf_notes_url <> '') AS has_pdf
  FROM public.recorded_lessons rl
  JOIN public.courses c ON c.id = rl.course_id
  WHERE rl.course_id = p_course_id
    AND (
      c.is_published = true
      OR public.is_course_teacher(c.id)
      OR public.is_enrolled(c.id)
      OR public.current_user_role() = 'admin'
    )
  ORDER BY rl.order_index ASC, rl.created_at ASC;
$$;

-- ----------------------------------------------------------------------------
-- 4. MOCK TESTS & ONLINE QUIZ ENGINE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mock_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text DEFAULT '',
  duration_minutes integer NOT NULL DEFAULT 30 CHECK (duration_minutes >= 1),
  positive_marks numeric(6, 2) NOT NULL DEFAULT 4 CHECK (positive_marks > 0),
  negative_marks numeric(6, 2) NOT NULL DEFAULT 1 CHECK (negative_marks >= 0),
  is_published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mock_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id uuid NOT NULL REFERENCES public.mock_tests(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  options_json jsonb NOT NULL,
  correct_option text NOT NULL,
  explanation text DEFAULT '',
  order_index integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.mock_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id uuid NOT NULL REFERENCES public.mock_tests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  answers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric(8, 2) NOT NULL DEFAULT 0,
  accuracy numeric(5, 2) NOT NULL DEFAULT 0,
  time_taken_seconds integer NOT NULL DEFAULT 0 CHECK (time_taken_seconds >= 0),
  submitted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mock_tests_course
  ON public.mock_tests (course_id, is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mock_questions_test_order
  ON public.mock_questions (test_id, order_index);

CREATE INDEX IF NOT EXISTS idx_mock_attempts_test_user
  ON public.mock_attempts (test_id, user_id, submitted_at DESC);

ALTER TABLE public.mock_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mock_tests_select_access" ON public.mock_tests;
CREATE POLICY "mock_tests_select_access"
  ON public.mock_tests FOR SELECT
  USING (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
    OR (is_published = true AND public.is_enrolled(course_id))
    OR (
      is_published = true
      AND EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = course_id AND c.is_published = true
      )
    )
  );

DROP POLICY IF EXISTS "mock_tests_manage_teacher_admin" ON public.mock_tests;
CREATE POLICY "mock_tests_manage_teacher_admin"
  ON public.mock_tests FOR ALL
  USING (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
  )
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
  );

DROP POLICY IF EXISTS "mock_questions_select_enrolled_teacher_admin" ON public.mock_questions;
CREATE POLICY "mock_questions_select_enrolled_teacher_admin"
  ON public.mock_questions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.mock_tests mt
      WHERE mt.id = test_id
        AND (
          public.current_user_role() = 'admin'
          OR public.is_course_teacher(mt.course_id)
          OR (mt.is_published = true AND public.is_enrolled(mt.course_id))
        )
    )
  );

DROP POLICY IF EXISTS "mock_questions_manage_teacher_admin" ON public.mock_questions;
CREATE POLICY "mock_questions_manage_teacher_admin"
  ON public.mock_questions FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.mock_tests mt
      WHERE mt.id = test_id
        AND (
          public.current_user_role() = 'admin'
          OR public.is_course_teacher(mt.course_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.mock_tests mt
      WHERE mt.id = test_id
        AND (
          public.current_user_role() = 'admin'
          OR public.is_course_teacher(mt.course_id)
        )
    )
  );

DROP POLICY IF EXISTS "mock_attempts_select_own_teacher_admin" ON public.mock_attempts;
CREATE POLICY "mock_attempts_select_own_teacher_admin"
  ON public.mock_attempts FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.current_user_role() = 'admin'
    OR EXISTS (
      SELECT 1 FROM public.mock_tests mt
      WHERE mt.id = test_id AND public.is_course_teacher(mt.course_id)
    )
  );

DROP POLICY IF EXISTS "mock_attempts_insert_own" ON public.mock_attempts;
CREATE POLICY "mock_attempts_insert_own"
  ON public.mock_attempts FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_tests mt
      WHERE mt.id = test_id
        AND (
          public.current_user_role() = 'admin'
          OR public.is_course_teacher(mt.course_id)
          OR public.is_enrolled(mt.course_id)
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 5. DOUBT ENGINE & BATCH ANNOUNCEMENTS + DOUBT IMAGES STORAGE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.course_doubts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES public.recorded_lessons(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  image_url text,
  answer_text text,
  answered_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.course_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_doubts_course_created
  ON public.course_doubts (course_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_course_announcements_course_created
  ON public.course_announcements (course_id, created_at DESC);

ALTER TABLE public.course_doubts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "course_doubts_select_batch_members" ON public.course_doubts;
CREATE POLICY "course_doubts_select_batch_members"
  ON public.course_doubts FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
    OR public.is_enrolled(course_id)
  );

DROP POLICY IF EXISTS "course_doubts_insert_batch_members" ON public.course_doubts;
CREATE POLICY "course_doubts_insert_batch_members"
  ON public.course_doubts FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher(course_id)
      OR public.is_enrolled(course_id)
    )
  );

DROP POLICY IF EXISTS "course_doubts_update_teacher_admin_or_owner" ON public.course_doubts;
CREATE POLICY "course_doubts_update_teacher_admin_or_owner"
  ON public.course_doubts FOR UPDATE
  USING (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
    OR (user_id = auth.uid() AND status = 'open')
  )
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
    OR (user_id = auth.uid() AND status = 'open')
  );

DROP POLICY IF EXISTS "course_doubts_delete_owner_teacher_admin" ON public.course_doubts;
CREATE POLICY "course_doubts_delete_owner_teacher_admin"
  ON public.course_doubts FOR DELETE
  USING (
    user_id = auth.uid()
    OR public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
  );

DROP POLICY IF EXISTS "course_announcements_select_batch_members" ON public.course_announcements;
CREATE POLICY "course_announcements_select_batch_members"
  ON public.course_announcements FOR SELECT
  USING (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
    OR public.is_enrolled(course_id)
  );

DROP POLICY IF EXISTS "course_announcements_manage_teacher_admin" ON public.course_announcements;
CREATE POLICY "course_announcements_manage_teacher_admin"
  ON public.course_announcements FOR ALL
  USING (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
  )
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR public.is_course_teacher(course_id)
  );

-- Storage bucket for doubt question photos
INSERT INTO storage.buckets (id, name, public)
VALUES ('doubt-images', 'doubt-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "doubt_images_public_read" ON storage.objects;
CREATE POLICY "doubt_images_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'doubt-images');

DROP POLICY IF EXISTS "doubt_images_auth_insert" ON storage.objects;
CREATE POLICY "doubt_images_auth_insert"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'doubt-images'
    AND auth.uid() IS NOT NULL
  );

-- ----------------------------------------------------------------------------
-- 6. NOTIFICATIONS CONSTRAINT UPDATE & NEW TRIGGERS
-- ----------------------------------------------------------------------------

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'live_started',
      'new_lecture',
      'batch_assigned',
      'announcement',
      'doubt_answered',
      'mock_test'
    )
  );

-- Notify co-teacher when assigned in course_teachers
CREATE OR REPLACE FUNCTION public.notify_co_teacher_on_assigned()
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
  VALUES (
    NEW.teacher_id,
    NEW.course_id,
    'Subject Faculty Assigned',
    'Admin assigned you (' || COALESCE(NEW.subject_name, 'General') || ') to "' || COALESCE(v_course_title, 'a batch') || '".',
    'batch_assigned'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_co_teacher_assigned ON public.course_teachers;
CREATE TRIGGER trg_notify_co_teacher_assigned
  AFTER INSERT ON public.course_teachers
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_co_teacher_on_assigned();

-- Notify enrolled students when an Announcement is posted
CREATE OR REPLACE FUNCTION public.notify_students_on_announcement()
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
    'Announcement: ' || NEW.title,
    '[' || COALESCE(v_course_title, 'Batch') || '] ' || LEFT(NEW.body, 140),
    'announcement'
  FROM public.enrollments e
  WHERE e.course_id = NEW.course_id
    AND e.status = 'active';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_students_announcement ON public.course_announcements;
CREATE TRIGGER trg_notify_students_announcement
  AFTER INSERT ON public.course_announcements
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_students_on_announcement();

-- Notify student when a Teacher/Admin answers their Doubt
CREATE OR REPLACE FUNCTION public.notify_student_on_doubt_answered()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course_title text;
BEGIN
  IF NEW.answer_text IS NOT NULL
     AND NEW.answer_text <> ''
     AND (OLD.answer_text IS DISTINCT FROM NEW.answer_text OR OLD.status IS DISTINCT FROM 'resolved') THEN
    SELECT title INTO v_course_title FROM public.courses WHERE id = NEW.course_id;
    INSERT INTO public.notifications (user_id, course_id, title, message, type)
    VALUES (
      NEW.user_id,
      NEW.course_id,
      'Doubt Resolved!',
      'Faculty answered your question in "' || COALESCE(v_course_title, 'your batch') || '".',
      'doubt_answered'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_student_doubt_answered ON public.course_doubts;
CREATE TRIGGER trg_notify_student_doubt_answered
  AFTER UPDATE ON public.course_doubts
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_student_on_doubt_answered();

-- Notify enrolled students when a Mock Test is published
CREATE OR REPLACE FUNCTION public.notify_students_on_mock_test()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course_title text;
BEGIN
  IF NEW.is_published = true AND (TG_OP = 'INSERT' OR OLD.is_published = false) THEN
    SELECT title INTO v_course_title FROM public.courses WHERE id = NEW.course_id;
    INSERT INTO public.notifications (user_id, course_id, title, message, type)
    SELECT
      e.user_id,
      NEW.course_id,
      'New Mock Test Live!',
      '"' || NEW.title || '" (' || NEW.duration_minutes || ' mins) added to ' || COALESCE(v_course_title, 'your batch') || '.',
      'mock_test'
    FROM public.enrollments e
    WHERE e.course_id = NEW.course_id
      AND e.status = 'active';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_students_mock_test ON public.mock_tests;
CREATE TRIGGER trg_notify_students_mock_test
  AFTER INSERT OR UPDATE OF is_published ON public.mock_tests
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_students_on_mock_test();

-- ----------------------------------------------------------------------------
-- 7. PROMO CODES & DISCOUNT COUPONS (`coupons` + `enrollments` metadata)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  discount_percent integer NOT NULL CHECK (discount_percent BETWEEN 1 AND 100),
  max_discount_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (max_discount_amount >= 0),
  max_uses integer NOT NULL DEFAULT 100 CHECK (max_uses >= 1),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coupons_code_active
  ON public.coupons (code, is_active);

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "coupons_admin_all" ON public.coupons;
CREATE POLICY "coupons_admin_all"
  ON public.coupons FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS paid_amount numeric(10, 2);

-- Atomic coupon usage increment RPC used by backend on verified enrollment
CREATE OR REPLACE FUNCTION public.increment_coupon_usage(p_code text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.coupons
  SET used_count = used_count + 1
  WHERE UPPER(code) = UPPER(p_code)
    AND used_count < max_uses;
$$;

-- ----------------------------------------------------------------------------
-- 8. REALTIME SUBSCRIPTIONS
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'course_doubts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.course_doubts;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'course_announcements'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.course_announcements;
  END IF;
END $$;
