-- ============================================================================
-- TechStood EdTech Platform - Migration 2:
--   1. Switch 100ms -> LiveKit (`livekit_room_name`)
--   2. Switch Bunny.net -> Supabase Storage `course-videos` (`video_storage_path`)
--   3. Support signup role selection for testing + syllabus preview RPC
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. RENAME COLUMNS SAFELY (IDEMPOTENT)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'live_sessions'
      AND column_name = 'hms_room_id'
  ) THEN
    ALTER TABLE public.live_sessions
      RENAME COLUMN hms_room_id TO livekit_room_name;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'recorded_lessons'
      AND column_name = 'bunny_video_id'
  ) THEN
    ALTER TABLE public.recorded_lessons
      RENAME COLUMN bunny_video_id TO video_storage_path;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. SUPABASE STORAGE BUCKET & POLICIES FOR RECORDED VIDEOS (`course-videos`)
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('course-videos', 'course-videos', false)
ON CONFLICT (id) DO NOTHING;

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

-- ----------------------------------------------------------------------------
-- 3. SIGNUP ROLE SELECTION (FOR DEV/TESTING) & SAFE SYLLABUS PREVIEW RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  requested_role text;
BEGIN
  requested_role := COALESCE(NEW.raw_user_meta_data ->> 'role', 'student');
  IF requested_role NOT IN ('student', 'teacher', 'admin') THEN
    requested_role := 'student';
  END IF;

  INSERT INTO public.profiles (id, full_name, email, phone, avatar_url, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.phone, NEW.raw_user_meta_data ->> 'phone'),
    NEW.raw_user_meta_data ->> 'avatar_url',
    requested_role
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Safe syllabus preview for unenrolled students (never exposes video_storage_path or pdf_notes_url)
CREATE OR REPLACE FUNCTION public.get_course_curriculum_preview(p_course_id uuid)
RETURNS TABLE (
  id uuid,
  title text,
  duration integer,
  order_index integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT rl.id, rl.title, rl.duration, rl.order_index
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

