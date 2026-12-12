import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Search,
  Trash2,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import {
  downloadLessonPdf,
  getDownloadedNotes,
  openOrSharePdf,
  removeDownloadedNote,
  type DownloadedNoteItem,
} from '@/lib/notesStorage';
import { supabase } from '@/lib/supabase';

interface AvailableNoteRow {
  id: string;
  course_id: string;
  title: string;
  pdf_notes_url: string;
  course?: { title: string } | null;
}

const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function NotesScreen() {
  const [downloaded, setDownloaded] = useState<DownloadedNoteItem[]>([]);
  const [availableNotes, setAvailableNotes] = useState<AvailableNoteRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadNotes = useCallback(async () => {
    try {
      const [localList, remoteRes] = await Promise.all([
        getDownloadedNotes(),
        supabase
          .from('recorded_lessons')
          .select('id, course_id, title, pdf_notes_url, course:courses(title)')
          .not('pdf_notes_url', 'is', null)
          .order('created_at', { ascending: false }),
      ]);

      setDownloaded(localList);
      setAvailableNotes(
        (remoteRes.data as unknown as AvailableNoteRow[]) ?? [],
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadNotes();
    }, [loadNotes]),
  );

  const downloadedIds = useMemo(
    () => new Set(downloaded.map((d) => d.lessonId)),
    [downloaded],
  );

  const filteredDownloaded = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return downloaded;
    return downloaded.filter(
      (item) =>
        item.lessonTitle.toLowerCase().includes(q) ||
        item.courseTitle.toLowerCase().includes(q),
    );
  }, [downloaded, searchQuery]);

  const filteredCloudNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableNotes.filter((row) => {
      if (downloadedIds.has(row.id)) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        (row.course?.title ?? '').toLowerCase().includes(q)
      );
    });
  }, [availableNotes, downloadedIds, searchQuery]);

  const handleDownloadFromBatch = async (row: AvailableNoteRow) => {
    setDownloadingId(row.id);
    try {
      const playback = await api.get<{ pdfNotesUrl: string | null }>(
        `/api/videos/lessons/${row.id}/playback`,
      );

      if (!playback.pdfNotesUrl) {
        Alert.alert('Unavailable', 'PDF URL could not be signed.');
        return;
      }

      const item = await downloadLessonPdf({
        lessonId: row.id,
        courseId: row.course_id,
        courseTitle: row.course?.title ?? 'Batch Notes',
        lessonTitle: row.title,
        pdfUrl: playback.pdfNotesUrl,
      });

      setDownloaded((prev) => [item, ...prev]);
    } catch (err) {
      Alert.alert(
        'Download Failed',
        err instanceof Error ? err.message : 'Unable to download PDF.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = (item: DownloadedNoteItem) => {
    Alert.alert(
      'Remove Offline PDF?',
      `Delete "${item.lessonTitle}" from device storage?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await removeDownloadedNote(item.lessonId);
            setDownloaded((prev) =>
              prev.filter((d) => d.lessonId !== item.lessonId),
            );
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="border-b border-brand-border bg-white px-4 py-3.5">
        <Text className="text-xl font-extrabold text-brand-ink">
          Downloads & PDF Notes
        </Text>
        <Text className="text-xs font-medium text-brand-muted">
          Offline study material from your enrolled batches
        </Text>

        <View className="mt-3 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
          <Search color="#64748B" size={16} />
          <TextInput
            className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
            placeholder="Search downloaded or batch PDFs..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadNotes();
            }}
            tintColor="#D9232D"
          />
        }
      >
        {loading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : (
          <>
            {/* Offline Downloaded Section */}
            <View className="mb-2.5 flex-row items-center justify-between">
              <Text className="text-sm font-extrabold uppercase tracking-wider text-brand-ink">
                Saved Offline ({filteredDownloaded.length})
              </Text>
            </View>

            {filteredDownloaded.length === 0 ? (
              <View className="mb-6 items-center rounded-2xl border border-brand-border bg-white p-6">
                <FileText color="#94A3B8" size={30} />
                <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
                  No Offline PDFs Saved
                </Text>
                <Text className="mt-1 text-center text-xs text-brand-muted">
                  Download class PDFs from any lecture player or from Available
                  Batch Notes below.
                </Text>
              </View>
            ) : (
              filteredDownloaded.map((item) => (
                <View
                  key={item.lessonId}
                  className="mb-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-3">
                      <View className="flex-row items-center gap-1.5">
                        <CheckCircle2 color="#059669" size={13} />
                        <Text className="text-[10px] font-extrabold uppercase text-brand-success">
                          OFFLINE READY • {formatBytes(item.sizeBytes)}
                        </Text>
                      </View>
                      <Text className="mt-1 text-sm font-extrabold text-brand-ink">
                        {item.lessonTitle}
                      </Text>
                      <Text className="mt-0.5 text-xs text-brand-muted">
                        {item.courseTitle}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => handleDelete(item)}
                      className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                    >
                      <Trash2 color="#D9232D" size={15} />
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() =>
                      openOrSharePdf(item.localUri, item.lessonTitle)
                    }
                    className="mt-3 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-indigo py-2.5"
                  >
                    <ExternalLink color="#FFFFFF" size={14} />
                    <Text className="text-xs font-extrabold text-white">
                      Open PDF Viewer
                    </Text>
                  </Pressable>
                </View>
              ))
            )}

            {/* Cloud Batch Notes Available to Download */}
            {filteredCloudNotes.length > 0 ? (
              <>
                <Text className="mb-2.5 mt-4 text-sm font-extrabold uppercase tracking-wider text-brand-ink">
                  Available Batch Notes ({filteredCloudNotes.length})
                </Text>
                {filteredCloudNotes.map((row) => (
                  <View
                    key={row.id}
                    className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
                  >
                    <View className="flex-1 pr-3">
                      <Text className="text-sm font-extrabold text-brand-ink">
                        {row.title}
                      </Text>
                      <Text className="mt-0.5 text-xs text-brand-muted">
                        {row.course?.title ?? 'Enrolled Batch'}
                      </Text>
                    </View>

                    <Pressable
                      disabled={downloadingId === row.id}
                      onPress={() => handleDownloadFromBatch(row)}
                      className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-3.5 py-2.5"
                    >
                      {downloadingId === row.id ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Download color="#FFFFFF" size={14} />
                          <Text className="text-xs font-extrabold text-white">
                            Download
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
