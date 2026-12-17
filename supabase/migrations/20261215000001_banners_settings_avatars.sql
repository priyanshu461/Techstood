-- ============================================================================
-- TechStood EdTech Platform - Home Banners, Site Settings, Avatars & Schema Reload
-- ============================================================================
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/tijglddlmatjzlyiaaqa/sql/new
-- ============================================================================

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

CREATE INDEX IF NOT EXISTS idx_home_banners_active_order
  ON public.home_banners (is_active, order_index, created_at DESC);

ALTER TABLE public.home_banners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "home_banners_select_active_or_admin" ON public.home_banners;
CREATE POLICY "home_banners_select_active_or_admin"
  ON public.home_banners FOR SELECT
  USING (is_active = true OR public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "home_banners_admin_manage" ON public.home_banners;
CREATE POLICY "home_banners_admin_manage"
  ON public.home_banners FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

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

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_public_read" ON public.app_settings;
CREATE POLICY "app_settings_public_read"
  ON public.app_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "app_settings_admin_manage" ON public.app_settings;
CREATE POLICY "app_settings_admin_manage"
  ON public.app_settings FOR ALL
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

INSERT INTO public.app_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Storage buckets for Admin promotional banners and user profile avatars
INSERT INTO storage.buckets (id, name, public)
VALUES ('banners', 'banners', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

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

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
