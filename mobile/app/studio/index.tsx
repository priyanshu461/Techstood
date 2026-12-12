import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  BookPlus,
  FileText,
  Radio,
  Upload,
  Video,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, LiveSession } from '@/types';

type StudioTab = 'batch' | 'live' | 'vod';

export default function TeacherStudioScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const [tab, setTab] = useState<StudioTab>('batch');

  const [myCourses, setMyCourses] = useState<Course[]>([]);
  const [mySessions, setMySessions] = useState<LiveSession[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [loadingCourses, setLoadingCourses] = useState(true);

  // Batch creation state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('999');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [savingBatch, setSavingBatch] = useState(false);

  // Live session creation state
  const [sessionTitle, setSessionTitle] = useState('');
  const [scheduleOffsetMins, setScheduleOffsetMins] = useState<'0' | '60' | '1440'>('0');
  const [savingSession, setSavingSession] = useState(false);
  const [startingSessionId, setStartingSessionId] = useState<string | null>(null);

  // VOD upload state
  const [lessonTitle, setLessonTitle] = useState('');
  const [durationMins, setDurationMins] = useState('45');
  const [pickedVideo, setPickedVideo] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [pickedPdf, setPickedPdf] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [manualVideoPath, setManualVideoPath] = useState('');
  const [uploadingVod, setUploadingVod] = useState(false);

  const isAllowed = profile?.role === 'teacher' || profile?.role === 'admin';

  const loadTeacherData = useCallback(async () => {
    if (!profile?.id || !isAllowed) {
      setLoadingCourses(false);
      return;
    }

    try {
      const courseQuery = supabase
        .from('courses')
        .select('*')
        .order('created_at', { ascending: false });

      if (profile.role === 'teacher') {
        courseQuery.eq('teacher_id', profile.id);
      }

      const { data: coursesData } = await courseQuery;
      const list = (coursesData as Course[]) ?? [];
      setMyCourses(list);

      if (list.length > 0 && !selectedCourseId) {
        setSelectedCourseId(list[0]!.id);
      }

      if (list.length > 0) {
        const { data: sessionsData } = await supabase
          .from('live_sessions')
          .select('*')
          .in(
            'course_id',
            list.map((c) => c.id),
          )
          .order('scheduled_at', { ascending: false })
          .limit(10);

        setMySessions((sessionsData as LiveSession[]) ?? []);
      }
    } finally {
      setLoadingCourses(false);
    }
  }, [isAllowed, profile?.id, profile?.role, selectedCourseId]);

  useEffect(() => {
    loadTeacherData();
  }, [loadTeacherData]);

  if (!isAllowed) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-lg font-extrabold text-brand-ink">
          Teacher / Admin Access Required
        </Text>
        <Text className="mt-1 text-center text-xs text-brand-muted">
          Switch your testing role to Teacher or Admin in Profile to open Studio.
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
        >
          <Text className="text-xs font-extrabold text-white">Go Back</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const handleCreateBatch = async () => {
    if (!title.trim()) {
      Alert.alert('Missing Title', 'Enter a batch title.');
      return;
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      Alert.alert('Invalid Price', 'Enter a valid numeric price (0 or more).');
      return;
    }

    setSavingBatch(true);
    try {
      const { data, error } = await supabase
        .from('courses')
        .insert({
          title: title.trim(),
          description: description.trim() || null,
          price: numericPrice,
          thumbnail_url: thumbnailUrl.trim() || null,
          teacher_id: profile!.id,
          is_published: publishNow,
        })
        .select('*')
        .single<Course>();

      if (error || !data) {
        Alert.alert('Error', error?.message ?? 'Could not create batch.');
        return;
      }

      setMyCourses((prev) => [data, ...prev]);
      setSelectedCourseId(data.id);
      setTitle('');
      setDescription('');
      setThumbnailUrl('');
      Alert.alert('Batch Created', `"${data.title}" is ready!`);
      setTab('live');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleCreateSession = async () => {
    if (!selectedCourseId) {
      Alert.alert('No Batch', 'Create or select a batch first.');
      return;
    }
    if (!sessionTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a live session title.');
      return;
    }

    setSavingSession(true);
    try {
      const scheduledAt = new Date(
        Date.now() + Number(scheduleOffsetMins) * 60 * 1000,
      ).toISOString();

      const { data, error } = await supabase
        .from('live_sessions')
        .insert({
          course_id: selectedCourseId,
          title: sessionTitle.trim(),
          scheduled_at: scheduledAt,
          status: 'scheduled',
        })
        .select('*')
        .single<LiveSession>();

      if (error || !data) {
        Alert.alert('Error', error?.message ?? 'Failed to schedule session.');
        return;
      }

      setMySessions((prev) => [data, ...prev]);
      setSessionTitle('');
      Alert.alert('Session Scheduled', 'Tap "Go Live Now" when ready to start.');
    } finally {
      setSavingSession(false);
    }
  };

  const handleGoLive = async (session: LiveSession) => {
    setStartingSessionId(session.id);
    try {
      await api.post('/api/livekit/rooms', { sessionId: session.id });
      setMySessions((prev) =>
        prev.map((s) =>
          s.id === session.id ? { ...s, status: 'live' } : s,
        ),
      );
      router.push(`/classroom/${session.id}`);
    } catch (err) {
      Alert.alert(
        'Room Error',
        err instanceof Error
          ? err.message
          : 'Could not start LiveKit room. Check backend server.',
      );
    } finally {
      setStartingSessionId(null);
    }
  };

  const pickVideoFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['video/mp4', 'video/*'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      setPickedVideo(res.assets[0]);
    }
  };

  const pickPdfFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      setPickedPdf(res.assets[0]);
    }
  };

  const handleUploadLesson = async () => {
    if (!selectedCourseId) {
      Alert.alert('No Batch', 'Select a batch first.');
      return;
    }
    if (!lessonTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a lesson title.');
      return;
    }
    if (!pickedVideo && !manualVideoPath.trim()) {
      Alert.alert(
        'Video Required',
        'Pick an MP4 video from device or enter a Supabase Storage path / MP4 URL.',
      );
      return;
    }

    setUploadingVod(true);
    try {
      let videoStoragePath = manualVideoPath.trim();

      if (pickedVideo) {
        const uploadMeta = await api.post<{
          storagePath: string;
          signedUrl: string;
        }>('/api/videos/upload-url', {
          courseId: selectedCourseId,
          fileName: pickedVideo.name || 'lecture.mp4',
        });

        const fileResp = await fetch(pickedVideo.uri);
        const blob = await fileResp.blob();

        const uploadResp = await fetch(uploadMeta.signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': pickedVideo.mimeType || 'video/mp4',
          },
          body: blob,
        });

        if (!uploadResp.ok) {
          throw new Error(`Video upload failed (${uploadResp.status})`);
        }
        videoStoragePath = uploadMeta.storagePath;
      }

      let pdfStoragePath: string | null = null;
      if (pickedPdf) {
        const safePdfName = (pickedPdf.name || 'notes.pdf').replace(
          /[^a-zA-Z0-9._-]/g,
          '_',
        );
        const targetPath = `${selectedCourseId}/${Date.now()}_${safePdfName}`;
        const pdfResp = await fetch(pickedPdf.uri);
        const pdfBlob = await pdfResp.blob();

        const { error: pdfErr } = await supabase.storage
          .from('course-notes')
          .upload(targetPath, pdfBlob, {
            contentType: 'application/pdf',
          });

        if (pdfErr) {
          throw pdfErr;
        }
        pdfStoragePath = targetPath;
      }

      const durationSeconds = Math.max(0, Math.round(Number(durationMins || 0) * 60));
      const { error: insertErr } = await supabase
        .from('recorded_lessons')
        .insert({
          course_id: selectedCourseId,
          title: lessonTitle.trim(),
          video_storage_path: videoStoragePath,
          duration: durationSeconds,
          pdf_notes_url: pdfStoragePath,
          order_index: 1,
        });

      if (insertErr) {
        throw insertErr;
      }

      setLessonTitle('');
      setPickedVideo(null);
      setPickedPdf(null);
      setManualVideoPath('');
      Alert.alert(
        'Lesson Uploaded',
        'Recorded lecture & PDF notes saved to Supabase Storage.',
      );
    } catch (err) {
      Alert.alert(
        'Upload Failed',
        err instanceof Error ? err.message : 'Unable to upload lesson.',
      );
    } finally {
      setUploadingVod(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      {/* Top Bar */}
      <View className="flex-row items-center gap-3 border-b border-brand-border bg-white px-4 py-3.5">
        <Pressable
          onPress={() => router.back()}
          className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
        <View>
          <Text className="text-lg font-extrabold text-brand-ink">
            Teacher Studio
          </Text>
          <Text className="text-[11px] font-semibold text-brand-muted">
            Create Batches • LiveKit Rooms • Supabase VOD
          </Text>
        </View>
      </View>

      {/* Studio Tabs */}
      <View className="flex-row gap-2 border-b border-brand-border bg-white px-4 py-2.5">
        {(
          [
            { id: 'batch', label: '1. New Batch', icon: BookPlus },
            { id: 'live', label: '2. Live Class', icon: Radio },
            { id: 'vod', label: '3. Upload VOD', icon: Video },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setTab(item.id)}
              className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 ${
                active ? 'bg-brand-crimson' : 'bg-slate-100'
              }`}
            >
              <Icon color={active ? '#FFFFFF' : '#475569'} size={14} />
              <Text
                className={`text-xs font-extrabold ${
                  active ? 'text-white' : 'text-brand-ink'
                }`}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Batch Selector for Live / VOD Tabs */}
        {tab !== 'batch' ? (
          <View className="mb-4 rounded-2xl border border-brand-border bg-white p-4">
            <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Select Target Batch
            </Text>
            {loadingCourses ? (
              <ActivityIndicator color="#D9232D" />
            ) : myCourses.length === 0 ? (
              <Text className="text-xs text-brand-muted">
                No batches found. Create a batch first in Tab 1.
              </Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {myCourses.map((course) => {
                  const selected = course.id === selectedCourseId;
                  return (
                    <Pressable
                      key={course.id}
                      onPress={() => setSelectedCourseId(course.id)}
                      className={`rounded-xl border px-3.5 py-2 ${
                        selected
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-brand-border bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          selected ? 'text-brand-crimson' : 'text-brand-ink'
                        }`}
                      >
                        {course.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        ) : null}

        {tab === 'batch' ? (
          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            <Text className="text-base font-extrabold text-brand-ink">
              Create New Course Batch
            </Text>

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Batch Title
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
              placeholder="e.g. SSC CGL 2026 Foundation Batch (Hindi + English)"
              placeholderTextColor="#94A3B8"
              value={title}
              onChangeText={setTitle}
            />

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Description
            </Text>
            <TextInput
              className="h-24 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
              placeholder="Daily live classes, bilingual PDF notes & test series..."
              placeholderTextColor="#94A3B8"
              multiline
              textAlignVertical="top"
              value={description}
              onChangeText={setDescription}
            />

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Fee in INR (₹)
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-bold text-brand-ink"
              placeholder="999"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              value={price}
              onChangeText={setPrice}
            />

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Thumbnail URL (Optional)
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
              placeholder="https://..."
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              value={thumbnailUrl}
              onChangeText={setThumbnailUrl}
            />

            <View className="mt-4 flex-row items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
              <View className="flex-1 pr-3">
                <Text className="text-sm font-bold text-brand-ink">
                  Publish Immediately
                </Text>
                <Text className="text-[11px] text-brand-muted">
                  Visible to all students on Home Marketplace
                </Text>
              </View>
              <Switch
                value={publishNow}
                onValueChange={setPublishNow}
                trackColor={{ false: '#CBD5E1', true: '#D9232D' }}
              />
            </View>

            <Pressable
              disabled={savingBatch}
              onPress={handleCreateBatch}
              className="mt-5 items-center justify-center rounded-2xl bg-brand-crimson py-4"
            >
              {savingBatch ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                  Create Batch
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {tab === 'live' ? (
          <>
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <Text className="text-base font-extrabold text-brand-ink">
                Schedule LiveKit Classroom
              </Text>

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Lecture Topic
              </Text>
              <TextInput
                className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="e.g. Indian Polity - Fundamental Rights (Live)"
                placeholderTextColor="#94A3B8"
                value={sessionTitle}
                onChangeText={setSessionTitle}
              />

              <Text className="mb-2 mt-4 text-xs font-bold uppercase text-brand-muted">
                Start Time
              </Text>
              <View className="flex-row gap-2">
                {(
                  [
                    { id: '0', label: 'Right Now' },
                    { id: '60', label: '+1 Hour' },
                    { id: '1440', label: 'Tomorrow' },
                  ] as const
                ).map((opt) => (
                  <Pressable
                    key={opt.id}
                    onPress={() => setScheduleOffsetMins(opt.id)}
                    className={`flex-1 items-center rounded-xl border py-2.5 ${
                      scheduleOffsetMins === opt.id
                        ? 'border-brand-crimson bg-red-50'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        scheduleOffsetMins === opt.id
                          ? 'text-brand-crimson'
                          : 'text-brand-ink'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                disabled={savingSession}
                onPress={handleCreateSession}
                className="mt-5 items-center justify-center rounded-2xl bg-brand-indigo py-4"
              >
                {savingSession ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                    Create Live Session
                  </Text>
                )}
              </Pressable>
            </View>

            {/* Existing Sessions */}
            <Text className="mb-2.5 mt-5 text-sm font-extrabold text-brand-ink">
              Your Scheduled & Live Sessions
            </Text>
            {mySessions.map((session) => (
              <View
                key={session.id}
                className="mb-3 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-extrabold text-brand-ink">
                    {session.title}
                  </Text>
                  <Text className="mt-0.5 text-[11px] font-semibold uppercase text-brand-muted">
                    Status: {session.status}
                  </Text>
                </View>

                <Pressable
                  disabled={startingSessionId === session.id}
                  onPress={() => handleGoLive(session)}
                  className="rounded-xl bg-brand-crimson px-4 py-2.5"
                >
                  {startingSessionId === session.id ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text className="text-xs font-extrabold uppercase text-white">
                      {session.status === 'live' ? 'Enter Room' : 'Go Live Now'}
                    </Text>
                  )}
                </Pressable>
              </View>
            ))}
          </>
        ) : null}

        {tab === 'vod' ? (
          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            <Text className="text-base font-extrabold text-brand-ink">
              Upload Recorded Lecture & PDF Notes
            </Text>
            <Text className="mt-1 text-xs text-brand-muted">
              Videos are stored privately in Supabase Storage (`course-videos`)
              and played via signed URLs.
            </Text>

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Lesson Title
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
              placeholder="Lecture 01: Number System Basics"
              placeholderTextColor="#94A3B8"
              value={lessonTitle}
              onChangeText={setLessonTitle}
            />

            <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
              Duration (Minutes)
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-bold text-brand-ink"
              keyboardType="numeric"
              value={durationMins}
              onChangeText={setDurationMins}
            />

            <Pressable
              onPress={pickVideoFile}
              className="mt-4 flex-row items-center justify-between rounded-2xl border border-dashed border-brand-crimson bg-red-50/60 p-4"
            >
              <View className="flex-row items-center gap-2.5">
                <Upload color="#D9232D" size={18} />
                <Text className="text-xs font-extrabold text-brand-crimson">
                  {pickedVideo ? pickedVideo.name : 'Pick MP4 Video from Device'}
                </Text>
              </View>
            </Pressable>

            <Text className="mb-1.5 mt-3 text-[11px] font-bold uppercase text-brand-muted">
              Or Paste Storage Path / Demo MP4 URL
            </Text>
            <TextInput
              className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
              placeholder="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              value={manualVideoPath}
              onChangeText={setManualVideoPath}
            />

            <Pressable
              onPress={pickPdfFile}
              className="mt-4 flex-row items-center gap-2.5 rounded-2xl border border-brand-border bg-slate-50 p-4"
            >
              <FileText color="#1E293B" size={18} />
              <Text className="text-xs font-bold text-brand-ink">
                {pickedPdf ? pickedPdf.name : 'Attach PDF Class Notes (Optional)'}
              </Text>
            </Pressable>

            <Pressable
              disabled={uploadingVod}
              onPress={handleUploadLesson}
              className="mt-5 items-center justify-center rounded-2xl bg-brand-crimson py-4"
            >
              {uploadingVod ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                  Save Recorded Lesson
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

