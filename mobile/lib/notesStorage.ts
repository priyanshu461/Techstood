import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert, Linking, Platform } from 'react-native';
import { getDesktopBridge } from '@/lib/desktopBridge';

const STORAGE_KEY = 'techstood_downloaded_notes_v1';

export interface DownloadedNoteItem {
  lessonId: string;
  courseId: string;
  courseTitle: string;
  lessonTitle: string;
  localUri: string;
  sizeBytes: number;
  downloadedAt: string;
}

const ensureNotesDir = async (): Promise<string> => {
  const baseDir = FileSystem.documentDirectory;
  if (!baseDir) {
    throw new Error('Device document directory is unavailable.');
  }
  const notesDir = `${baseDir}notes/`;
  const info = await FileSystem.getInfoAsync(notesDir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(notesDir, { intermediates: true });
  }
  return notesDir;
};

export const getDownloadedNotes = async (): Promise<DownloadedNoteItem[]> => {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as DownloadedNoteItem[];
    if (Platform.OS === 'web') {
      return parsed;
    }

    const verified: DownloadedNoteItem[] = [];
    for (const item of parsed) {
      const info = await FileSystem.getInfoAsync(item.localUri);
      if (info.exists) {
        verified.push(item);
      }
    }
    if (verified.length !== parsed.length) {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(verified));
    }
    return verified;
  } catch {
    return [];
  }
};

export const downloadLessonPdf = async (params: {
  lessonId: string;
  courseId: string;
  courseTitle: string;
  lessonTitle: string;
  pdfUrl: string;
}): Promise<DownloadedNoteItem> => {
  if (Platform.OS === 'web') {
    const desktop = getDesktopBridge();
    if (desktop) {
      const saved = await desktop.saveAndOpenPdf(
        params.pdfUrl,
        `${params.courseTitle}-${params.lessonTitle}`,
      );
      if (saved.canceled) {
        throw new Error('Download canceled.');
      }
      const desktopEntry: DownloadedNoteItem = {
        lessonId: params.lessonId,
        courseId: params.courseId,
        courseTitle: params.courseTitle,
        lessonTitle: params.lessonTitle,
        localUri: params.pdfUrl,
        sizeBytes: 0,
        downloadedAt: new Date().toISOString(),
      };
      const existing = await getDownloadedNotes();
      const filtered = existing.filter(
        (item) => item.lessonId !== params.lessonId,
      );
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify([desktopEntry, ...filtered]),
      );
      return desktopEntry;
    }

    if (typeof window !== 'undefined') {
      window.open(params.pdfUrl, '_blank', 'noopener,noreferrer');
    } else {
      await Linking.openURL(params.pdfUrl);
    }

    const webEntry: DownloadedNoteItem = {
      lessonId: params.lessonId,
      courseId: params.courseId,
      courseTitle: params.courseTitle,
      lessonTitle: params.lessonTitle,
      localUri: params.pdfUrl,
      sizeBytes: 0,
      downloadedAt: new Date().toISOString(),
    };
    const existing = await getDownloadedNotes();
    const filtered = existing.filter((item) => item.lessonId !== params.lessonId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([webEntry, ...filtered]));
    return webEntry;
  }

  const notesDir = await ensureNotesDir();
  const safeId = params.lessonId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const targetUri = `${notesDir}${safeId}.pdf`;

  const result = await FileSystem.downloadAsync(params.pdfUrl, targetUri);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Failed to download PDF (HTTP ${result.status})`);
  }

  const info = await FileSystem.getInfoAsync(result.uri);
  const sizeBytes = info.exists && 'size' in info ? info.size : 0;

  const entry: DownloadedNoteItem = {
    lessonId: params.lessonId,
    courseId: params.courseId,
    courseTitle: params.courseTitle,
    lessonTitle: params.lessonTitle,
    localUri: result.uri,
    sizeBytes,
    downloadedAt: new Date().toISOString(),
  };

  const existing = await getDownloadedNotes();
  const filtered = existing.filter((item) => item.lessonId !== params.lessonId);
  const next = [entry, ...filtered];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));

  return entry;
};

export const removeDownloadedNote = async (lessonId: string): Promise<void> => {
  const existing = await getDownloadedNotes();
  const target = existing.find((item) => item.lessonId === lessonId);
  if (target && Platform.OS !== 'web') {
    await FileSystem.deleteAsync(target.localUri, { idempotent: true });
  }
  const remaining = existing.filter((item) => item.lessonId !== lessonId);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
};

export const openOrSharePdf = async (
  localUri: string,
  title?: string,
): Promise<void> => {
  if (Platform.OS === 'web') {
    const desktop = getDesktopBridge();
    if (desktop) {
      await desktop.saveAndOpenPdf(localUri, title || 'TechStood-Notes');
      return;
    }

    if (typeof window !== 'undefined') {
      window.open(localUri, '_blank', 'noopener,noreferrer');
    } else {
      await Linking.openURL(localUri);
    }
    return;
  }

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    Alert.alert(
      'PDF Saved',
      `Saved locally at: ${localUri}. System PDF sharing is unavailable on this platform.`,
    );
    return;
  }

  await Sharing.shareAsync(localUri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: title ? `Open ${title}` : 'Open Class Notes PDF',
  });
};
