import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import {
  computeWatchPercent,
  formatRemainingDuration,
  isIncompleteWatch,
  type WatchProgressItem,
} from './watchProgressMath';

export {
  computeWatchPercent,
  formatRemainingDuration,
  isIncompleteWatch,
  type WatchProgressItem,
};

const STORAGE_PREFIX = 'techstood_watch_progress_v1';

const memoryMap = new Map<string, Record<string, WatchProgressItem>>();

const storageKeyForUser = (userId?: string | null) =>
  `${STORAGE_PREFIX}:${userId || 'anon'}`;

const readLocalMap = async (
  userId?: string | null,
): Promise<Record<string, WatchProgressItem>> => {
  const sk = storageKeyForUser(userId);
  if (memoryMap.has(sk)) {
    return memoryMap.get(sk)!;
  }
  try {
    const raw = await AsyncStorage.getItem(sk);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, WatchProgressItem>)
      : {};
    memoryMap.set(sk, parsed && typeof parsed === 'object' ? parsed : {});
    return memoryMap.get(sk)!;
  } catch {
    return {};
  }
};

const writeLocalMap = async (
  userId: string | null | undefined,
  map: Record<string, WatchProgressItem>,
): Promise<void> => {
  const sk = storageKeyForUser(userId);
  memoryMap.set(sk, map);
  try {
    await AsyncStorage.setItem(sk, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
};

export const saveWatchProgress = async (
  userId: string | null | undefined,
  input: {
    lessonId?: string;
    sessionId?: string;
    courseId: string;
    courseTitle?: string;
    title: string;
    subject?: string;
    positionSeconds: number;
    durationSeconds: number;
    completed?: boolean;
  },
): Promise<WatchProgressItem | null> => {
  const itemKey = input.lessonId
    ? `lesson:${input.lessonId}`
    : input.sessionId
      ? `session:${input.sessionId}`
      : null;
  if (!itemKey || !input.courseId) return null;

  const pos = Math.max(0, Math.floor(input.positionSeconds || 0));
  const dur = Math.max(0, Math.floor(input.durationSeconds || 0));
  const percent = computeWatchPercent(pos, dur);
  const completed = Boolean(input.completed || percent >= 92);

  const entry: WatchProgressItem = {
    key: itemKey,
    lessonId: input.lessonId,
    sessionId: input.sessionId,
    courseId: input.courseId,
    courseTitle: input.courseTitle,
    title: input.title,
    subject: input.subject,
    positionSeconds: pos,
    durationSeconds: dur,
    percent: completed ? 100 : percent,
    completed,
    dismissed: false,
    updatedAt: new Date().toISOString(),
  };

  const current = await readLocalMap(userId);
  const next = { ...current, [itemKey]: entry };
  await writeLocalMap(userId, next);

  // Best-effort Supabase cross-device sync (works immediately after migration runs)
  if (userId) {
    void Promise.resolve(
      supabase.from('watch_progress').upsert(
        {
          user_id: userId,
          item_key: itemKey,
          course_id: entry.courseId,
          lesson_id: entry.lessonId ?? null,
          session_id: entry.sessionId ?? null,
          title: entry.title,
          subject: entry.subject ?? '',
          position_seconds: entry.positionSeconds,
          duration_seconds: entry.durationSeconds,
          percent: entry.percent,
          completed: entry.completed,
          updated_at: entry.updatedAt,
        },
        { onConflict: 'user_id,item_key' },
      ),
    ).catch(() => undefined);
  }

  return entry;
};

export const dismissWatchProgress = async (
  userId: string | null | undefined,
  itemKey: string,
): Promise<void> => {
  const current = await readLocalMap(userId);
  const existing = current[itemKey];
  if (!existing) return;
  const next = {
    ...current,
    [itemKey]: { ...existing, dismissed: true, updatedAt: new Date().toISOString() },
  };
  await writeLocalMap(userId, next);
};

export const getSavedWatchPosition = async (
  userId: string | null | undefined,
  params: { lessonId?: string; sessionId?: string },
): Promise<WatchProgressItem | null> => {
  const key = params.lessonId
    ? `lesson:${params.lessonId}`
    : params.sessionId
      ? `session:${params.sessionId}`
      : null;
  if (!key) return null;
  const local = await readLocalMap(userId);
  return local[key] ?? null;
};

export const loadWatchProgressList = async (
  userId: string | null | undefined,
  courseId?: string,
): Promise<WatchProgressItem[]> => {
  const local = await readLocalMap(userId);
  const merged: Record<string, WatchProgressItem> = { ...local };

  if (userId) {
    try {
      let query = supabase
        .from('watch_progress')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(30);
      if (courseId) {
        query = query.eq('course_id', courseId);
      }
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        for (const row of data as Array<{
          item_key: string;
          course_id: string;
          lesson_id?: string | null;
          session_id?: string | null;
          title: string;
          subject?: string | null;
          position_seconds: number;
          duration_seconds: number;
          percent: number;
          completed: boolean;
          updated_at: string;
        }>) {
          const existing = merged[row.item_key];
          if (
            !existing ||
            new Date(row.updated_at).getTime() >
              new Date(existing.updatedAt).getTime()
          ) {
            merged[row.item_key] = {
              key: row.item_key,
              courseId: row.course_id,
              lessonId: row.lesson_id ?? undefined,
              sessionId: row.session_id ?? undefined,
              title: row.title,
              subject: row.subject ?? undefined,
              positionSeconds: Number(row.position_seconds || 0),
              durationSeconds: Number(row.duration_seconds || 0),
              percent: Number(row.percent || 0),
              completed: Boolean(row.completed),
              dismissed: existing?.dismissed ?? false,
              updatedAt: row.updated_at,
            };
          }
        }
        await writeLocalMap(userId, merged);
      }
    } catch {
      // Table not migrated yet — seamless local AsyncStorage fallback
    }
  }

  return Object.values(merged)
    .filter((item) => (!courseId ? true : item.courseId === courseId))
    .sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
};

export const getLatestIncompleteWatch = async (
  userId: string | null | undefined,
  courseId?: string,
): Promise<WatchProgressItem | null> => {
  const list = await loadWatchProgressList(userId, courseId);
  return list.find(isIncompleteWatch) ?? null;
};
