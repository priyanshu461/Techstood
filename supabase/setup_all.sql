-- ============================================================================
-- TechStood EdTech Platform - Unified Production Idempotent Setup Script
-- ============================================================================
-- Includes all 16 tables, Strict RBAC Hierarchy, Multi-Teacher Faculty,
-- Stealth YouTube + Free Demo VOD, LiveKit + Live Attendance, Mock Tests Engine,
-- Doubt Engine (Text + Photo Q&A), Batch Announcements, Real-time Notifications,
-- Promo Coupons, Storage Buckets, and Realtime publications.
--
-- Safe to run on a fresh or existing Supabase database:
--   https://supabase.com/dashboard/project/tijglddlmatjzlyiaaqa/sql/new
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. CORE TABLES
-- ----------------------------------------------------------------------------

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

CREATE TABLE IF NOT EXISTS public.course_teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_name text NOT NULL DEFAULT 'General',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, teacher_id)
);

CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  payment_id text,
  coupon_code text,
  paid_amount numeric(10, 2),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'refunded', 'failed')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS public.live_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  livekit_room_name text,
  stream_provider text NOT NULL DEFAULT 'livekit'
    CHECK (stream_provider IN ('livekit', 'youtube')),
  youtube_video_id text,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'ended')),
  recording_url text
);

CREATE TABLE IF NOT EXISTS public.recorded_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  subject text NOT NULL DEFAULT 'General',
  chapter text NOT NULL DEFAULT '',
  video_storage_path text NOT NULL DEFAULT '',
  video_provider text NOT NULL DEFAULT 'supabase'
    CHECK (video_provider IN ('supabase', 'youtube')),
  youtube_video_id text,
  is_free_demo boolean NOT NULL DEFAULT false,
  duration integer NOT NULL DEFAULT 0 CHECK (duration >= 0),
  pdf_notes_url text,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.session_polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  question text NOT NULL,
  options_json jsonb NOT NULL,
  correct_option text,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.session_polls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  selected_option text NOT NULL,
  voted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  type text NOT NULL
    CHECK (
      type IN (
        'live_started',
        'new_lecture',
        'batch_assigned',
        'announcement',
        'doubt_answered',
        'mock_test'
      )
    ),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS public.home_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  subtitle text DEFAULT '',
  image_url text NOT NULL,
  badge_text text DEFAULT 'FEATURED',
  course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  action_url text,
  order_index integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id text PRIMARY KEY DEFAULT 'default',
  platform_name text NOT NULL DEFAULT 'TechStood Learning',
  tagline text NOT NULL DEFAULT 'Live Interactive Batches, Mock Tests & Study Material',
  support_email text NOT NULL DEFAULT 'support@techstood.in',
  whatsapp_url text DEFAULT '',
  telegram_url text DEFAULT '',
  youtube_url text DEFAULT '',
  instagram_url text DEFAULT '',
  website_url text DEFAULT 'https://techstood.onrender.com',
  android_apk_url text DEFAULT '',
  privacy_policy text NOT NULL DEFAULT 'TechStood Learning respects your privacy. We collect your name, email, phone number, and course progress solely to deliver live classes, recorded lectures, mock tests, and doubt resolution. Camera and microphone permissions are used strictly when faculty or stage-promoted speakers participate in live interactive sessions. Photo access is used only when you choose to attach a doubt image or profile photo. Notifications keep you updated about live classes, batch announcements, and doubt answers. Recorded and live streams use dynamic user watermarks and screen-capture protection to prevent piracy. Contact support@techstood.in for any data requests.',
  terms_of_service text NOT NULL DEFAULT 'By using TechStood Learning, you agree that all courses, live streams, recorded videos, mock tests, and PDF notes are licensed strictly for single-student personal educational use. Sharing accounts, screen recording, redistributing PDFs, or mirroring streams is strictly prohibited and may lead to immediate account suspension without refund.',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Upgrade legacy installations idempotently
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'live_sessions' AND column_name = 'hms_room_id'
  ) THEN
    ALTER TABLE public.live_sessions RENAME COLUMN hms_room_id TO livekit_room_name;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'recorded_lessons' AND column_name = 'bunny_video_id'
  ) THEN
    ALTER TABLE public.recorded_lessons RENAME COLUMN bunny_video_id TO video_storage_path;
  END IF;
END $$;

ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS paid_amount numeric(10, 2);

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS stream_provider text NOT NULL DEFAULT 'livekit',
  ADD COLUMN IF NOT EXISTS youtube_video_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'live_sessions_stream_provider_check'
  ) THEN
    ALTER TABLE public.live_sessions
      ADD CONSTRAINT live_sessions_stream_provider_check
      CHECK (stream_provider IN ('livekit', 'youtube'));
  END IF;
END $$;

ALTER TABLE public.recorded_lessons
  ALTER COLUMN video_storage_path SET DEFAULT '',
  ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS chapter text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS video_provider text NOT NULL DEFAULT 'supabase',
  ADD COLUMN IF NOT EXISTS youtube_video_id text,
  ADD COLUMN IF NOT EXISTS is_free_demo boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'recorded_lessons_video_provider_check'
  ) THEN
    ALTER TABLE public.recorded_lessons
      ADD CONSTRAINT recorded_lessons_video_provider_check
      CHECK (video_provider IN ('supabase', 'youtube'));
  END IF;
END $$;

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

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_courses_published_teacher
  ON public.courses (is_published, teacher_id);

CREATE INDEX IF NOT EXISTS idx_course_teachers_course
  ON public.course_teachers (course_id);

CREATE INDEX IF NOT EXISTS idx_course_teachers_teacher
  ON public.course_teachers (teacher_id, course_id);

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

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_session_attendance_session
  ON public.session_attendance (session_id, role);

CREATE INDEX IF NOT EXISTS idx_session_attendance_user
  ON public.session_attendance (user_id, course_id);

CREATE INDEX IF NOT EXISTS idx_mock_tests_course
  ON public.mock_tests (course_id, is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mock_questions_test_order
  ON public.mock_questions (test_id, order_index);

CREATE INDEX IF NOT EXISTS idx_mock_attempts_test_user
  ON public.mock_attempts (test_id, user_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_course_doubts_course_created
  ON public.course_doubts (course_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_course_announcements_course_created
  ON public.course_announcements (course_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coupons_code_active
  ON public.coupons (code, is_active);

CREATE INDEX IF NOT EXISTS idx_home_banners_active_order
  ON public.home_banners (is_active, order_index, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. SIGNUP TRIGGER & ANTI-ESCALATION PROTECTION
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.switch_my_test_role(text);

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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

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

-- Sync any existing auth users safely (respecting existing profiles.role)
INSERT INTO public.profiles (id, full_name, email, phone, avatar_url, role)
SELECT
  u.id,
  COALESCE(u.raw_user_meta_data ->> 'full_name', ''),
  COALESCE(u.email, u.id::text || '@user.local'),
  COALESCE(u.phone, u.raw_user_meta_data ->> 'phone'),
  u.raw_user_meta_data ->> 'avatar_url',
  'student'
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. RLS HELPER FUNCTIONS & RPCs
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
  )
  OR EXISTS (
    SELECT 1
    FROM public.course_teachers
    WHERE course_id = p_course_id
      AND teacher_id = auth.uid()
  );
$$;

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
-- 5. ENABLE ROW LEVEL SECURITY & POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recorded_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_doubts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.home_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select_own_teacher_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_teacher_or_admin"
  ON public.profiles FOR SELECT
  USING (
    id = auth.uid()
    OR role = 'teacher'
    OR public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "profiles_insert_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_insert_own_or_admin"
  ON public.profiles FOR INSERT
  WITH CHECK (id = auth.uid() OR public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  USING (id = auth.uid() OR public.current_user_role() = 'admin')
  WITH CHECK (id = auth.uid() OR public.current_user_role() = 'admin');

-- COURSES (Admin-only CRUD; published/enrolled/faculty SELECT)
DROP POLICY IF EXISTS "courses_select_published_enrolled_teacher_admin" ON public.courses;
CREATE POLICY "courses_select_published_enrolled_teacher_admin"
  ON public.courses FOR SELECT
  USING (
    is_published = true
    OR public.is_course_teacher(id)
    OR public.is_enrolled(id)
    OR public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "courses_insert_teacher_or_admin" ON public.courses;
DROP POLICY IF EXISTS "courses_update_owner_or_admin" ON public.courses;
DROP POLICY IF EXISTS "courses_delete_owner_or_admin" ON public.courses;
DROP POLICY IF EXISTS "courses_insert_admin_only" ON public.courses;
DROP POLICY IF EXISTS "courses_update_admin_only" ON public.courses;
DROP POLICY IF EXISTS "courses_delete_admin_only" ON public.courses;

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

-- COURSE TEACHERS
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

-- ENROLLMENTS
DROP POLICY IF EXISTS "enrollments_select_own_teacher_or_admin" ON public.enrollments;
CREATE POLICY "enrollments_select_own_teacher_or_admin"
  ON public.enrollments FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_course_teacher(course_id)
    OR public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "enrollments_admin_manage" ON public.enrollments;
CREATE POLICY "enrollments_admin_manage"
  ON public.enrollments FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- LIVE SESSIONS
DROP POLICY IF EXISTS "live_sessions_select_marketplace_or_enrolled" ON public.live_sessions;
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

DROP POLICY IF EXISTS "live_sessions_manage_teacher_or_admin" ON public.live_sessions;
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

-- RECORDED LESSONS (Free Demos readable when batch published)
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

DROP POLICY IF EXISTS "recorded_lessons_manage_teacher_or_admin" ON public.recorded_lessons;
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

-- SESSION POLLS & VOTES
DROP POLICY IF EXISTS "session_polls_select_enrolled_teacher_admin" ON public.session_polls;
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

DROP POLICY IF EXISTS "session_polls_manage_teacher_or_admin" ON public.session_polls;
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

DROP POLICY IF EXISTS "poll_votes_select_enrolled_teacher_admin" ON public.poll_votes;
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

DROP POLICY IF EXISTS "poll_votes_insert_enrolled_student" ON public.poll_votes;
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

-- NOTIFICATIONS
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

-- SESSION ATTENDANCE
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

-- MOCK TESTS, QUESTIONS & ATTEMPTS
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

-- COURSE DOUBTS & ANNOUNCEMENTS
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

-- COUPONS
DROP POLICY IF EXISTS "coupons_admin_all" ON public.coupons;
CREATE POLICY "coupons_admin_all"
  ON public.coupons FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- HOME BANNERS & APP SETTINGS
DROP POLICY IF EXISTS "home_banners_select_active_or_admin" ON public.home_banners;
CREATE POLICY "home_banners_select_active_or_admin"
  ON public.home_banners FOR SELECT
  USING (is_active = true OR public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "home_banners_admin_manage" ON public.home_banners;
CREATE POLICY "home_banners_admin_manage"
  ON public.home_banners FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "app_settings_public_read" ON public.app_settings;
CREATE POLICY "app_settings_public_read"
  ON public.app_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "app_settings_admin_manage" ON public.app_settings;
CREATE POLICY "app_settings_admin_manage"
  ON public.app_settings FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 6. AUTOMATED NOTIFICATION TRIGGERS
-- ----------------------------------------------------------------------------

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
-- 7. SUPABASE STORAGE BUCKETS & POLICIES
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('course-notes', 'course-notes', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('course-videos', 'course-videos', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('doubt-images', 'doubt-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('banners', 'banners', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- course-notes policies
DROP POLICY IF EXISTS "course_notes_read_enrolled_teacher_admin" ON storage.objects;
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

DROP POLICY IF EXISTS "course_notes_write_teacher_admin" ON storage.objects;
CREATE POLICY "course_notes_write_teacher_admin"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'course-notes'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

DROP POLICY IF EXISTS "course_notes_delete_teacher_admin" ON storage.objects;
CREATE POLICY "course_notes_delete_teacher_admin"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'course-notes'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

-- course-videos policies
DROP POLICY IF EXISTS "course_videos_read_enrolled_teacher_admin" ON storage.objects;
CREATE POLICY "course_videos_read_enrolled_teacher_admin"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'course-videos'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
      OR public.is_enrolled((storage.foldername(name))[1]::uuid)
    )
  );

DROP POLICY IF EXISTS "course_videos_write_teacher_admin" ON storage.objects;
CREATE POLICY "course_videos_write_teacher_admin"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'course-videos'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

DROP POLICY IF EXISTS "course_videos_update_teacher_admin" ON storage.objects;
CREATE POLICY "course_videos_update_teacher_admin"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'course-videos'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

DROP POLICY IF EXISTS "course_videos_delete_teacher_admin" ON storage.objects;
CREATE POLICY "course_videos_delete_teacher_admin"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'course-videos'
    AND (
      public.current_user_role() = 'admin'
      OR public.is_course_teacher((storage.foldername(name))[1]::uuid)
    )
  );

-- doubt-images policies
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

DROP POLICY IF EXISTS "banners_public_read" ON storage.objects;
CREATE POLICY "banners_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'banners');

DROP POLICY IF EXISTS "banners_admin_write" ON storage.objects;
CREATE POLICY "banners_admin_write"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'banners' AND public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "banners_admin_delete" ON storage.objects;
CREATE POLICY "banners_admin_delete"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'banners' AND public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_auth_write" ON storage.objects;
CREATE POLICY "avatars_auth_write"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "avatars_auth_update" ON storage.objects;
CREATE POLICY "avatars_auth_update"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 8. REALTIME SUBSCRIPTIONS
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'session_polls',
    'poll_votes',
    'notifications',
    'session_attendance',
    'course_doubts',
    'course_announcements',
    'home_banners'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
