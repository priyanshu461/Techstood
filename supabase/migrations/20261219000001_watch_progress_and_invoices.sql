-- TechStood Migration: Cross-Device Video Watch Progress Sync (Resume Watching Status Bar)
-- Idempotent and safe to run multiple times.

CREATE TABLE IF NOT EXISTS public.watch_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES public.recorded_lessons(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  position_seconds integer NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  percent integer NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  completed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_watch_progress_user_updated
  ON public.watch_progress (user_id, updated_at DESC);

ALTER TABLE public.watch_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "watch_progress_manage_own" ON public.watch_progress;
CREATE POLICY "watch_progress_manage_own"
  ON public.watch_progress FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
