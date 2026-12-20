import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';

export interface DownloadedVideoItem {
  lessonId: string;
  courseId: string;
  courseTitle: string;
  lessonTitle: string;
  localUri: string;
  sizeBytes: number;
  durationSeconds?: number;
  downloadedAt: string;
}

const STORAGE_KEY = 'techstood_offline_videos_v1';
const VIDEO_DIR = `${FileSystem.documentDirectory ?? ''}techstood_private_videos/`;

const ensureDir = async (): Promise<void> => {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) return;
  const info = await FileSystem.getInfoAsync(VIDEO_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(VIDEO_DIR, { intermediates: true });
  }
};

export const getDownloadedVideos = async (): Promise<DownloadedVideoItem[]> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as DownloadedVideoItem[];
    if (!Array.isArray(list)) return [];
    if (Platform.OS === 'web') return list;

    const valid: DownloadedVideoItem[] = [];
    for (const item of list) {
      try {
        const info = await FileSystem.getInfoAsync(item.localUri);
        if (info.exists) valid.push(item);
      } catch {
        // skip missing files
      }
    }
    if (valid.length !== list.length) {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return [];
  }
};

export const downloadLessonVideoOffline = async (params: {
  lessonId: string;
  courseId: string;
  courseTitle: string;
  lessonTitle: string;
  videoUrl: string;
  durationSeconds?: number;
  onProgress?: (fraction: number) => void;
}): Promise<DownloadedVideoItem> => {
  if (Platform.OS === 'web') {
    throw new Error(
      'Offline encrypted video storage is available in the TechStood Android app.',
    );
  }
  if (!FileSystem.documentDirectory) {
    throw new Error('App private storage is unavailable on this device.');
  }

  await ensureDir();
  const safeId = params.lessonId.replace(/[^a-zA-Z0-9_-]/g, '');
  const targetUri = `${VIDEO_DIR}lesson_${safeId}.mp4`;

  const resumable = FileSystem.createDownloadResumable(
    params.videoUrl,
    targetUri,
    {},
    (progress) => {
      if (progress.totalBytesExpectedToWrite > 0) {
        params.onProgress?.(
          Math.min(
            1,
            progress.totalBytesWritten / progress.totalBytesExpectedToWrite,
          ),
        );
      }
    },
  );

  const result = await resumable.downloadAsync();
  if (!result || result.status >= 400) {
    await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(
      () => undefined,
    );
    throw new Error('Could not download video stream for offline viewing.');
  }

  const info = await FileSystem.getInfoAsync(result.uri);
  const sizeBytes = info.exists && 'size' in info ? Number(info.size ?? 0) : 0;

  const entry: DownloadedVideoItem = {
    lessonId: params.lessonId,
    courseId: params.courseId,
    courseTitle: params.courseTitle,
    lessonTitle: params.lessonTitle,
    localUri: result.uri,
    sizeBytes,
    durationSeconds: params.durationSeconds,
    downloadedAt: new Date().toISOString(),
  };

  const existing = await getDownloadedVideos();
  const next = [
    entry,
    ...existing.filter((item) => item.lessonId !== params.lessonId),
  ];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return entry;
};

export const removeDownloadedVideo = async (
  lessonId: string,
): Promise<void> => {
  const existing = await getDownloadedVideos();
  const target = existing.find((item) => item.lessonId === lessonId);
  if (target && Platform.OS !== 'web') {
    await FileSystem.deleteAsync(target.localUri, { idempotent: true }).catch(
      () => undefined,
    );
  }
  const next = existing.filter((item) => item.lessonId !== lessonId);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
};

export const getOfflineVideoUriForLesson = async (
  lessonId: string,
): Promise<string | null> => {
  if (Platform.OS === 'web') return null;
  const list = await getDownloadedVideos();
  const found = list.find((item) => item.lessonId === lessonId);
  return found?.localUri ?? null;
};
