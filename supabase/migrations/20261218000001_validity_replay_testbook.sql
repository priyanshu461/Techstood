-- ============================================================================
-- Course Validity, Live-to-Recorded Replays & Testbook Pro CBT Upgrade
-- ============================================================================

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS validity_days integer NOT NULL DEFAULT 365
  CHECK (validity_days >= 0);

ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE public.mock_tests
  ADD COLUMN IF NOT EXISTS config_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.mock_questions
  ADD COLUMN IF NOT EXISTS section_name text NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS question_text_hi text,
  ADD COLUMN IF NOT EXISTS options_hi_json jsonb,
  ADD COLUMN IF NOT EXISTS explanation_hi text,
  ADD COLUMN IF NOT EXISTS difficulty text NOT NULL DEFAULT 'medium'
    CHECK (difficulty IN ('easy', 'medium', 'hard')),
  ADD COLUMN IF NOT EXISTS key_concept text;

ALTER TABLE public.mock_attempts
  ADD COLUMN IF NOT EXISTS analytics_json jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Enforce batch validity inside RLS helper when expires_at is present
CREATE OR REPLACE FUNCTION public.is_enrolled(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments e
    JOIN public.courses c ON c.id = e.course_id
    WHERE e.user_id = auth.uid()
      AND e.course_id = p_course_id
      AND e.status = 'active'
      AND (
        e.expires_at IS NOT NULL AND e.expires_at > now()
        OR (
          e.expires_at IS NULL
          AND (
            COALESCE(c.validity_days, 365) = 0
            OR e.enrolled_at + make_interval(days => COALESCE(c.validity_days, 365)) > now()
          )
        )
      )
  );
$$;

NOTIFY pgrst, 'reload schema';
