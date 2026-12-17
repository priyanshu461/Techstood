import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { supabaseAdmin } from '../config/supabase.js';
import type { UserRole } from '../types/index.js';

const REQUIRED_TABLES = [
  'profiles',
  'courses',
  'course_teachers',
  'enrollments',
  'live_sessions',
  'recorded_lessons',
  'session_polls',
  'poll_votes',
  'notifications',
  'session_attendance',
  'mock_tests',
  'mock_questions',
  'mock_attempts',
  'course_doubts',
  'course_announcements',
  'coupons',
  'home_banners',
  'app_settings',
] as const;

const REQUIRED_BUCKETS = [
  'course-notes',
  'course-videos',
  'doubt-images',
  'banners',
  'avatars',
] as const;

const extractProjectRef = (supabaseUrl: string): string => {
  const match = supabaseUrl.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return match?.[1] ?? '';
};

const runSqlViaManagementApi = async (
  projectRef: string,
  accessToken: string,
  sql: string,
): Promise<boolean> => {
  console.log(
    `[Setup] Applying setup_all.sql via Supabase Management API for project ${projectRef}...`,
  );
  const resp = await fetch(
    `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: sql }),
    },
  );

  if (!resp.ok) {
    const text = await resp.text();
    console.error(`[Setup] Management API error (${resp.status}):`, text);
    return false;
  }

  console.log('[Setup] SQL schema, triggers, RLS, and policies applied!');
  return true;
};

const ensureStorageBuckets = async (): Promise<void> => {
  const { data: existingBuckets, error: listErr } =
    await supabaseAdmin.storage.listBuckets();

  if (listErr) {
    console.error('[Setup] Failed to list storage buckets:', listErr.message);
    return;
  }

  const existingNames = new Set((existingBuckets ?? []).map((b) => b.name));
  for (const bucket of REQUIRED_BUCKETS) {
    if (existingNames.has(bucket)) {
      console.log(`[Setup] Storage bucket "${bucket}" already exists.`);
    } else {
      const isPublic =
        bucket === 'doubt-images' ||
        bucket === 'banners' ||
        bucket === 'avatars';
      const { error } = await supabaseAdmin.storage.createBucket(bucket, {
        public: isPublic,
      });
      if (error) {
        console.error(
          `[Setup] Failed to create bucket "${bucket}":`,
          error.message,
        );
      } else {
        console.log(
          `[Setup] Created ${isPublic ? 'public' : 'private'} storage bucket "${bucket}".`,
        );
      }
    }
  }
};

const checkTables = async (): Promise<string[]> => {
  const missing: string[] = [];
  for (const table of REQUIRED_TABLES) {
    const { error } = await supabaseAdmin.from(table).select('id').limit(1);
    if (error) {
      missing.push(table);
    }
  }
  return missing;
};

const syncExistingUsersToProfiles = async (): Promise<void> => {
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });

  if (error) {
    console.error('[Setup] Failed to list auth.users:', error.message);
    return;
  }

  const users = data?.users ?? [];
  console.log(`[Setup] Found ${users.length} auth.users to verify in profiles.`);

  for (const user of users) {
    const meta = (user.user_metadata ?? {}) as {
      full_name?: string;
      phone?: string;
      role?: string;
    };
    const role: UserRole =
      meta.role === 'teacher' || meta.role === 'admin' ? meta.role : 'student';

    const { error: upsertErr } = await supabaseAdmin.from('profiles').upsert(
      {
        id: user.id,
        full_name: meta.full_name ?? '',
        email: user.email ?? `${user.id}@user.local`,
        phone: user.phone ?? meta.phone ?? null,
        role,
      },
      { onConflict: 'id', ignoreDuplicates: true },
    );

    if (upsertErr) {
      console.warn(
        `[Setup] Could not sync profile for ${user.email ?? user.id}:`,
        upsertErr.message,
      );
    }
  }
  console.log('[Setup] User profile sync complete.');
};

const main = async () => {
  const projectRef = extractProjectRef(env.supabaseUrl);
  const sqlPath = fs.existsSync(
    path.resolve(process.cwd(), '../supabase/setup_all.sql'),
  )
    ? path.resolve(process.cwd(), '../supabase/setup_all.sql')
    : path.resolve(process.cwd(), 'supabase/setup_all.sql');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  // 1. Always ensure Storage buckets exist via Service Role key
  await ensureStorageBuckets();

  // 2. If SUPABASE_ACCESS_TOKEN is available, execute setup_all.sql automatically
  const accessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  if (accessToken && projectRef) {
    await runSqlViaManagementApi(projectRef, accessToken, sqlContent);
  }

  // 3. Verify all required tables exist
  const missingTables = await checkTables();
  if (missingTables.length > 0) {
    console.warn('\n[Setup] Missing database tables:', missingTables.join(', '));
    console.warn(
      '[Setup] Supabase Service Role keys cannot execute raw CREATE TABLE DDL over PostgREST.',
    );
    console.warn('[Setup] To create all tables in 1 click, either:');
    console.warn(
      `  A) Open https://supabase.com/dashboard/project/${projectRef || 'your-project'}/sql/new, paste supabase/setup_all.sql, and click Run.`,
    );
    console.warn(
      '  B) Set SUPABASE_ACCESS_TOKEN=<your-supabase-pat> in backend/.env and re-run `npm --workspace=backend run setup:supabase`.',
    );
    process.exitCode = 1;
    return;
  }

  console.log('[Setup] All 7 database tables verified:', REQUIRED_TABLES.join(', '));

  // 4. Sync any existing auth.users into public.profiles
  await syncExistingUsersToProfiles();
  console.log('[Setup] Supabase setup verification succeeded!');
};

main().catch((err) => {
  console.error('[Setup Error]', err);
  process.exit(1);
});
