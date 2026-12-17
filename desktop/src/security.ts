import path from 'node:path';

export const APP_PROTOCOL = 'app';
export const APP_HOST = 'techstood';
export const APP_ORIGIN = `${APP_PROTOCOL}://${APP_HOST}`;

const ALLOWED_EXTERNAL_HTTPS_HOSTS = [
  'supabase.co',
  'techstood.onrender.com',
  'wa.me',
  'api.whatsapp.com',
  't.me',
  'telegram.me',
  'youtube.com',
  'youtu.be',
  'instagram.com',
  'github.com',
  'expo.dev',
];

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self' app:",
  "script-src 'self' app: 'unsafe-inline'",
  "style-src 'self' app: 'unsafe-inline'",
  "img-src 'self' app: https: data: blob:",
  "media-src 'self' app: https: blob: mediastream:",
  "connect-src 'self' app: data: blob: https://*.supabase.co wss://*.supabase.co https://techstood.onrender.com https://*.livekit.cloud wss://*.livekit.cloud",
  'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
  "font-src 'self' app: data:",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

export const isSafeAppNavigationUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === `${APP_PROTOCOL}:` && parsed.hostname === APP_HOST;
  } catch {
    return false;
  }
};

export const isSafeExternalUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'mailto:') {
      return rawUrl.length <= 256;
    }
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_EXTERNAL_HTTPS_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    );
  } catch {
    return false;
  }
};

export const resolveSafeWebAssetPath = (
  webRootDir: string,
  requestPathname: string,
): string | null => {
  const cleanRoot = path.resolve(webRootDir);
  const decoded = decodeURIComponent(requestPathname || '/');
  const trimmed = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const candidate = path.resolve(cleanRoot, trimmed);

  if (
    candidate !== cleanRoot &&
    !candidate.startsWith(`${cleanRoot}${path.sep}`)
  ) {
    return null;
  }
  return candidate;
};
