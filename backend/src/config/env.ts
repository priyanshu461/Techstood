import dotenv from 'dotenv';

dotenv.config();

const requireEnv = (key: string, fallback?: string): string => {
  const value = process.env[key] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
};

const isPlaceholder = (value: string | undefined): boolean => {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.startsWith('your-') ||
    trimmed.includes('xxxxxxxx')
  );
};

export const env = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  allowTestRoleSwitch:
    process.env.ALLOW_TEST_ROLE_SWITCH === 'true' ||
    (process.env.NODE_ENV ?? 'development') !== 'production',
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  supabaseUrl: requireEnv('SUPABASE_URL', 'https://placeholder.supabase.co'),
  supabaseServiceRoleKey: requireEnv(
    'SUPABASE_SERVICE_ROLE_KEY',
    'placeholder-service-role-key',
  ),
  supabaseAnonKey: requireEnv('SUPABASE_ANON_KEY', 'placeholder-anon-key'),

  livekitUrl: process.env.LIVEKIT_URL ?? '',
  livekitApiKey: process.env.LIVEKIT_API_KEY ?? '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET ?? '',

  razorpayKeyId: isPlaceholder(process.env.RAZORPAY_KEY_ID)
    ? ''
    : process.env.RAZORPAY_KEY_ID!.trim(),
  razorpayKeySecret: isPlaceholder(process.env.RAZORPAY_KEY_SECRET)
    ? ''
    : process.env.RAZORPAY_KEY_SECRET!.trim(),
  razorpayWebhookSecret: isPlaceholder(process.env.RAZORPAY_WEBHOOK_SECRET)
    ? ''
    : process.env.RAZORPAY_WEBHOOK_SECRET!.trim(),
} as const;

export const isRazorpayConfigured = (): boolean =>
  Boolean(env.razorpayKeyId && env.razorpayKeySecret);
