import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  ArrowLeft,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  Megaphone,
  PlusCircle,
  Radio,
  StopCircle,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import { extractCourseMetadata } from '@/lib/courseSubjects';
import { encodePdfUrlWithPrintFlag } from '@/lib/lessonPrintMeta';
import { supabase } from '@/lib/supabase';
import {
  TEST_CATEGORY_OPTIONS,
  encodeTestDescriptionWithMeta,
  extractTestMetadata,
  getTestCategoryMeta,
  type TestCategory,
} from '@/lib/testConfig';
import {
  encodeQuestionExplanationWithMeta,
  parseMockQuestion,
} from '@/lib/testbookHelper';
import { extractYouTubeVideoId } from '@/lib/youtube';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  Course,
  LiveSession,
  MockQuestion,
  MockTest,
  RecordedLesson,
  SessionAttendance,
  StreamProvider,
  VideoProvider,
} from '@/types';

type StudioTab = 'live' | 'vod' | 'tests' | 'notices';

export default function TeacherStudioScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; courseId?: string }>();
  const profile = useAuthStore((s) => s.profile);

  const initialTab: StudioTab =
    params.tab === 'vod' || params.tab === 'tests' || params.tab === 'notices'
      ? params.tab
      : 'live';
  const [tab, setTab] = useState<StudioTab>(initialTab);

  useEffect(() => {
    if (
      params.tab === 'live' ||
      params.tab === 'vod' ||
      params.tab === 'tests' ||
      params.tab === 'notices'
    ) {
      setTab(params.tab);
    }
  }, [params.tab]);

  const [assignedCourses, setAssignedCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    params.courseId ?? '',
  );
  const [mySessions, setMySessions] = useState<LiveSession[]>([]);
  const [courseLessons, setCourseLessons] = useState<RecordedLesson[]>([]);
  const [courseTests, setCourseTests] = useState<MockTest[]>([]);
  const [selectedTestId, setSelectedTestId] = useState<string>('');
  const [testQuestions, setTestQuestions] = useState<MockQuestion[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [schemaMissingMsg, setSchemaMissingMsg] = useState<string | null>(null);

  // Live session state
  const [sessionTitle, setSessionTitle] = useState('');
  const [liveSubject, setLiveSubject] = useState('');
  const [streamProvider, setStreamProvider] =
    useState<StreamProvider>('livekit');
  const [liveYoutubeInput, setLiveYoutubeInput] = useState('');
  const [scheduleOffsetMins, setScheduleOffsetMins] = useState<
    '0' | '60' | '1440'
  >('0');
  const [savingSession, setSavingSession] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);

  // Attendance modal state
  const [attendanceModalSession, setAttendanceModalSession] =
    useState<LiveSession | null>(null);
  const [attendanceRows, setAttendanceRows] = useState<SessionAttendance[]>([]);
  const [loadingAttendance, setLoadingAttendance] = useState(false);

  // VOD state (Supabase MP4 OR Stealth YouTube + Free Demo flag)
  const [subject, setSubject] = useState('General');
  const [chapter, setChapter] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [durationMins, setDurationMins] = useState('30');
  const [videoProvider, setVideoProvider] =
    useState<VideoProvider>('youtube');
  const [vodYoutubeInput, setVodYoutubeInput] = useState('');
  const [isFreeDemo, setIsFreeDemo] = useState(false);
  const [allowPdfPrint, setAllowPdfPrint] = useState(false);
  const [pickedVideo, setPickedVideo] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [pickedPdf, setPickedPdf] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [manualVideoPath, setManualVideoPath] = useState('');
  const [uploadingVod, setUploadingVod] = useState(false);

  // Mock Test creation + MCQ question builder state
  const [testTitle, setTestTitle] = useState('');
  const [testDesc, setTestDesc] = useState('');
  const [testCategory, setTestCategory] = useState<TestCategory>('full');
  const [testSubjects, setTestSubjects] = useState<string[]>([]);
  const [newTestSubjectInput, setNewTestSubjectInput] = useState('');
  const [testFeatured, setTestFeatured] = useState(false);
  const [testIsCertification, setTestIsCertification] = useState(false);
  const [testPassingPct, setTestPassingPct] = useState('60');
  const [testDuration, setTestDuration] = useState('30');
  const [testPosMarks, setTestPosMarks] = useState('4');
  const [testNegMarks, setTestNegMarks] = useState('1');
  const [savingTest, setSavingTest] = useState(false);

  const [qText, setQText] = useState('');
  const [qTextHi, setQTextHi] = useState('');
  const [qSection, setQSection] = useState('General');
  const [qKeyConcept, setQKeyConcept] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctOpt, setCorrectOpt] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [qExplanation, setQExplanation] = useState('');
  const [qExplanationHi, setQExplanationHi] = useState('');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(
    null,
  );
  const [savingQuestion, setSavingQuestion] = useState(false);

  // Batch Announcement quick publisher
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [postingNotice, setPostingNotice] = useState(false);

  const isAllowed = profile?.role === 'teacher' || profile?.role === 'admin';

  const loadSelectedTestQuestions = useCallback(async (testId: string) => {
    if (!testId) {
      setTestQuestions([]);
      return;
    }
    const { data } = await supabase
      .from('mock_questions')
      .select('*')
      .eq('test_id', testId)
      .order('order_index', { ascending: true });
    setTestQuestions((data as MockQuestion[]) ?? []);
  }, []);

  const loadSelectedCourseContent = useCallback(
    async (courseId: string) => {
      if (!courseId) {
        setMySessions([]);
        setCourseLessons([]);
        setCourseTests([]);
        setSelectedTestId('');
        return;
      }

      const [
        { data: sessionsData, error: sessionsErr },
        { data: lessonsData, error: lessonsErr },
        { data: testsData, error: testsErr },
      ] = await Promise.all([
        supabase
          .from('live_sessions')
          .select('*')
          .eq('course_id', courseId)
          .order('scheduled_at', { ascending: false })
          .limit(25),
        supabase
          .from('recorded_lessons')
          .select('*')
          .eq('course_id', courseId)
          .order('order_index', { ascending: true }),
        supabase
          .from('mock_tests')
          .select('*')
          .eq('course_id', courseId)
          .order('created_at', { ascending: false }),
      ]);

      const schemaProblem =
        testsErr?.message?.includes('schema cache') ||
        sessionsErr?.message?.includes('schema cache') ||
        lessonsErr?.message?.includes('schema cache') ||
        (sessionsData?.[0] !== undefined &&
          !Object.prototype.hasOwnProperty.call(
            sessionsData[0],
            'stream_provider',
          ));
      setSchemaMissingMsg(
        schemaProblem
          ? 'Your Supabase project is missing updated columns/tables (stream_provider / mock_tests). Ask Admin to run supabase/setup_all.sql in Supabase SQL Editor.'
          : null,
      );

      const tests = (testsData as MockTest[]) ?? [];
      setMySessions((sessionsData as LiveSession[]) ?? []);
      setCourseLessons((lessonsData as RecordedLesson[]) ?? []);
      setCourseTests(tests);

      const nextTestId =
        selectedTestId && tests.some((t) => t.id === selectedTestId)
          ? selectedTestId
          : (tests[0]?.id ?? '');
      setSelectedTestId(nextTestId);
      await loadSelectedTestQuestions(nextTestId);
    },
    [loadSelectedTestQuestions, selectedTestId],
  );

  const loadTeacherData = useCallback(async () => {
    if (!profile?.id || !isAllowed) {
      setLoadingCourses(false);
      return;
    }

    try {
      let list: Course[] = [];

      if (profile.role === 'admin') {
        const { data } = await supabase
          .from('courses')
          .select('*')
          .order('created_at', { ascending: false });
        list = (data as Course[]) ?? [];
      } else {
        const [{ data: leadCourses }, { data: coRows }] = await Promise.all([
          supabase
            .from('courses')
            .select('*')
            .eq('teacher_id', profile.id)
            .order('created_at', { ascending: false }),
          supabase
            .from('course_teachers')
            .select('course:courses(*)')
            .eq('teacher_id', profile.id),
        ]);

        const byId = new Map<string, Course>();
        for (const c of (leadCourses as Course[]) ?? []) {
          byId.set(c.id, c);
        }
        for (const row of (coRows as unknown as Array<{ course: Course | null }>) ??
          []) {
          if (row.course) {
            byId.set(row.course.id, row.course);
          }
        }
        list = Array.from(byId.values());
      }

      setAssignedCourses(list);

      const preferredId =
        params.courseId && list.some((c) => c.id === params.courseId)
          ? params.courseId
          : selectedCourseId && list.some((c) => c.id === selectedCourseId)
            ? selectedCourseId
            : (list[0]?.id ?? '');

      if (preferredId !== selectedCourseId) {
        setSelectedCourseId(preferredId);
      }

      await loadSelectedCourseContent(preferredId);
    } finally {
      setLoadingCourses(false);
    }
  }, [
    isAllowed,
    loadSelectedCourseContent,
    params.courseId,
    profile?.id,
    profile?.role,
    selectedCourseId,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadTeacherData();
    }, [loadTeacherData]),
  );

  useEffect(() => {
    if (selectedCourseId) {
      loadSelectedCourseContent(selectedCourseId);
    }
  }, [loadSelectedCourseContent, selectedCourseId]);

  useEffect(() => {
    loadSelectedTestQuestions(selectedTestId);
  }, [loadSelectedTestQuestions, selectedTestId]);

  if (!isAllowed) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-lg font-extrabold text-brand-ink">
          Faculty Access Required
        </Text>
        <Text className="mt-1 text-center text-xs text-brand-muted">
          Only teachers assigned to batches can access the Teaching Studio.
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
        >
          <Text className="text-xs font-extrabold text-white">Go Back</Text>
        </Pressable>
      </ScreenSafeArea>
    );
  }

  const selectedCourseObj = assignedCourses.find(
    (c) => c.id === selectedCourseId,
  );
  const selectedCourseMeta = selectedCourseObj
    ? extractCourseMetadata(selectedCourseObj)
    : null;
  const batchDefinedSubjects = selectedCourseMeta?.subjects ?? [];
  const selectedTestObj = courseTests.find((t) => t.id === selectedTestId);
  const selectedTestMeta = selectedTestObj
    ? extractTestMetadata(selectedTestObj)
    : null;

  const activeQuestionSections = (() => {
    const combined = new Set<string>();
    for (const s of selectedTestMeta?.subjects ?? []) {
      if (s.trim()) combined.add(s.trim());
    }
    if (combined.size === 0) {
      for (const sub of batchDefinedSubjects) {
        if (sub.name.trim()) combined.add(sub.name.trim());
      }
    }
    if (combined.size === 0) {
      combined.add('General');
    }
    return Array.from(combined);
  })();

  useEffect(() => {
    if (!selectedCourseObj) return;
    const subs = extractCourseMetadata(selectedCourseObj).subjects;
    const names = subs.map((s) => s.name);
    const firstSub = names[0];
    if (firstSub) {
      setTestSubjects(names);
      setLiveSubject(firstSub);
      setSubject(firstSub);
      setQSection(firstSub);
    } else {
      setTestSubjects([]);
      setLiveSubject('');
    }
  }, [selectedCourseObj?.id]);

  const parsedLiveYtId = extractYouTubeVideoId(liveYoutubeInput);
  const parsedVodYtId = extractYouTubeVideoId(vodYoutubeInput);

  const handleCreateSession = async () => {
    if (!selectedCourseId) {
      Alert.alert('No Assigned Batch', 'Ask an Admin to assign you a batch.');
      return;
    }
    if (!sessionTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a live session title.');
      return;
    }
    if (streamProvider === 'youtube' && !parsedLiveYtId) {
      Alert.alert(
        'Invalid YouTube URL',
        'Paste a valid Unlisted YouTube Live URL or 11-character video ID.',
      );
      return;
    }

    setSavingSession(true);
    try {
      const scheduledAt = new Date(
        Date.now() + Number(scheduleOffsetMins) * 60 * 1000,
      ).toISOString();

      const baseInsert = {
        course_id: selectedCourseId,
        title: sessionTitle.trim(),
        stream_provider: streamProvider,
        youtube_video_id: streamProvider === 'youtube' ? parsedLiveYtId : null,
        scheduled_at: scheduledAt,
        status: 'scheduled',
      };

      let insertRes = await supabase
        .from('live_sessions')
        .insert({
          ...baseInsert,
          subject_name: liveSubject.trim(),
          assigned_teacher_id: profile?.id ?? null,
        })
        .select('*')
        .single<LiveSession>();

      if (
        insertRes.error?.message?.includes('subject_name') ||
        insertRes.error?.message?.includes('assigned_teacher_id') ||
        insertRes.error?.message?.includes('schema cache')
      ) {
        insertRes = await supabase
          .from('live_sessions')
          .insert(baseInsert)
          .select('*')
          .single<LiveSession>();
      }

      if (insertRes.error || !insertRes.data) {
        Alert.alert(
          'Error',
          insertRes.error?.message ?? 'Failed to schedule session.',
        );
        return;
      }

      setMySessions((prev) => [insertRes.data!, ...prev]);
      setSessionTitle('');
      setLiveYoutubeInput('');
      Alert.alert(
        'Live Class Scheduled',
        'Tap "Go Live Now" when ready to start teaching.',
      );
    } finally {
      setSavingSession(false);
    }
  };

  const handleGoLive = async (session: LiveSession) => {
    setBusySessionId(session.id);
    try {
      const roomRes = await api.post<{ roomName?: string }>(
        '/api/livekit/rooms',
        { sessionId: session.id },
      );
      setMySessions((prev) =>
        prev.map((s) =>
          s.id === session.id
            ? {
                ...s,
                status: 'live',
                livekit_room_name: roomRes.roomName ?? s.livekit_room_name,
              }
            : s,
        ),
      );
      router.push(`/classroom/${session.id}`);
    } catch (err) {
      Alert.alert(
        'Live Room Error',
        err instanceof Error
          ? err.message
          : 'Could not start live room. Ensure backend is running.',
      );
    } finally {
      setBusySessionId(null);
    }
  };

  const handleEndSession = async (session: LiveSession) => {
    setBusySessionId(session.id);
    try {
      await api.post('/api/livekit/rooms/end', { sessionId: session.id });
      setMySessions((prev) =>
        prev.map((s) =>
          s.id === session.id ? { ...s, status: 'ended' } : s,
        ),
      );
      Alert.alert('Class Ended', `"${session.title}" marked as completed.`);
    } catch (err) {
      Alert.alert(
        'Error',
        err instanceof Error ? err.message : 'Unable to end session.',
      );
    } finally {
      setBusySessionId(null);
    }
  };

  const handleOpenAttendance = async (session: LiveSession) => {
    setAttendanceModalSession(session);
    setLoadingAttendance(true);
    try {
      const { data } = await supabase
        .from('session_attendance')
        .select(
          'id, session_id, course_id, user_id, role, joined_at, last_seen_at, left_at, duration_seconds, status, user:profiles!session_attendance_user_id_fkey(full_name, email, role)',
        )
        .eq('session_id', session.id)
        .order('joined_at', { ascending: true });

      setAttendanceRows((data as unknown as SessionAttendance[]) ?? []);
    } finally {
      setLoadingAttendance(false);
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
      Alert.alert('No Batch', 'Select an assigned batch first.');
      return;
    }
    if (!lessonTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a lesson title.');
      return;
    }

    if (videoProvider === 'youtube') {
      if (!parsedVodYtId) {
        Alert.alert(
          'Invalid YouTube URL',
          'Paste a valid Unlisted YouTube Video URL or 11-character Video ID.',
        );
        return;
      }
    } else if (!pickedVideo && !manualVideoPath.trim()) {
      Alert.alert(
        'Video Required',
        'Pick an MP4 video from your device or enter a valid Supabase Storage path / URL.',
      );
      return;
    }

    setUploadingVod(true);
    try {
      let videoStoragePath = '';

      if (videoProvider === 'supabase') {
        videoStoragePath = manualVideoPath.trim();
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
        pdfStoragePath = encodePdfUrlWithPrintFlag(targetPath, allowPdfPrint);
      }

      const durationSeconds = Math.max(
        0,
        Math.round(Number(durationMins || 0) * 60),
      );
      const baseLessonInsert = {
        course_id: selectedCourseId,
        title: lessonTitle.trim(),
        subject: subject.trim() || 'General',
        chapter: chapter.trim(),
        video_provider: videoProvider,
        youtube_video_id: videoProvider === 'youtube' ? parsedVodYtId : null,
        video_storage_path: videoStoragePath,
        is_free_demo: isFreeDemo,
        duration: durationSeconds,
        pdf_notes_url: pdfStoragePath,
        order_index: courseLessons.length + 1,
      };
      let lessonInsertRes = await supabase
        .from('recorded_lessons')
        .insert({ ...baseLessonInsert, allow_print: allowPdfPrint })
        .select('*')
        .single<RecordedLesson>();
      if (lessonInsertRes.error?.message?.includes('allow_print')) {
        lessonInsertRes = await supabase
          .from('recorded_lessons')
          .insert(baseLessonInsert)
          .select('*')
          .single<RecordedLesson>();
      }
      const { data: createdLesson, error: insertErr } = lessonInsertRes;

      if (insertErr || !createdLesson) {
        throw insertErr ?? new Error('Unable to save recorded lesson.');
      }

      setCourseLessons((prev) => [...prev, createdLesson]);
      setLessonTitle('');
      setChapter('');
      setVodYoutubeInput('');
      setPickedVideo(null);
      setPickedPdf(null);
      setManualVideoPath('');
      setIsFreeDemo(false);
      setAllowPdfPrint(false);
      Alert.alert(
        'Lecture Published!',
        'Saved to batch and enrolled students notified.',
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

  const handleDeleteLesson = async (lesson: RecordedLesson) => {
    const { error } = await supabase
      .from('recorded_lessons')
      .delete()
      .eq('id', lesson.id);

    if (error) {
      Alert.alert('Delete Error', error.message);
      return;
    }

    setCourseLessons((prev) => prev.filter((l) => l.id !== lesson.id));
  };

  const handleToggleFreeDemo = async (lesson: RecordedLesson) => {
    const nextDemo = !lesson.is_free_demo;
    const { error } = await supabase
      .from('recorded_lessons')
      .update({ is_free_demo: nextDemo })
      .eq('id', lesson.id);

    if (error) {
      Alert.alert('Update Error', error.message);
      return;
    }

    setCourseLessons((prev) =>
      prev.map((l) =>
        l.id === lesson.id ? { ...l, is_free_demo: nextDemo } : l,
      ),
    );
  };

  const handleAddCustomTestSubject = () => {
    const clean = newTestSubjectInput.trim();
    if (!clean) return;
    setTestSubjects((prev) =>
      prev.some((s) => s.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean],
    );
    setNewTestSubjectInput('');
  };

  // Mock Test Builders
  const handleCreateMockTest = async () => {
    if (!selectedCourseId || !profile?.id) return;
    if (!testTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a mock test title.');
      return;
    }

    const cleanSubjects = Array.from(
      new Set(testSubjects.map((s) => s.trim()).filter(Boolean)),
    );
    const encodedDesc = encodeTestDescriptionWithMeta({
      cleanDescription: testDesc.trim(),
      category: testCategory,
      subjects: cleanSubjects,
      isFeatured: testFeatured,
      isCertificationTest: testIsCertification,
      passingPercent: Math.max(
        1,
        Math.min(100, Math.round(Number(testPassingPct) || 60)),
      ),
    });

    setSavingTest(true);
    try {
      const baseTestPayload = {
        course_id: selectedCourseId,
        title: testTitle.trim(),
        description: encodedDesc,
        duration_minutes: Math.max(1, Number(testDuration) || 30),
        positive_marks: Math.max(0.5, Number(testPosMarks) || 4),
        negative_marks: Math.max(0, Number(testNegMarks) || 0),
        is_published: true,
        created_by: profile.id,
      };

      let insertRes = await supabase
        .from('mock_tests')
        .insert({
          ...baseTestPayload,
          category: testCategory,
          subjects_json: cleanSubjects,
          is_featured: testFeatured,
        })
        .select('*')
        .single<MockTest>();

      if (
        insertRes.error?.message?.includes('category') ||
        insertRes.error?.message?.includes('subjects_json') ||
        insertRes.error?.message?.includes('is_featured') ||
        insertRes.error?.message?.includes('schema cache')
      ) {
        insertRes = await supabase
          .from('mock_tests')
          .insert(baseTestPayload)
          .select('*')
          .single<MockTest>();
      }

      if (insertRes.error || !insertRes.data) {
        Alert.alert(
          'Error',
          insertRes.error?.message ?? 'Could not create test.',
        );
        return;
      }

      const data = insertRes.data;
      setCourseTests((prev) => [data, ...prev]);
      setSelectedTestId(data.id);
      if (cleanSubjects[0]) {
        setQSection(cleanSubjects[0]);
      }
      setTestTitle('');
      setTestDesc('');
      Alert.alert(
        'Mock Test Created',
        'Add MCQ questions below. Students have been notified!',
      );
    } finally {
      setSavingTest(false);
    }
  };

  const handleAddQuestion = async () => {
    if (!selectedTestId) {
      Alert.alert('Select Test', 'Create or select a mock test first.');
      return;
    }
    if (
      !qText.trim() ||
      !optA.trim() ||
      !optB.trim() ||
      !optC.trim() ||
      !optD.trim()
    ) {
      Alert.alert(
        'Incomplete Question',
        'Fill in the question text and all 4 options (A, B, C, D).',
      );
      return;
    }

    setSavingQuestion(true);
    try {
      const encodedExplanation = encodeQuestionExplanationWithMeta({
        explanationEn: qExplanation.trim(),
        sectionName: qSection.trim() || 'General',
        questionHi: qTextHi.trim(),
        explanationHi: qExplanationHi.trim(),
        keyConcept: qKeyConcept.trim(),
      });

      const payload = {
        question_text: qText.trim(),
        options_json: [
          { id: 'A', label: optA.trim() },
          { id: 'B', label: optB.trim() },
          { id: 'C', label: optC.trim() },
          { id: 'D', label: optD.trim() },
        ],
        correct_option: correctOpt,
        explanation: encodedExplanation,
      };

      const { data, error } = editingQuestionId
        ? await supabase
            .from('mock_questions')
            .update(payload)
            .eq('id', editingQuestionId)
            .select('*')
            .single<MockQuestion>()
        : await supabase
            .from('mock_questions')
            .insert({
              test_id: selectedTestId,
              ...payload,
              order_index: testQuestions.length + 1,
            })
            .select('*')
            .single<MockQuestion>();

      if (error || !data) {
        Alert.alert(
          'Error',
          error?.message ??
            (editingQuestionId
              ? 'Failed to update question.'
              : 'Failed to add question.'),
        );
        return;
      }

      if (editingQuestionId) {
        setTestQuestions((prev) =>
          prev.map((item) => (item.id === editingQuestionId ? data : item)),
        );
        setEditingQuestionId(null);
      } else {
        setTestQuestions((prev) => [...prev, data]);
      }
      setQText('');
      setQTextHi('');
      setQKeyConcept('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setQExplanation('');
      setQExplanationHi('');
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleStartEditQuestion = (raw: MockQuestion) => {
    const parsed = parseMockQuestion(raw);
    setEditingQuestionId(raw.id);
    setQSection(parsed.sectionName || 'General');
    setQText(parsed.questionEn);
    setQTextHi(parsed.questionHi);
    setQKeyConcept(parsed.keyConcept);
    setOptA(parsed.options.find((o) => o.id === 'A')?.label ?? '');
    setOptB(parsed.options.find((o) => o.id === 'B')?.label ?? '');
    setOptC(parsed.options.find((o) => o.id === 'C')?.label ?? '');
    setOptD(parsed.options.find((o) => o.id === 'D')?.label ?? '');
    if (
      parsed.correctOption === 'A' ||
      parsed.correctOption === 'B' ||
      parsed.correctOption === 'C' ||
      parsed.correctOption === 'D'
    ) {
      setCorrectOpt(parsed.correctOption);
    }
    setQExplanation(parsed.explanationEn);
    setQExplanationHi(parsed.explanationHi);
  };

  const handleDeleteQuestion = async (questionId: string) => {
    const { error } = await supabase
      .from('mock_questions')
      .delete()
      .eq('id', questionId);
    if (error) {
      Alert.alert('Delete Error', error.message);
      return;
    }
    setTestQuestions((prev) => prev.filter((q) => q.id !== questionId));
    if (editingQuestionId === questionId) {
      setEditingQuestionId(null);
    }
  };

  const handlePostNotice = async () => {
    if (!selectedCourseId || !profile?.id) return;
    if (!noticeTitle.trim() || !noticeBody.trim()) {
      Alert.alert('Missing Fields', 'Enter announcement title and details.');
      return;
    }

    setPostingNotice(true);
    try {
      const { error } = await supabase.from('course_announcements').insert({
        course_id: selectedCourseId,
        author_id: profile.id,
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
      });

      if (error) {
        Alert.alert('Error', error.message);
        return;
      }

      setNoticeTitle('');
      setNoticeBody('');
      Alert.alert('Published!', 'All batch students received a notification.');
    } finally {
      setPostingNotice(false);
    }
  };

  return (
    <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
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
            Faculty Studio
          </Text>
          <Text className="text-[11px] font-semibold text-brand-muted">
            Live Streams • Stealth VOD • Mock Tests • Notices
          </Text>
        </View>
      </View>

      {/* Studio Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="max-h-14 border-b border-brand-border bg-white"
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}
      >
        {(
          [
            { id: 'live', label: '1. Live Classes', icon: Radio },
            { id: 'vod', label: '2. Lectures & PDFs', icon: Video },
            { id: 'tests', label: '3. Mock Tests', icon: ClipboardCheck },
            { id: 'notices', label: '4. Notices', icon: Megaphone },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setTab(item.id)}
              className={`flex-row items-center gap-1.5 rounded-xl px-3.5 py-2 ${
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
      </ScrollView>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="mx-auto w-full max-w-5xl">
        {schemaMissingMsg ? (
          <View className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <Text className="text-xs font-extrabold text-amber-900">
              Database Migration Required
            </Text>
            <Text className="mt-1 text-xs leading-4 text-amber-800">
              {schemaMissingMsg}
            </Text>
          </View>
        ) : null}

        {/* Assigned Batch Selector */}
        <View className="mb-4 rounded-2xl border border-brand-border bg-white p-4">
          <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-muted">
            Your Assigned Batch
          </Text>
          {loadingCourses ? (
            <ActivityIndicator color="#D9232D" />
          ) : assignedCourses.length === 0 ? (
            <Text className="text-xs text-brand-muted">
              No batches assigned to you yet. Contact your Admin to assign a
              batch.
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {assignedCourses.map((course) => {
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

        {assignedCourses.length === 0 ? null : tab === 'live' ? (
          <>
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <Text className="text-base font-extrabold text-brand-ink">
                Schedule Live Class
              </Text>

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Stream Provider
              </Text>
              <View className="flex-row gap-2">
                {(
                  [
                    { id: 'livekit', label: 'LiveKit Interactive' },
                    { id: 'youtube', label: 'Stealth YouTube Live' },
                  ] as const
                ).map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => setStreamProvider(p.id)}
                    className={`flex-1 items-center rounded-xl border py-2.5 ${
                      streamProvider === p.id
                        ? 'border-brand-crimson bg-red-50'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-xs font-extrabold ${
                        streamProvider === p.id
                          ? 'text-brand-crimson'
                          : 'text-brand-ink'
                      }`}
                    >
                      {p.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {streamProvider === 'youtube' ? (
                <View className="mt-3">
                  <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                    Unlisted YouTube Live URL / ID
                  </Text>
                  <TextInput
                    className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
                    placeholder="https://youtube.com/live/... or 11-char ID"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    value={liveYoutubeInput}
                    onChangeText={setLiveYoutubeInput}
                  />
                  {liveYoutubeInput.trim() ? (
                    <Text
                      className={`mt-1 text-[11px] font-bold ${
                        parsedLiveYtId
                          ? 'text-brand-success'
                          : 'text-brand-crimson'
                      }`}
                    >
                      {parsedLiveYtId
                        ? `Extracted Stream ID: ${parsedLiveYtId} (Zero branding to students)`
                        : 'Invalid YouTube link or ID'}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Subject (Optional — Pick from Batch Subjects or Type)
              </Text>
              {batchDefinedSubjects.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="mb-2"
                  contentContainerStyle={{ gap: 6 }}
                >
                  {batchDefinedSubjects.map((sub) => (
                    <Pressable
                      key={sub.id}
                      onPress={() => setLiveSubject(sub.name)}
                      className={`rounded-full border px-3 py-1 ${
                        liveSubject.toLowerCase() === sub.name.toLowerCase()
                          ? 'border-brand-crimson bg-brand-crimson'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-extrabold ${
                          liveSubject.toLowerCase() === sub.name.toLowerCase()
                            ? 'text-white'
                            : 'text-slate-700'
                        }`}
                      >
                        {sub.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              <TextInput
                className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-2.5 text-xs font-semibold text-brand-ink"
                placeholder="Subject (e.g. Polity, Physics, Maths)"
                placeholderTextColor="#94A3B8"
                value={liveSubject}
                onChangeText={setLiveSubject}
              />

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Lecture Topic
              </Text>
              <TextInput
                className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Enter live class topic"
                placeholderTextColor="#94A3B8"
                value={sessionTitle}
                onChangeText={setSessionTitle}
              />

              <Text className="mb-2 mt-4 text-xs font-bold uppercase text-brand-muted">
                Schedule Time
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
                    Schedule Live Session
                  </Text>
                )}
              </Pressable>
            </View>

            <Text className="mb-2.5 mt-5 text-sm font-extrabold text-brand-ink">
              Batch Live Sessions ({mySessions.length})
            </Text>
            {mySessions.map((session) => {
              const busy = busySessionId === session.id;
              const fallbackAssignment =
                selectedCourseMeta?.classAssignments[session.id];
              const resolvedSubject =
                session.subject_name || fallbackAssignment?.subject || '';
              const assignedToMe =
                session.assigned_teacher_id === profile?.id ||
                fallbackAssignment?.teacherId === profile?.id;
              return (
                <View
                  key={session.id}
                  className="mb-3 rounded-2xl border border-brand-border bg-white p-4"
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-3">
                      <View className="mb-1 flex-row flex-wrap items-center gap-1.5">
                        {resolvedSubject ? (
                          <View className="rounded-full bg-indigo-50 px-2 py-0.5">
                            <Text className="text-[9px] font-extrabold uppercase text-brand-indigo">
                              {resolvedSubject}
                            </Text>
                          </View>
                        ) : null}
                        {assignedToMe ? (
                          <View className="rounded-full bg-red-50 px-2 py-0.5">
                            <Text className="text-[9px] font-extrabold uppercase text-brand-crimson">
                              Assigned To You
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="text-sm font-extrabold text-brand-ink">
                        {session.title}
                      </Text>
                      <Text className="mt-0.5 text-[11px] font-semibold uppercase text-brand-muted">
                        {session.stream_provider === 'youtube'
                          ? 'Stealth Stream'
                          : 'LiveKit'}{' '}
                        • {session.status} •{' '}
                        {new Date(session.scheduled_at).toLocaleString()}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => handleOpenAttendance(session)}
                      className="flex-row items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1.5"
                    >
                      <CalendarCheck color="#059669" size={13} />
                      <Text className="text-[10px] font-extrabold text-brand-success">
                        Attendance
                      </Text>
                    </Pressable>
                  </View>

                  <Text className="mb-1.5 mt-3 text-[10px] font-bold uppercase text-brand-muted">
                Quick Marking Scheme Presets
              </Text>
              <View className="mb-2 flex-row flex-wrap gap-1.5">
                {(
                  [
                    ['1', '0.25'],
                    ['1', '0.33'],
                    ['2', '0.5'],
                    ['4', '1'],
                  ] as const
                ).map(([pos, neg]) => {
                  const active = testPosMarks === pos && testNegMarks === neg;
                  return (
                    <Pressable
                      key={`${pos}-${neg}`}
                      onPress={() => {
                        setTestPosMarks(pos);
                        setTestNegMarks(neg);
                      }}
                      className={`rounded-lg border px-2.5 py-1 ${
                        active
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-extrabold ${
                          active ? 'text-brand-crimson' : 'text-slate-700'
                        }`}
                      >
                        +{pos} / -{neg}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View className="mt-1 flex-row gap-2">
                    {session.status !== 'ended' ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => handleGoLive(session)}
                        className="flex-1 items-center rounded-xl bg-brand-crimson py-2.5"
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text className="text-xs font-extrabold uppercase text-white">
                            {session.status === 'live'
                              ? 'Enter Live Room'
                              : 'Go Live Now'}
                          </Text>
                        )}
                      </Pressable>
                    ) : null}

                    {session.status === 'live' ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => handleEndSession(session)}
                        className="flex-row items-center justify-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2.5"
                      >
                        <StopCircle color="#FFFFFF" size={14} />
                        <Text className="text-xs font-extrabold text-white">
                          End Class
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </>
        ) : tab === 'vod' ? (
          <>
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <Text className="text-base font-extrabold text-brand-ink">
                Add Recorded Lecture & PDF Notes
              </Text>

              {batchDefinedSubjects.length > 0 ? (
                <View className="mt-3">
                  <Text className="mb-1.5 text-[10px] font-extrabold uppercase text-brand-indigo">
                    Tap Batch Subject to Select
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {batchDefinedSubjects.map((sub) => {
                      const active =
                        subject.trim().toLowerCase() === sub.name.toLowerCase();
                      return (
                        <Pressable
                          key={sub.id}
                          onPress={() => {
                            setSubject(sub.name);
                            if (sub.topics[0] && !chapter.trim()) {
                              setChapter(sub.topics[0]);
                            }
                          }}
                          className={`rounded-full border px-3 py-1 ${
                            active
                              ? 'border-brand-indigo bg-brand-indigo'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          <Text
                            className={`text-[11px] font-extrabold ${
                              active ? 'text-white' : 'text-slate-700'
                            }`}
                          >
                            {sub.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  {(() => {
                    const matchedSub = batchDefinedSubjects.find(
                      (s) =>
                        s.name.toLowerCase() === subject.trim().toLowerCase(),
                    );
                    if (!matchedSub || matchedSub.topics.length === 0) return null;
                    return (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        className="mt-1.5"
                        contentContainerStyle={{ gap: 6 }}
                      >
                        {matchedSub.topics.map((top) => (
                          <Pressable
                            key={top}
                            onPress={() => setChapter(top)}
                            className={`rounded-lg border px-2.5 py-0.5 ${
                              chapter.trim().toLowerCase() === top.toLowerCase()
                                ? 'border-brand-crimson bg-red-50'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-bold ${
                                chapter.trim().toLowerCase() ===
                                top.toLowerCase()
                                  ? 'text-brand-crimson'
                                  : 'text-slate-600'
                              }`}
                            >
                              Topic: {top}
                            </Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    );
                  })()}
                </View>
              ) : null}

              <View className="mt-4 flex-row gap-2.5">
                <View className="flex-1">
                  <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                    Subject
                  </Text>
                  <TextInput
                    className="rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-3 text-xs font-medium text-brand-ink"
                    placeholder="e.g. Mathematics"
                    placeholderTextColor="#94A3B8"
                    value={subject}
                    onChangeText={setSubject}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                    Chapter
                  </Text>
                  <TextInput
                    className="rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-3 text-xs font-medium text-brand-ink"
                    placeholder="e.g. Algebra"
                    placeholderTextColor="#94A3B8"
                    value={chapter}
                    onChangeText={setChapter}
                  />
                </View>
              </View>

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Lesson Title
              </Text>
              <TextInput
                className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Enter lecture title"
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

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase text-brand-muted">
                Video Source
              </Text>
              <View className="flex-row gap-2">
                {(
                  [
                    { id: 'youtube', label: 'Unlisted YouTube (Masked)' },
                    { id: 'supabase', label: 'Direct MP4 Upload' },
                  ] as const
                ).map((v) => (
                  <Pressable
                    key={v.id}
                    onPress={() => setVideoProvider(v.id)}
                    className={`flex-1 items-center rounded-xl border py-2.5 ${
                      videoProvider === v.id
                        ? 'border-brand-crimson bg-red-50'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-xs font-extrabold ${
                        videoProvider === v.id
                          ? 'text-brand-crimson'
                          : 'text-brand-ink'
                      }`}
                    >
                      {v.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {videoProvider === 'youtube' ? (
                <View className="mt-3">
                  <TextInput
                    className="rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
                    placeholder="Paste YouTube URL (youtu.be/... or watch?v=...)"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    value={vodYoutubeInput}
                    onChangeText={setVodYoutubeInput}
                  />
                  {vodYoutubeInput.trim() ? (
                    <Text
                      className={`mt-1 text-[11px] font-bold ${
                        parsedVodYtId
                          ? 'text-brand-success'
                          : 'text-brand-crimson'
                      }`}
                    >
                      {parsedVodYtId
                        ? `Extracted Video ID: ${parsedVodYtId}`
                        : 'Invalid YouTube link or ID'}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <>
                  <Pressable
                    onPress={pickVideoFile}
                    className="mt-3 flex-row items-center justify-between rounded-2xl border border-dashed border-brand-crimson bg-red-50/60 p-4"
                  >
                    <View className="flex-row items-center gap-2.5">
                      <Upload color="#D9232D" size={18} />
                      <Text className="text-xs font-extrabold text-brand-crimson">
                        {pickedVideo
                          ? pickedVideo.name
                          : 'Pick MP4 Video from Device'}
                      </Text>
                    </View>
                  </Pressable>

                  <TextInput
                    className="mt-2.5 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
                    placeholder="Or Supabase Storage Path / HLS URL"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    value={manualVideoPath}
                    onChangeText={setManualVideoPath}
                  />
                </>
              )}

              <Pressable
                onPress={pickPdfFile}
                className="mt-4 flex-row items-center gap-2.5 rounded-2xl border border-brand-border bg-slate-50 p-4"
              >
                <FileText color="#1E293B" size={18} />
                <Text className="text-xs font-bold text-brand-ink">
                  {pickedPdf
                    ? pickedPdf.name
                    : 'Attach PDF Class Notes (Optional)'}
                </Text>
              </Pressable>

              <View className="mt-4 flex-row items-center justify-between rounded-2xl bg-amber-50 px-4 py-3">
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-extrabold text-brand-ink">
                    Mark as Free Demo Lecture / PDF
                  </Text>
                  <Text className="text-[10px] text-brand-muted">
                    Unenrolled students can watch & download for lead generation
                  </Text>
                </View>
                <Switch
                  value={isFreeDemo}
                  onValueChange={setIsFreeDemo}
                  trackColor={{ false: '#CBD5E1', true: '#D9232D' }}
                />
              </View>

              <View className="mt-2.5 flex-row items-center justify-between rounded-2xl bg-slate-100 px-4 py-3">
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-extrabold text-brand-ink">
                    Allow Students to Print This PDF
                  </Text>
                  <Text className="text-[10px] text-brand-muted">
                    Off by default (Print Locked). Enable only for selected printable worksheets.
                  </Text>
                </View>
                <Switch
                  value={allowPdfPrint}
                  onValueChange={setAllowPdfPrint}
                  trackColor={{ false: '#CBD5E1', true: '#059669' }}
                />
              </View>

              <Pressable
                disabled={uploadingVod}
                onPress={handleUploadLesson}
                className="mt-5 items-center justify-center rounded-2xl bg-brand-crimson py-4"
              >
                {uploadingVod ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                    Save Lecture & Notify Students
                  </Text>
                )}
              </Pressable>
            </View>

            {courseLessons.length > 0 ? (
              <View className="mt-5">
                <Text className="mb-2.5 text-sm font-extrabold text-brand-ink">
                  Uploaded Lectures ({courseLessons.length})
                </Text>
                {courseLessons.map((lesson, idx) => (
                  <View
                    key={lesson.id}
                    className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-3.5"
                  >
                    <View className="flex-1 pr-3">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-[10px] font-bold uppercase text-brand-crimson">
                          {lesson.subject || 'General'}
                          {lesson.chapter ? ` • ${lesson.chapter}` : ''}
                        </Text>
                        {lesson.is_free_demo ? (
                          <View className="rounded bg-amber-100 px-1.5 py-0.5">
                            <Text className="text-[9px] font-extrabold text-amber-800">
                              DEMO
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="mt-0.5 text-xs font-extrabold text-brand-ink">
                        {idx + 1}. {lesson.title}
                      </Text>
                      <Text className="mt-0.5 text-[11px] text-brand-muted">
                        {lesson.video_provider === 'youtube'
                          ? 'Stealth Stream'
                          : 'Supabase VOD'}{' '}
                        • {Math.max(1, Math.round(lesson.duration / 60))} mins
                        {lesson.pdf_notes_url ? ' • PDF' : ''}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1.5">
                      <Pressable
                        onPress={() => handleToggleFreeDemo(lesson)}
                        className="rounded-xl bg-amber-50 px-2.5 py-1.5"
                      >
                        <Text className="text-[10px] font-extrabold text-amber-800">
                          {lesson.is_free_demo ? 'Unmark Demo' : 'Free Demo'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleDeleteLesson(lesson)}
                        className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                      >
                        <Trash2 color="#D9232D" size={14} />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : tab === 'tests' ? (
          <>
            {/* Create Mock Test Card */}
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <Text className="text-base font-extrabold text-brand-ink">
                Create Mock Test / Quiz
              </Text>

              <TextInput
                className="mt-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Test Title (e.g. SSC Maths Full Mock #1)"
                placeholderTextColor="#94A3B8"
                value={testTitle}
                onChangeText={setTestTitle}
              />
              <TextInput
                className="mt-2.5 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
                placeholder="Instructions / Description (optional)"
                placeholderTextColor="#94A3B8"
                value={testDesc}
                onChangeText={setTestDesc}
              />

              {/* Dynamic Test Category Picker */}
              <Text className="mb-1.5 mt-3 text-[10px] font-bold uppercase text-brand-muted">
                Test Category
              </Text>
              <View className="flex-row flex-wrap gap-1.5">
                {TEST_CATEGORY_OPTIONS.map((cat) => {
                  const selected = testCategory === cat.id;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => setTestCategory(cat.id)}
                      className={`rounded-xl border px-3 py-1.5 ${
                        selected
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          selected ? 'text-brand-crimson' : 'text-brand-ink'
                        }`}
                      >
                        {cat.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Dynamic Test Subjects Builder (Teacher/Admin Controlled) */}
              <Text className="mb-1.5 mt-3 text-[10px] font-bold uppercase text-brand-muted">
                Subjects Included in This Test ({testSubjects.length})
              </Text>
              {testSubjects.length > 0 ? (
                <View className="mb-2 flex-row flex-wrap gap-1.5">
                  {testSubjects.map((sub) => (
                    <Pressable
                      key={sub}
                      onPress={() =>
                        setTestSubjects((prev) =>
                          prev.filter((item) => item !== sub),
                        )
                      }
                      className="flex-row items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1"
                    >
                      <Text className="text-[11px] font-extrabold text-brand-indigo">
                        {sub}
                      </Text>
                      <X color="#3730A3" size={11} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <View className="flex-row items-center gap-2">
                <TextInput
                  className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-medium text-brand-ink"
                  placeholder="Add custom subject (e.g. Polity, Thermodynamics)"
                  placeholderTextColor="#94A3B8"
                  value={newTestSubjectInput}
                  onChangeText={setNewTestSubjectInput}
                  onSubmitEditing={handleAddCustomTestSubject}
                />
                <Pressable
                  onPress={handleAddCustomTestSubject}
                  className="rounded-xl bg-brand-indigo px-3 py-2"
                >
                  <Text className="text-[11px] font-extrabold text-white">
                    + Add
                  </Text>
                </Pressable>
              </View>

              {/* Featured / Popular Toggle */}
              <View className="mt-3 flex-row items-center justify-between rounded-2xl bg-slate-50 px-3.5 py-2.5">
                <View className="flex-1 pr-2">
                  <Text className="text-xs font-extrabold text-brand-ink">
                    Feature on Student Home (Popular Test)
                  </Text>
                  <Text className="text-[10px] text-brand-muted">
                    Displays in Popular & Featured Mock Tests with Attempt Now CTA
                  </Text>
                </View>
                <Switch
                  value={testFeatured}
                  onValueChange={setTestFeatured}
                  trackColor={{ false: '#CBD5E1', true: '#D9232D' }}
                />
              </View>

              {/* Official Certification Test Toggle (Teacher & Admin Managed) */}
              <View className="mt-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-xs font-extrabold text-amber-900">
                      Certification Test (Unlocks Course Certificate)
                    </Text>
                    <Text className="text-[10px] text-amber-800">
                      Students who pass this exam unlock a downloadable certificate
                    </Text>
                  </View>
                  <Switch
                    value={testIsCertification}
                    onValueChange={setTestIsCertification}
                    trackColor={{ false: '#CBD5E1', true: '#D97706' }}
                  />
                </View>
                {testIsCertification ? (
                  <View className="mt-2 flex-row items-center gap-2">
                    <Text className="text-[11px] font-bold text-amber-900">
                      Passing Score (%):
                    </Text>
                    <TextInput
                      value={testPassingPct}
                      onChangeText={setTestPassingPct}
                      keyboardType="number-pad"
                      className="w-20 rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-extrabold text-brand-ink"
                    />
                  </View>
                ) : null}
              </View>

              <Text className="mb-1.5 mt-3 text-[10px] font-bold uppercase text-brand-muted">
                Quick Marking Scheme Presets
              </Text>
              <View className="mb-2 flex-row flex-wrap gap-1.5">
                {(
                  [
                    ['1', '0.25'],
                    ['1', '0.33'],
                    ['2', '0.5'],
                    ['4', '1'],
                  ] as const
                ).map(([pos, neg]) => {
                  const active = testPosMarks === pos && testNegMarks === neg;
                  return (
                    <Pressable
                      key={`${pos}-${neg}`}
                      onPress={() => {
                        setTestPosMarks(pos);
                        setTestNegMarks(neg);
                      }}
                      className={`rounded-lg border px-2.5 py-1 ${
                        active
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-extrabold ${
                          active ? 'text-brand-crimson' : 'text-slate-700'
                        }`}
                      >
                        +{pos} / -{neg}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View className="mt-1 flex-row gap-2">
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    Mins
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={testDuration}
                    onChangeText={setTestDuration}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    +Marks
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={testPosMarks}
                    onChangeText={setTestPosMarks}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    -Negative
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={testNegMarks}
                    onChangeText={setTestNegMarks}
                  />
                </View>
              </View>

              <Pressable
                disabled={savingTest}
                onPress={handleCreateMockTest}
                className="mt-4 items-center rounded-2xl bg-brand-crimson py-3.5"
              >
                {savingTest ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                    Create Mock Test
                  </Text>
                )}
              </Pressable>
            </View>

            {/* Select Test + Add Questions */}
            {courseTests.length > 0 ? (
              <View className="mt-5 rounded-3xl border border-brand-border bg-white p-5">
                <Text className="mb-2 text-xs font-extrabold uppercase text-brand-muted">
                  Select Test to Add Questions
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {courseTests.map((t) => {
                    const active = t.id === selectedTestId;
                    const tMeta = extractTestMetadata(t);
                    const catMeta = getTestCategoryMeta(tMeta.category);
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => {
                          setSelectedTestId(t.id);
                          if (tMeta.subjects[0]) {
                            setQSection(tMeta.subjects[0]);
                          }
                        }}
                        className={`rounded-xl border px-3 py-2 ${
                          active
                            ? 'border-brand-crimson bg-red-50'
                            : 'border-brand-border bg-slate-50'
                        }`}
                      >
                        <Text
                          className={`text-xs font-extrabold ${
                            active ? 'text-brand-crimson' : 'text-brand-ink'
                          }`}
                        >
                          {tMeta.isFeatured ? '★ ' : ''}
                          {t.title} ({catMeta.shortLabel})
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text className="mb-1.5 mt-4 text-sm font-extrabold text-brand-ink">
                  Add MCQ Question ({testQuestions.length} added)
                </Text>

                <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                  Question Subject / Section (Dynamic from This Test)
                </Text>
                <View className="mb-2 flex-row flex-wrap gap-1.5">
                  {activeQuestionSections.map((sec) => (
                    <Pressable
                      key={sec}
                      onPress={() => setQSection(sec)}
                      className={`rounded-lg border px-2.5 py-1 ${
                        qSection === sec
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-bold ${
                          qSection === sec
                            ? 'text-brand-crimson'
                            : 'text-slate-700'
                        }`}
                      >
                        {sec}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  className="mb-2.5 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2 text-xs font-semibold text-brand-ink"
                  placeholder="Section name (e.g. Quantitative Aptitude)"
                  placeholderTextColor="#94A3B8"
                  value={qSection}
                  onChangeText={setQSection}
                />

                <TextInput
                  className="rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                  placeholder="Question statement (English)..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={qText}
                  onChangeText={setQText}
                />

                <TextInput
                  className="mt-2 rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                  placeholder="Hindi Question Translation (Optional — for Bilingual Testbook view)"
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={qTextHi}
                  onChangeText={setQTextHi}
                />

                <View className="mt-2.5 gap-2">
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                    placeholder="Option A"
                    placeholderTextColor="#94A3B8"
                    value={optA}
                    onChangeText={setOptA}
                  />
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                    placeholder="Option B"
                    placeholderTextColor="#94A3B8"
                    value={optB}
                    onChangeText={setOptB}
                  />
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                    placeholder="Option C"
                    placeholderTextColor="#94A3B8"
                    value={optC}
                    onChangeText={setOptC}
                  />
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                    placeholder="Option D"
                    placeholderTextColor="#94A3B8"
                    value={optD}
                    onChangeText={setOptD}
                  />
                </View>

                <Text className="mb-1.5 mt-3 text-[11px] font-bold uppercase text-brand-muted">
                  Correct Answer
                </Text>
                <View className="flex-row gap-2">
                  {(['A', 'B', 'C', 'D'] as const).map((opt) => (
                    <Pressable
                      key={opt}
                      onPress={() => setCorrectOpt(opt)}
                      className={`flex-1 items-center rounded-xl py-2 ${
                        correctOpt === opt ? 'bg-brand-success' : 'bg-slate-100'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          correctOpt === opt ? 'text-white' : 'text-brand-ink'
                        }`}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <TextInput
                  className="mt-3 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                  placeholder="Key Concept / Formula (Optional)"
                  placeholderTextColor="#94A3B8"
                  value={qKeyConcept}
                  onChangeText={setQKeyConcept}
                />

                <TextInput
                  className="mt-2 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                  placeholder="Detailed Solution Explanation (English)"
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={qExplanation}
                  onChangeText={setQExplanation}
                />

                <TextInput
                  className="mt-2 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                  placeholder="Hindi Solution Explanation (Optional)"
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={qExplanationHi}
                  onChangeText={setQExplanationHi}
                />

                <View className="mt-4 flex-row gap-2">
                  <Pressable
                    disabled={savingQuestion}
                    onPress={handleAddQuestion}
                    className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl bg-brand-indigo py-3.5"
                  >
                    {savingQuestion ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <>
                        <PlusCircle color="#FFFFFF" size={16} />
                        <Text className="text-xs font-extrabold uppercase text-white">
                          {editingQuestionId
                            ? 'Update Question'
                            : 'Add Question to Test'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                  {editingQuestionId ? (
                    <Pressable
                      onPress={() => {
                        setEditingQuestionId(null);
                        setQText('');
                        setQTextHi('');
                        setQKeyConcept('');
                        setOptA('');
                        setOptB('');
                        setOptC('');
                        setOptD('');
                        setQExplanation('');
                        setQExplanationHi('');
                      }}
                      className="items-center justify-center rounded-2xl bg-slate-200 px-4 py-3.5"
                    >
                      <Text className="text-xs font-extrabold text-brand-ink">
                        Cancel
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {/* Existing Questions List (Admin / Teacher Can View, Edit Explanations & Delete) */}
                {testQuestions.length > 0 ? (
                  <View className="mt-5 border-t border-slate-200 pt-4">
                    <Text className="mb-2.5 text-xs font-extrabold uppercase text-brand-muted">
                      Saved Questions in This Test ({testQuestions.length})
                    </Text>
                    {testQuestions.map((rawQ, idx) => {
                      const pq = parseMockQuestion(rawQ);
                      return (
                        <View
                          key={rawQ.id}
                          className="mb-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3"
                        >
                          <View className="flex-row items-start justify-between gap-2">
                            <View className="flex-1">
                              <Text className="text-[10px] font-extrabold uppercase text-brand-indigo">
                                Q{rawQ.order_index || idx + 1} • {pq.sectionName}{' '}
                                • Ans: {pq.correctOption}
                              </Text>
                              <Text
                                numberOfLines={2}
                                className="mt-1 text-xs font-bold text-brand-ink"
                              >
                                {pq.questionEn}
                              </Text>
                              <Text className="mt-0.5 text-[10px] font-semibold text-slate-500">
                                {pq.explanationEn
                                  ? 'Explanation added ✓'
                                  : 'No explanation yet — tap Edit to add'}
                              </Text>
                            </View>
                            <View className="flex-row gap-1.5">
                              <Pressable
                                onPress={() => handleStartEditQuestion(rawQ)}
                                className="rounded-lg bg-indigo-100 px-2.5 py-1.5"
                              >
                                <Text className="text-[10px] font-extrabold text-brand-indigo">
                                  Edit
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => void handleDeleteQuestion(rawQ.id)}
                                className="h-7 w-7 items-center justify-center rounded-lg bg-red-100"
                              >
                                <Trash2 color="#D9232D" size={13} />
                              </Pressable>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : (
          /* TAB 4: BATCH NOTICES & QUICK LINK TO DOUBTS */
          <>
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <Text className="text-base font-extrabold text-brand-ink">
                Publish Batch Announcement
              </Text>
              <Text className="mt-1 text-xs text-brand-muted">
                All enrolled students receive an instant in-app alert.
              </Text>
              <TextInput
                className="mt-4 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Announcement Title"
                placeholderTextColor="#94A3B8"
                value={noticeTitle}
                onChangeText={setNoticeTitle}
              />
              <TextInput
                className="mt-3 h-24 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-xs font-medium text-brand-ink"
                placeholder="Announcement message..."
                placeholderTextColor="#94A3B8"
                multiline
                textAlignVertical="top"
                value={noticeBody}
                onChangeText={setNoticeBody}
              />
              <Pressable
                disabled={postingNotice}
                onPress={handlePostNotice}
                className="mt-4 items-center rounded-2xl bg-brand-crimson py-3.5"
              >
                {postingNotice ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase text-white">
                    Publish Notice
                  </Text>
                )}
              </Pressable>
            </View>

            <Pressable
              onPress={() => router.push(`/course/${selectedCourseId}`)}
              className="mt-4 items-center rounded-2xl border border-brand-border bg-white py-3.5"
            >
              <Text className="text-xs font-extrabold text-brand-indigo">
                Open Batch to Answer Student Doubts →
              </Text>
            </Pressable>
          </>
        )}
        </View>
      </ScrollView>

      {/* Session Attendance Sheet Modal */}
      <Modal
        visible={Boolean(attendanceModalSession)}
        transparent
        animationType="slide"
        onRequestClose={() => setAttendanceModalSession(null)}
      >
        <View className="flex-1 justify-end bg-black/55">
          <View className="max-h-[75%] rounded-t-3xl bg-white p-5">
            <View className="mb-3 flex-row items-center justify-between border-b border-brand-border pb-3">
              <View className="flex-1 pr-3">
                <Text className="text-base font-extrabold text-brand-ink">
                  Class Attendance
                </Text>
                <Text
                  numberOfLines={1}
                  className="text-xs font-medium text-brand-muted"
                >
                  {attendanceModalSession?.title}
                </Text>
              </View>
              <Pressable
                onPress={() => setAttendanceModalSession(null)}
                className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
              >
                <X color="#0F172A" size={16} />
              </Pressable>
            </View>

            {loadingAttendance ? (
              <View className="items-center py-8">
                <ActivityIndicator color="#D9232D" />
              </View>
            ) : attendanceRows.length === 0 ? (
              <View className="items-center py-8">
                <Users color="#94A3B8" size={28} />
                <Text className="mt-2 text-xs font-bold text-brand-muted">
                  No attendance recorded for this session yet.
                </Text>
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {attendanceRows.map((row) => (
                  <View
                    key={row.id}
                    className="mb-2 flex-row items-center justify-between rounded-2xl border border-brand-border bg-slate-50 p-3"
                  >
                    <View className="flex-1 pr-2">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-xs font-extrabold text-brand-ink">
                          {row.user?.full_name || row.user?.email || 'User'}
                        </Text>
                        <View
                          className={`rounded px-1.5 py-0.5 ${
                            row.role === 'teacher'
                              ? 'bg-brand-crimson'
                              : 'bg-brand-indigo'
                          }`}
                        >
                          <Text className="text-[9px] font-extrabold uppercase text-white">
                            {row.role}
                          </Text>
                        </View>
                      </View>
                      <Text className="mt-0.5 text-[10px] text-brand-muted">
                        Joined: {new Date(row.joined_at).toLocaleTimeString()} •{' '}
                        {Math.max(1, Math.round(row.duration_seconds / 60))}m
                      </Text>
                    </View>
                    <View className="rounded-full bg-emerald-100 px-2.5 py-1">
                      <Text className="text-[10px] font-extrabold uppercase text-brand-success">
                        Present
                      </Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </ScreenSafeArea>
  );
}
