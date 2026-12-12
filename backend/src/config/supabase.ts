import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

/**
 * Supabase Admin Client using the Service Role key.
 * Bypasses RLS for trusted backend operations (payment enrollment, room provisioning, etc.).
 * Never expose this client or key to mobile/client code.
 */
export const supabaseAdmin = createClient(
  env.supabaseUrl,
  env.supabaseServiceRoleKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  },
);
