import AsyncStorage from '@react-native-async-storage/async-storage';

const memoryCache = new Map<string, unknown>();

/**
 * Lightweight stale-while-revalidate cache (memory + AsyncStorage)
 * so dashboards, mock tests, batches, and playback progress render instantaneously
 * after login while fresh Supabase data loads in the background.
 */
export const readMemoryCache = <T>(key: string): T | null => {
  if (!memoryCache.has(key)) return null;
  return memoryCache.get(key) as T;
};

export const readFastCache = async <T>(key: string): Promise<T | null> => {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) as T;
  }
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
};

export const writeFastCache = async <T>(
  key: string,
  value: T,
): Promise<void> => {
  memoryCache.set(key, value);
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Non-fatal cache write failure (e.g. quota exceeded on web)
  }
};

export const removeFastCache = async (key: string): Promise<void> => {
  memoryCache.delete(key);
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
};
