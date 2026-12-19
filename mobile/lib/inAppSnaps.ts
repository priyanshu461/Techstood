import AsyncStorage from '@react-native-async-storage/async-storage';

export interface InAppSnapItem {
  id: string;
  courseId: string;
  courseTitle: string;
  lessonId?: string;
  sessionId?: string;
  title: string;
  timestampSeconds: number;
  imageDataUrl?: string;
  note?: string;
  createdAt: string;
}

const STORAGE_PREFIX = 'techstood_in_app_snaps_v1';
const MAX_SNAPS = 40;

const keyForUser = (userId?: string | null) =>
  `${STORAGE_PREFIX}:${userId || 'anon'}`;

export const getInAppSnaps = async (
  userId?: string | null,
): Promise<InAppSnapItem[]> => {
  try {
    const raw = await AsyncStorage.getItem(keyForUser(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InAppSnapItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveInAppSnap = async (
  userId: string | null | undefined,
  input: Omit<InAppSnapItem, 'id' | 'createdAt'>,
): Promise<InAppSnapItem> => {
  const entry: InAppSnapItem = {
    ...input,
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };

  const existing = await getInAppSnaps(userId);
  const next = [entry, ...existing].slice(0, MAX_SNAPS);
  try {
    await AsyncStorage.setItem(keyForUser(userId), JSON.stringify(next));
  } catch {
    // If imageDataUrl pushes storage quota on web, save lightweight timestamp bookmark
    const liteEntry: InAppSnapItem = { ...entry, imageDataUrl: undefined };
    const liteNext = [liteEntry, ...existing].slice(0, 20);
    await AsyncStorage.setItem(
      keyForUser(userId),
      JSON.stringify(liteNext),
    ).catch(() => undefined);
    return liteEntry;
  }
  return entry;
};

export const removeInAppSnap = async (
  userId: string | null | undefined,
  snapId: string,
): Promise<void> => {
  const existing = await getInAppSnaps(userId);
  const next = existing.filter((s) => s.id !== snapId);
  await AsyncStorage.setItem(keyForUser(userId), JSON.stringify(next)).catch(
    () => undefined,
  );
};
