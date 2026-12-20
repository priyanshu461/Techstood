import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Play,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { api } from '@/lib/api';
import {
  getInAppSnaps,
  removeInAppSnap,
  type InAppSnapItem,
} from '@/lib/inAppSnaps';
import { isLessonPdfPrintable } from '@/lib/lessonPrintMeta';
import {
  downloadLessonPdf,
  getDownloadedNotes,
  openOrSharePdf,
  removeDownloadedNote,
  type DownloadedNoteItem,
} from '@/lib/notesStorage';
import {
  getDownloadedVideos,
  removeDownloadedVideo,
  type DownloadedVideoItem,
} from '@/lib/videoDownloads';
import { awardRewardPoints } from '@/lib/rewardsClient';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

interface AvailableNoteRow {
  id: string;
  course_id: string;
  title: string;
  pdf_notes_url: string;
  allow_print?: boolean | null;
  course?: { title: string } | null;
}

const formatSnapTs = (secs: number): string => {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};

const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function NotesScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const [downloaded, setDownloaded] = useState<DownloadedNoteItem[]>([]);
  const [downloadedVideos, setDownloadedVideos] = useState<
    DownloadedVideoItem[]
  >([]);
  const [activeTab, setActiveTab] = useState<'pdfs' | 'videos' | 'snaps'>(
    'pdfs',
  );
  const [availableNotes, setAvailableNotes] = useState<AvailableNoteRow[]>([]);
  const [snaps, setSnaps] = useState<InAppSnapItem[]>([]);
  const [previewSnap, setPreviewSnap] = useState<InAppSnapItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadNotes = useCallback(async () => {
    try {
      const [localList, localVideos, remoteRes, localSnaps] = await Promise.all([
        getDownloadedNotes(),
        getDownloadedVideos(),
        supabase
          .from('recorded_lessons')
          .select('id, course_id, title, pdf_notes_url, allow_print, course:courses(title)')
          .not('pdf_notes_url', 'is', null)
          .order('created_at', { ascending: false }),
        getInAppSnaps(profile?.id),
      ]);

      setDownloaded(localList);
      setDownloadedVideos(localVideos);
      setSnaps(localSnaps);
      let rows = (remoteRes.data as unknown as AvailableNoteRow[]) ?? [];
      if (remoteRes.error?.message?.includes('allow_print')) {
        const fallback = await supabase
          .from('recorded_lessons')
          .select('id, course_id, title, pdf_notes_url, course:courses(title)')
          .not('pdf_notes_url', 'is', null)
          .order('created_at', { ascending: false });
        rows = (fallback.data as unknown as AvailableNoteRow[]) ?? [];
      }
      setAvailableNotes(rows);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id]);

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
      void awardRewardPoints('pdf_read', row.id, `Read PDF: ${row.title}`);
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
    const runDelete = async () => {
      await removeDownloadedNote(item.lessonId);
      setDownloaded((prev) =>
        prev.filter((d) => d.lessonId !== item.lessonId),
      );
    };

    if (Platform.OS === 'web') {
      void runDelete();
      return;
    }

    Alert.alert(
      'Remove Offline PDF?',
      `Delete "${item.lessonTitle}" from device storage?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void runDelete(),
        },
      ],
    );
  };

  return (
    <ResponsiveShell
      title="Downloads & Library"
      subtitle="Offline PDFs, saved class videos & protected in-app snaps"
    >
      <View className="border-b border-brand-border bg-white px-4 py-3">
        <View className="flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
          <Search color="#64748B" size={16} />
          <TextInput
            className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
            placeholder="Search PDFs, offline videos, or snaps..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>

        <View className="mt-3 flex-row gap-2">
          {(
            [
              { id: 'pdfs', label: `PDF Notes (${downloaded.length})` },
              { id: 'videos', label: `Videos (${downloadedVideos.length})` },
              { id: 'snaps', label: `Video Snaps (${snaps.length})` },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                className={`flex-1 items-center rounded-xl border py-2 ${
                  active
                    ? 'border-brand-crimson bg-brand-crimson'
                    : 'border-brand-border bg-slate-50'
                }`}
              >
                <Text
                  numberOfLines={1}
                  className={`text-[11px] font-extrabold ${
                    active ? 'text-white' : 'text-brand-ink'
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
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
            {/* Tab 2: Offline Saved Videos (Sandboxed In-App Only) */}
            {activeTab === 'videos' ? (
              <View className="mb-6">
                <View className="mb-2.5 flex-row items-center justify-between">
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-brand-ink">
                    Offline Videos ({downloadedVideos.length})
                  </Text>
                  <View className="flex-row items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5">
                    <Lock color="#059669" size={10} />
                    <Text className="text-[9px] font-bold text-emerald-700">
                      Protected In-App Only
                    </Text>
                  </View>
                </View>

                {downloadedVideos.length === 0 ? (
                  <View className="items-center rounded-2xl border border-brand-border bg-white p-8">
                    <Play color="#94A3B8" size={32} />
                    <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
                      No Offline Videos Yet
                    </Text>
                    <Text className="mt-1 text-center text-xs text-brand-muted">
                      Open any recorded class in the TechStood Android app and tap
                      Offline to save it privately inside the app.
                    </Text>
                  </View>
                ) : (
                  downloadedVideos
                    .filter((v) => {
                      const q = searchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        v.lessonTitle.toLowerCase().includes(q) ||
                        v.courseTitle.toLowerCase().includes(q)
                      );
                    })
                    .map((vid) => (
                      <View
                        key={vid.lessonId}
                        className="mb-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                      >
                        <Text className="text-[10px] font-extrabold uppercase text-brand-success">
                          OFFLINE READY • {formatBytes(vid.sizeBytes)}
                        </Text>
                        <Text className="mt-1 text-sm font-extrabold text-brand-ink">
                          {vid.lessonTitle}
                        </Text>
                        <Text className="mt-0.5 text-xs text-brand-muted">
                          {vid.courseTitle}
                        </Text>
                        <View className="mt-3 flex-row gap-2">
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/course/player',
                                params: {
                                  courseId: vid.courseId,
                                  lessonId: vid.lessonId,
                                },
                              })
                            }
                            className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-crimson py-2.5"
                          >
                            <Play color="#FFFFFF" size={13} fill="#FFFFFF" />
                            <Text className="text-xs font-extrabold text-white">
                              Play Offline
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              void removeDownloadedVideo(vid.lessonId).then(
                                () =>
                                  setDownloadedVideos((prev) =>
                                    prev.filter(
                                      (x) => x.lessonId !== vid.lessonId,
                                    ),
                                  ),
                              );
                            }}
                            className="items-center justify-center rounded-xl bg-red-50 px-3.5 py-2.5"
                          >
                            <Trash2 color="#D9232D" size={15} />
                          </Pressable>
                        </View>
                      </View>
                    ))
                )}
              </View>
            ) : null}

            {/* Tab 3: Protected In-App Video Snaps (Real Screenshots) */}
            {activeTab === 'snaps' ? (
              <View className="mb-6">
                <View className="mb-2.5 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-1.5">
                    <Camera color="#D9232D" size={15} />
                    <Text className="text-sm font-extrabold uppercase tracking-wider text-brand-ink">
                      Video Snaps ({snaps.length})
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5">
                    <Lock color="#475569" size={10} />
                    <Text className="text-[9px] font-bold text-slate-600">
                      Protected In-App Only
                    </Text>
                  </View>
                </View>

                {snaps.length === 0 ? (
                  <View className="items-center rounded-2xl border border-brand-border bg-white p-8">
                    <Camera color="#94A3B8" size={32} />
                    <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
                      No Video Screenshots Yet
                    </Text>
                    <Text className="mt-1 text-center text-xs text-brand-muted">
                      Tap the camera icon inside any video lecture to save a
                      protected screenshot here.
                    </Text>
                  </View>
                ) : (
                  <View className="flex-row flex-wrap gap-3">
                    {snaps
                      .filter((s) => {
                        const q = searchQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          s.title.toLowerCase().includes(q) ||
                          s.courseTitle.toLowerCase().includes(q)
                        );
                      })
                      .map((snap) => (
                        <Pressable
                          key={snap.id}
                          onPress={() => setPreviewSnap(snap)}
                          className="w-[48%] overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm"
                        >
                          {snap.imageDataUrl ? (
                            <Image
                              source={{ uri: snap.imageDataUrl }}
                              style={{ width: '100%', height: 112 }}
                              resizeMode="cover"
                            />
                          ) : (
                            <View className="h-[112px] items-center justify-center bg-slate-900 px-2">
                              <Camera color="#FBBF24" size={22} />
                              <Text className="mt-1 text-center text-[10px] font-bold text-slate-200">
                                Saved at {formatSnapTs(snap.timestampSeconds)}
                              </Text>
                            </View>
                          )}
                          <View className="p-2.5">
                            <Text
                              numberOfLines={1}
                              className="text-xs font-extrabold text-brand-ink"
                            >
                              {snap.title}
                            </Text>
                            <Text
                              numberOfLines={1}
                              className="mt-0.5 text-[10px] font-semibold text-brand-muted"
                            >
                              {snap.courseTitle} •{' '}
                              {formatSnapTs(snap.timestampSeconds)}
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                  </View>
                )}
              </View>
            ) : null}

            {/* Tab 1: PDF Notes (Offline + Available) */}
            {activeTab === 'pdfs' ? (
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
                      <View className="flex-row flex-wrap items-center gap-1.5">
                        <CheckCircle2 color="#059669" size={13} />
                        <Text className="text-[10px] font-extrabold uppercase text-brand-success">
                          OFFLINE READY • {formatBytes(item.sizeBytes)}
                        </Text>
                        {(() => {
                          const match = availableNotes.find(
                            (n) => n.id === item.lessonId,
                          );
                          const printable = match
                            ? isLessonPdfPrintable(match)
                            : false;
                          return printable ? (
                            <View className="flex-row items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5">
                              <Printer color="#059669" size={9} />
                              <Text className="text-[9px] font-extrabold text-emerald-700">
                                PRINTABLE
                              </Text>
                            </View>
                          ) : (
                            <View className="flex-row items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5">
                              <Lock color="#64748B" size={9} />
                              <Text className="text-[9px] font-bold text-slate-600">
                                PRINT LOCKED
                              </Text>
                            </View>
                          );
                        })()}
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
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Watermarked In-App Video Snap Preview Modal */}
      <Modal
        visible={Boolean(previewSnap)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewSnap(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/75 p-5">
          {previewSnap ? (
            <View className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
              <View className="flex-row items-center justify-between border-b border-slate-200 px-4 py-3">
                <View className="flex-1 pr-2">
                  <Text
                    numberOfLines={1}
                    className="text-sm font-extrabold text-brand-ink"
                  >
                    {previewSnap.title}
                  </Text>
                  <Text className="text-[11px] text-brand-muted">
                    {previewSnap.courseTitle} •{' '}
                    {formatSnapTs(previewSnap.timestampSeconds)} (In-App Only)
                  </Text>
                </View>
                <Pressable
                  onPress={() => setPreviewSnap(null)}
                  className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                >
                  <X color="#0F172A" size={16} />
                </Pressable>
              </View>

              {previewSnap.imageDataUrl ? (
                <Image
                  source={{ uri: previewSnap.imageDataUrl }}
                  style={{ width: '100%', height: 240 }}
                  resizeMode="contain"
                  className="bg-black"
                />
              ) : (
                <View className="h-40 items-center justify-center bg-brand-ink px-5">
                  <Camera color="#FBBF24" size={30} />
                  <Text className="mt-2 text-center text-xs font-semibold text-slate-200">
                    Timestamp bookmark saved at{' '}
                    {formatSnapTs(previewSnap.timestampSeconds)} inside your protected TechStood library.
                  </Text>
                </View>
              )}

              <View className="flex-row gap-2 p-4">
                <Pressable
                  onPress={() => {
                    const target = previewSnap;
                    setPreviewSnap(null);
                    router.push({
                      pathname: '/course/player',
                      params: {
                        courseId: target.courseId,
                        resumeAt: String(target.timestampSeconds),
                        ...(target.lessonId ? { lessonId: target.lessonId } : {}),
                        ...(target.sessionId
                          ? { sessionId: target.sessionId }
                          : {}),
                      },
                    });
                  }}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-crimson py-3"
                >
                  <Play color="#FFFFFF" size={13} fill="#FFFFFF" />
                  <Text className="text-xs font-extrabold text-white">
                    Jump to {formatSnapTs(previewSnap.timestampSeconds)}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const id = previewSnap.id;
                    setPreviewSnap(null);
                    void removeInAppSnap(profile?.id, id).then(() =>
                      setSnaps((prev) => prev.filter((s) => s.id !== id)),
                    );
                  }}
                  className="items-center justify-center rounded-xl bg-red-50 px-4 py-3"
                >
                  <Trash2 color="#D9232D" size={16} />
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </ResponsiveShell>
  );
}
