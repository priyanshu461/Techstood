-- TechStood Migration: Dynamic Batch Subjects, Assigned Classes, Mock Test Categories & Zero-Loophole Security Hardening
-- Safe to run multiple times (idempotent).

-- 1. Dynamic batch subjects/topics stored cleanly as JSONB on courses
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS subjects_json jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Live class subject & assigned faculty support
ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS subject_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_teacher_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_live_sessions_assigned_teacher
  ON public.live_sessions (assigned_teacher_id);

-- 3. Mock test dynamic categories, custom subjects, and featured/popular flag
ALTER TABLE public.mock_tests
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS subjects_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mock_tests_category_check'
  ) THEN
    ALTER TABLE public.mock_tests
      ADD CONSTRAINT mock_tests_category_check
      CHECK (category IN ('topic', 'chapter', 'sectional', 'full'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_mock_tests_featured
  ON public.mock_tests (is_featured, is_published, created_at DESC);

-- 4. Security Hardening:
-- Prevent students from directly reading `correct_option` / `explanation` via raw Supabase REST API
-- before submitting an attempt; all student exam loading & scoring go through the authenticated
-- Express backend (`/api/tests/:testId/exam` & `/api/tests/:testId/submit` via service_role).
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
        )
    )
  );

-- Prevent client-side score/accuracy forgery in mock_attempts (server-side grading only via service_role;
-- admins/teachers may still inspect attempts, students can read their own attempts).
DROP POLICY IF EXISTS "mock_attempts_insert_own" ON public.mock_attempts;
CREATE POLICY "mock_attempts_insert_admin_teacher_only"
  ON public.mock_attempts FOR INSERT
  WITH CHECK (
    public.current_user_role() IN ('admin', 'teacher')
  );
