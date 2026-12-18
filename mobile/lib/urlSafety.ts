import { Linking } from 'react-native';

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:']);

export const isSafeExternalUrl = (raw?: string | null): boolean => {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return ALLOWED_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
};

export const openSafeExternalUrl = async (
  raw?: string | null,
): Promise<boolean> => {
  if (!isSafeExternalUrl(raw)) return false;
  try {
    await Linking.openURL(raw!.trim());
    return true;
  } catch {
    return false;
  }
};
