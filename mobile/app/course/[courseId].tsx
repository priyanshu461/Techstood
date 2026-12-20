import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ContinueWatchingBar } from '@/components/ContinueWatchingBar';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  ArrowLeft,
  Bell,
  BellRing,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Layers,
  Lock,
  Megaphone,
  MessageCircleQuestion,
  PlayCircle,
  Radio,
  Receipt,
  Send,
  ShieldCheck,
  Tag,
  UserCheck,
  X,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import {
  extractCourseMetadata,
  mergeSubjectsWithCoTeachers,
} from '@/lib/courseSubjects';
import {
  extractValidityFromCourse,
  formatValidityLabel,
  getEnrollmentValidityInfo,
  type EnrollmentValidityInfo,
} from '@/lib/courseValidity';
import {
  TEST_CATEGORY_OPTIONS,
  extractTestMetadata,
  getTestCategoryMeta,
  type TestCategory,
} from '@/lib/testConfig';
import { downloadOrShareInvoice } from '@/lib/invoiceGenerator';
import { readAllTestDrafts, type MockTestDraft } from '@/lib/testDrafts';
import {
  downloadLessonPdf,
  getDownloadedNotes,
  openOrSharePdf,
  type DownloadedNoteItem,
} from '@/lib/notesStorage';
import {
  awardRewardPoints,
  computeRewardPreviewDiscount,
  fetchRewardsSummary,
} from '@/lib/rewardsClient';
import { extractYouTubeVideoId } from '@/lib/youtube';
import { supabase } from '@/lib/supabase';
import {
  dismissWatchProgress,
  getLatestIncompleteWatch,
  type WatchProgressItem,
} from '@/lib/watchProgress';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  Course,
  CourseAnnouncement,
  CourseDoubt,
  CourseTeacher,
  CurriculumPreviewItem,
  LiveSession,
  MockAttempt,
  MockTest,
  RecordedLesson,
} from '@/types';

const WATCHED_KEY = 'techstood_watched_lessons_v1';
const REMINDERS_KEY = 'techstood_session_reminders_v1';

type BatchTab =
  | 'overview'
  | 'live'
  | 'recorded'
  | 'notes'
  | 'tests'
  | 'doubts'
  | 'announcements';

interface CreateOrderResponse {
  mode: 'razorpay' | 'mock' | 'free';
  enrolled?: boolean;
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  courseTitle: string;
  couponCode?: string | null;
  discountAmount?: number;
}

interface AppliedCoupon {
  code: string;
  discountPercent: number;
  discountAmount: number;
  finalAmount: number;
}

export default function CourseDetailScreen() {
  const { courseId, tab: paramTab, showInvoice } = useLocalSearchParams<{
    courseId: string;
    tab?: string;
    showInvoice?: string;
  }>();
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [course, setCourse] = useState<Course | null>(null);
  const [validityInfo, setValidityInfo] =
    useState<EnrollmentValidityInfo | null>(null);
  const [enrollmentDetails, setEnrollmentDetails] = useState<{
    id: string;
    enrolledAt: string;
    expiresAt: string | null;
    paidAmount: number;
    couponCode: string | null;
    paymentId: string | null;
  } | null>(null);
  const [resumeItem, setResumeItem] = useState<WatchProgressItem | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(
    showInvoice === '1',
  );
  const [coTeachers, setCoTeachers] = useState<CourseTeacher[]>([]);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [curriculum, setCurriculum] = useState<CurriculumPreviewItem[]>([]);
  const [lessons, setLessons] = useState<RecordedLesson[]>([]);
  const [mockTests, setMockTests] = useState<MockTest[]>([]);
  const [draftsByTest, setDraftsByTest] = useState<
    Record<string, MockTestDraft>
  >({});
  const [attemptByTest, setAttemptByTest] = useState<
    Record<string, MockAttempt>
  >({});
  const [doubts, setDoubts] = useState<CourseDoubt[]>([]);
  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);

  const [attendedSessionIds, setAttendedSessionIds] = useState<Set<string>>(
    new Set(),
  );
  const [watchedLessonIds, setWatchedLessonIds] = useState<Set<string>>(
    new Set(),
  );
  const [reminderIds, setReminderIds] = useState<Set<string>>(new Set());
  const [downloadedNotes, setDownloadedNotes] = useState<
    Record<string, DownloadedNoteItem>
  >({});

  const initialTab: BatchTab =
    paramTab === 'live' ||
    paramTab === 'recorded' ||
    paramTab === 'notes' ||
    paramTab === 'tests' ||
    paramTab === 'doubts' ||
    paramTab === 'announcements'
      ? paramTab
      : 'overview';
  const [activeTab, setActiveTab] = useState<BatchTab>(initialTab);
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('All');
  const [selectedTestCategory, setSelectedTestCategory] = useState<
    'all' | TestCategory
  >('all');
  const [isEnrolled, setIsEnrolled] = useState(false);

  // Attach Live Recording modal (Faculty / Admin)
  const [attachSession, setAttachSession] = useState<LiveSession | null>(null);
  const [attachYoutubeUrl, setAttachYoutubeUrl] = useState('');
  const [attachVideoAsset, setAttachVideoAsset] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [uploadingReplay, setUploadingReplay] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  // Coupon state (Student checkout)
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(
    null,
  );
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [rewardBalance, setRewardBalance] = useState(0);
  const [useRewards, setUseRewards] = useState(false);

  // Doubt engine state
  const [doubtQuestion, setDoubtQuestion] = useState('');
  const [doubtImage, setDoubtImage] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [postingDoubt, setPostingDoubt] = useState(false);
  const [answeringDoubtId, setAnsweringDoubtId] = useState<string | null>(null);
  const [doubtReplyDraft, setDoubtReplyDraft] = useState('');

  // Announcements creation state (Faculty / Admin)
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [postingAnnouncement, setPostingAnnouncement] = useState(false);

  // Mock checkout modal state (when Razorpay keys are empty)
  const [mockOrder, setMockOrder] = useState<CreateOrderResponse | null>(null);
  const [verifyingMock, setVerifyingMock] = useState(false);

  const isFacultyMember = useMemo(() => {
    if (!profile?.id) return false;
    if (profile.role === 'admin') return true;
    if (profile.role !== 'teacher') return false;
    if (course?.teacher_id === profile.id) return true;
    return coTeachers.some((ct) => ct.teacher_id === profile.id);
  }, [coTeachers, course?.teacher_id, profile?.id, profile?.role]);

  const hasAccess = isEnrolled || isFacultyMember;

  const loadCourseDetails = useCallback(async () => {
    if (!courseId) return;
    try {
      const [
        courseRes,
        coTeachersRes,
        sessionsRes,
        previewRes,
        testsRes,
        enrollRes,
        attendanceRes,
        watchedRaw,
        remindersRaw,
        localNotes,
      ] = await Promise.all([
        supabase
          .from('courses')
          .select(
            '*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
          .eq('id', courseId)
          .single(),
        supabase
          .from('course_teachers')
          .select(
            'id, course_id, teacher_id, subject_name, created_at, teacher:profiles!course_teachers_teacher_id_fkey(id, full_name, email, avatar_url)',
          )
          .eq('course_id', courseId)
          .order('created_at', { ascending: true }),
        supabase
          .from('live_sessions')
          .select('*')
          .eq('course_id', courseId)
          .order('scheduled_at', { ascending: true }),
        supabase.rpc('get_course_curriculum_preview', {
          p_course_id: courseId,
        }),
        supabase
          .from('mock_tests')
          .select('*')
          .eq('course_id', courseId)
          .order('created_at', { ascending: false }),
        profile?.id
          ? supabase
              .from('enrollments')
              .select('*')
              .eq('user_id', profile.id)
              .eq('course_id', courseId)
              .eq('status', 'active')
              .maybeSingle<{
                id: string;
                enrolled_at: string;
                expires_at?: string | null;
              }>()
          : Promise.resolve({ data: null }),
        profile?.id
          ? supabase
              .from('session_attendance')
              .select('session_id')
              .eq('user_id', profile.id)
              .eq('course_id', courseId)
          : Promise.resolve({ data: [] as Array<{ session_id: string }> }),
        AsyncStorage.getItem(WATCHED_KEY),
        AsyncStorage.getItem(REMINDERS_KEY),
        getDownloadedNotes(),
      ]);

      const loadedCourse = courseRes.data as unknown as Course | null;
      const loadedCoTeachers =
        (coTeachersRes.data as unknown as CourseTeacher[]) ?? [];
      setCourse(loadedCourse);
      setCoTeachers(loadedCoTeachers);
      setSessions((sessionsRes.data as LiveSession[]) ?? []);
      setCurriculum((previewRes.data as CurriculumPreviewItem[]) ?? []);
      const testsList = (testsRes.data as MockTest[]) ?? [];
      setMockTests(testsList);
      void readAllTestDrafts(profile?.id).then(setDraftsByTest);
      setAttendedSessionIds(
        new Set((attendanceRes.data ?? []).map((a) => a.session_id)),
      );

      if (watchedRaw) {
        try {
          setWatchedLessonIds(new Set(JSON.parse(watchedRaw) as string[]));
        } catch {
          // ignore
        }
      }

      if (remindersRaw) {
        try {
          setReminderIds(new Set(JSON.parse(remindersRaw) as string[]));
        } catch {
          // ignore
        }
      }

      const notesMap: Record<string, DownloadedNoteItem> = {};
      for (const n of localNotes) {
        notesMap[n.lessonId] = n;
      }
      setDownloadedNotes(notesMap);

      const enrollRow = enrollRes.data as {
        id: string;
        enrolled_at?: string;
        expires_at?: string | null;
        paid_amount?: number | null;
        coupon_code?: string | null;
        razorpay_payment_id?: string | null;
      } | null;
      if (enrollRow && loadedCourse) {
        setEnrollmentDetails({
          id: enrollRow.id,
          enrolledAt: enrollRow.enrolled_at ?? new Date().toISOString(),
          expiresAt: enrollRow.expires_at ?? null,
          paidAmount:
            enrollRow.paid_amount !== null && enrollRow.paid_amount !== undefined
              ? Number(enrollRow.paid_amount)
              : Number(loadedCourse.price ?? 0),
          couponCode: enrollRow.coupon_code ?? null,
          paymentId: enrollRow.razorpay_payment_id ?? null,
        });
      } else {
        setEnrollmentDetails(null);
      }
      void getLatestIncompleteWatch(profile?.id, courseId).then((item) => {
        setResumeItem(item);
      });
      void fetchRewardsSummary().then((summary) => {
        setRewardBalance(summary.balance);
      });
      const computedValidity =
        enrollRow && loadedCourse
          ? getEnrollmentValidityInfo({
              courseValidityDays: loadedCourse.validity_days,
              courseDescription: loadedCourse.description,
              enrolledAt: enrollRow.enrolled_at,
              expiresAt: enrollRow.expires_at,
            })
          : null;
      setValidityInfo(computedValidity);

      const enrolled = Boolean(enrollRow && !computedValidity?.isExpired);
      setIsEnrolled(enrolled);

      const canViewFullBatch =
        enrolled ||
        profile?.role === 'admin' ||
        (profile?.role === 'teacher' &&
          (loadedCourse?.teacher_id === profile.id ||
            loadedCoTeachers.some((ct) => ct.teacher_id === profile.id)));

      if (canViewFullBatch) {
        const [{ data: lessonRows }, { data: doubtRows }, { data: announceRows }] =
          await Promise.all([
            supabase
              .from('recorded_lessons')
              .select('*')
              .eq('course_id', courseId)
              .order('order_index', { ascending: true }),
            supabase
              .from('course_doubts')
              .select(
                '*, student:profiles!course_doubts_user_id_fkey(full_name, email), responder:profiles!course_doubts_answered_by_fkey(full_name)',
              )
              .eq('course_id', courseId)
              .order('created_at', { ascending: false }),
            supabase
              .from('course_announcements')
              .select(
                '*, author:profiles!course_announcements_author_id_fkey(full_name, role)',
              )
              .eq('course_id', courseId)
              .order('created_at', { ascending: false }),
          ]);

        setLessons((lessonRows as RecordedLesson[]) ?? []);
        setDoubts((doubtRows as unknown as CourseDoubt[]) ?? []);
        setAnnouncements(
          (announceRows as unknown as CourseAnnouncement[]) ?? [],
        );

        if (profile?.id && testsList.length > 0) {
          const { data: attemptRows } = await supabase
            .from('mock_attempts')
            .select('*')
            .eq('user_id', profile.id)
            .in(
              'test_id',
              testsList.map((t) => t.id),
            )
            .order('submitted_at', { ascending: false });

          const map: Record<string, MockAttempt> = {};
          for (const row of (attemptRows as MockAttempt[]) ?? []) {
            if (!map[row.test_id]) {
              map[row.test_id] = row;
            }
          }
          setAttemptByTest(map);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [courseId, profile?.id, profile?.role]);

  useFocusEffect(
    useCallback(() => {
      loadCourseDetails();
    }, [loadCourseDetails]),
  );

  const toggleReminder = async (session: LiveSession) => {
    const next = new Set(reminderIds);
    if (next.has(session.id)) {
      next.delete(session.id);
    } else {
      next.add(session.id);
      Alert.alert(
        'Reminder Set',
        `You will receive an in-app notification as soon as "${session.title}" goes LIVE.`,
      );
    }
    setReminderIds(next);
    await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(Array.from(next)));
  };

  const handleDownloadOrOpenPdfById = async (
    lessonId: string,
    lessonTitle: string,
  ) => {
    if (!course) return;
    const existing = downloadedNotes[lessonId];
    if (existing) {
      void awardRewardPoints('pdf_read', lessonId, `Read PDF: ${lessonTitle}`);
      await openOrSharePdf(existing.localUri, lessonTitle);
      return;
    }

    setDownloadingPdfId(lessonId);
    try {
      const playback = await api.get<{ pdfNotesUrl: string | null }>(
        `/api/videos/lessons/${lessonId}/playback`,
      );
      if (!playback.pdfNotesUrl) {
        Alert.alert('Unavailable', 'PDF URL could not be signed.');
        return;
      }

      const saved = await downloadLessonPdf({
        lessonId,
        courseId: course.id,
        courseTitle: course.title,
        lessonTitle,
        pdfUrl: playback.pdfNotesUrl,
      });

      setDownloadedNotes((prev) => ({ ...prev, [saved.lessonId]: saved }));
      void awardRewardPoints('pdf_read', lessonId, `Read PDF: ${lessonTitle}`);
      Alert.alert('PDF Downloaded', 'Saved for offline reading.', [
        { text: 'OK' },
        {
          text: 'Open Now',
          onPress: () => openOrSharePdf(saved.localUri, saved.lessonTitle),
        },
      ]);
    } catch (err) {
      Alert.alert(
        'Download Error',
        err instanceof Error ? err.message : 'Unable to download PDF.',
      );
    } finally {
      setDownloadingPdfId(null);
    }
  };

  // Doubt Engine Handlers
  const pickDoubtPhoto = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['image/*'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      setDoubtImage(res.assets[0]);
    }
  };

  const handlePostDoubt = async () => {
    if (!course || !profile?.id) return;
    if (!doubtQuestion.trim()) {
      Alert.alert('Enter Question', 'Describe your doubt before posting.');
      return;
    }

    setPostingDoubt(true);
    try {
      let publicImageUrl: string | null = null;
      if (doubtImage) {
        const ext = (doubtImage.name?.split('.').pop() || 'jpg').replace(
          /[^a-zA-Z0-9]/g,
          '',
        );
        const path = `${course.id}/${profile.id}_${Date.now()}.${ext}`;
        const fileResp = await fetch(doubtImage.uri);
        const blob = await fileResp.blob();

        const { error: uploadErr } = await supabase.storage
          .from('doubt-images')
          .upload(path, blob, {
            contentType: doubtImage.mimeType || 'image/jpeg',
          });

        if (uploadErr) {
          throw uploadErr;
        }

        const { data: urlData } = supabase.storage
          .from('doubt-images')
          .getPublicUrl(path);
        publicImageUrl = urlData.publicUrl;
      }

      const { error } = await supabase.from('course_doubts').insert({
        course_id: course.id,
        user_id: profile.id,
        question_text: doubtQuestion.trim(),
        image_url: publicImageUrl,
        status: 'open',
      });

      if (error) {
        throw error;
      }

      setDoubtQuestion('');
      setDoubtImage(null);
      await loadCourseDetails();
      Alert.alert('Doubt Posted!', 'Faculty will respond shortly.');
    } catch (err) {
      Alert.alert(
        'Doubt Error',
        err instanceof Error ? err.message : 'Could not post doubt.',
      );
    } finally {
      setPostingDoubt(false);
    }
  };

  const handleAnswerDoubt = async (doubtId: string) => {
    if (!profile?.id || !doubtReplyDraft.trim()) {
      Alert.alert('Reply Required', 'Enter an explanation before resolving.');
      return;
    }

    const { error } = await supabase
      .from('course_doubts')
      .update({
        answer_text: doubtReplyDraft.trim(),
        answered_by: profile.id,
        status: 'resolved',
      })
      .eq('id', doubtId);

    if (error) {
      Alert.alert('Reply Failed', error.message);
      return;
    }

    setAnsweringDoubtId(null);
    setDoubtReplyDraft('');
    await loadCourseDetails();
  };

  // Announcement Handler
  const handlePostAnnouncement = async () => {
    if (!course || !profile?.id) return;
    if (!announceTitle.trim() || !announceBody.trim()) {
      Alert.alert('Missing Details', 'Enter both a title and message.');
      return;
    }

    setPostingAnnouncement(true);
    try {
      const { error } = await supabase.from('course_announcements').insert({
        course_id: course.id,
        author_id: profile.id,
        title: announceTitle.trim(),
        body: announceBody.trim(),
      });

      if (error) {
        Alert.alert('Post Failed', error.message);
        return;
      }

      setAnnounceTitle('');
      setAnnounceBody('');
      await loadCourseDetails();
      Alert.alert(
        'Announcement Posted',
        'All enrolled students have been notified.',
      );
    } finally {
      setPostingAnnouncement(false);
    }
  };

  // Coupon Validation
  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    setValidatingCoupon(true);
    try {
      const res = await api.post<AppliedCoupon & { valid: boolean }>(
        '/api/payments/validate-coupon',
        { courseId: course.id, code: couponInput.trim().toUpperCase() },
      );
      setAppliedCoupon({
        code: res.code,
        discountPercent: res.discountPercent,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
      });
      Alert.alert(
        'Coupon Applied!',
        `${res.code} applied: ${res.discountPercent}% OFF (-₹${res.discountAmount})`,
      );
    } catch (err) {
      Alert.alert(
        'Invalid Coupon',
        err instanceof Error ? err.message : 'Unable to apply promo code.',
      );
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleEnrollPress = async () => {
    if (!course || !profile) return;
    setCheckingOut(true);

    try {
      const order = await api.post<CreateOrderResponse>(
        '/api/payments/create-order',
        {
          courseId: course.id,
          couponCode: appliedCoupon?.code,
          useRewards,
        },
      );

      if (order.mode === 'free' || order.enrolled) {
        Alert.alert('Enrolled Free!', 'Batch unlocked. Happy learning!');
        await loadCourseDetails();
        return;
      }

      if (order.mode === 'mock') {
        setMockOrder(order);
        return;
      }

      let RazorpayCheckout: {
        open: (options: Record<string, unknown>) => Promise<{
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }>;
      } | null = null;

      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        RazorpayCheckout = require('react-native-razorpay').default;
      } catch {
        RazorpayCheckout = null;
      }

      if (!RazorpayCheckout?.open) {
        setMockOrder({ ...order, mode: 'mock' });
        return;
      }

      const paymentData = await RazorpayCheckout.open({
        description: order.courseTitle,
        currency: order.currency,
        key: order.keyId,
        amount: order.amount,
        name: 'TechStood Learning',
        order_id: order.orderId,
        prefill: {
          email: profile.email,
          contact: profile.phone ?? '',
          name: profile.full_name,
        },
        theme: { color: '#D9232D' },
      });

      await api.post('/api/payments/verify', {
        courseId: course.id,
        razorpayOrderId: paymentData.razorpay_order_id,
        razorpayPaymentId: paymentData.razorpay_payment_id,
        razorpaySignature: paymentData.razorpay_signature,
        couponCode: order.couponCode ?? appliedCoupon?.code,
        useRewards,
      });

      Alert.alert('Enrollment Successful!', 'Batch unlocked. Happy learning!');
      await loadCourseDetails();
    } catch (err) {
      Alert.alert(
        'Checkout Notice',
        err instanceof Error ? err.message : 'Payment was cancelled or failed.',
      );
    } finally {
      setCheckingOut(false);
    }
  };

  const handleCompleteMockPayment = async () => {
    if (!mockOrder || !course) return;
    setVerifyingMock(true);
    try {
      await api.post('/api/payments/verify', {
        courseId: course.id,
        razorpayOrderId: mockOrder.orderId,
        razorpayPaymentId: `pay_mock_${Date.now()}`,
        razorpaySignature: 'mock_signature',
        isMock: true,
        couponCode: mockOrder.couponCode ?? appliedCoupon?.code,
        useRewards,
      });

      setMockOrder(null);
      Alert.alert('Payment Verified!', 'Batch unlocked immediately.');
      await loadCourseDetails();
    } catch (err) {
      Alert.alert(
        'Verification Error',
        err instanceof Error ? err.message : 'Could not verify payment.',
      );
    } finally {
      setVerifyingMock(false);
    }
  };

  const handlePickReplayVideo = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['video/mp4', 'video/webm', 'video/*'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      setAttachVideoAsset(res.assets[0]);
    }
  };

  const handleSaveSessionReplay = async () => {
    if (!attachSession || !course) return;
    const ytId = attachYoutubeUrl.trim()
      ? extractYouTubeVideoId(attachYoutubeUrl.trim())
      : null;

    if (!ytId && !attachVideoAsset) {
      Alert.alert(
        'Recording Required',
        'Pick an MP4/WebM video file or paste a valid YouTube replay URL/ID.',
      );
      return;
    }

    setUploadingReplay(true);
    try {
      let recordingPath: string | undefined;
      if (attachVideoAsset) {
        const uploadMeta = await api.post<{
          storagePath: string;
          signedUrl: string;
        }>('/api/videos/upload-url', {
          courseId: course.id,
          fileName: attachVideoAsset.name || 'class_recording.mp4',
        });
        const fileResp = await fetch(attachVideoAsset.uri);
        const blob = await fileResp.blob();
        const putResp = await fetch(uploadMeta.signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': attachVideoAsset.mimeType || 'video/mp4',
          },
          body: blob,
        });
        if (!putResp.ok) {
          throw new Error(`Upload failed (HTTP ${putResp.status})`);
        }
        recordingPath = uploadMeta.storagePath;
      }

      await api.post(`/api/livekit/sessions/${attachSession.id}/recording`, {
        ...(recordingPath ? { recordingPath } : {}),
        ...(ytId ? { youtubeVideoId: ytId } : {}),
      });

      setAttachSession(null);
      setAttachYoutubeUrl('');
      setAttachVideoAsset(null);
      await loadCourseDetails();
      Alert.alert(
        'Recording Published!',
        'Students can now watch this class in Completed Classes and Recorded Lectures.',
      );
    } catch (err) {
      Alert.alert(
        'Attach Failed',
        err instanceof Error ? err.message : 'Unable to save recording.',
      );
    } finally {
      setUploadingReplay(false);
    }
  };

  const liveNowList = useMemo(
    () => sessions.filter((s) => s.status === 'live'),
    [sessions],
  );
  const upcomingList = useMemo(
    () => sessions.filter((s) => s.status === 'scheduled'),
    [sessions],
  );
  const completedList = useMemo(
    () => sessions.filter((s) => s.status === 'ended'),
    [sessions],
  );
  const pdfLessons = useMemo(
    () => lessons.filter((l) => Boolean(l.pdf_notes_url)),
    [lessons],
  );
  const courseMeta = useMemo(
    () => (course ? extractCourseMetadata(course) : null),
    [course],
  );
  const mergedSubjects = useMemo(() => {
    const base = mergeSubjectsWithCoTeachers({
      courseSubjects: courseMeta?.subjects ?? [],
      coTeachers,
    });
    const seen = new Set(base.map((s) => s.name.toLowerCase()));
    const extraNames: string[] = [];
    for (const l of lessons) {
      const sub = (l.subject || '').trim();
      if (sub && sub !== 'General' && sub !== 'Live Replay' && !seen.has(sub.toLowerCase())) {
        seen.add(sub.toLowerCase());
        extraNames.push(sub);
      }
    }
    return [
      ...base,
      ...extraNames.map((name, idx) => ({
        id: `lesson-sub-${idx}`,
        name,
        topics: [],
        teacherId: null,
        teacherName: null,
      })),
    ];
  }, [coTeachers, courseMeta?.subjects, lessons]);

  const subjectFilterNames = useMemo(
    () => ['All', ...mergedSubjects.map((s) => s.name)],
    [mergedSubjects],
  );

  const getSessionSubject = useCallback(
    (s: LiveSession) =>
      (
        s.subject_name ||
        courseMeta?.classAssignments[s.id]?.subject ||
        ''
      ).trim(),
    [courseMeta?.classAssignments],
  );

  const filteredLiveNowList = useMemo(
    () =>
      selectedSubjectFilter === 'All'
        ? liveNowList
        : liveNowList.filter(
            (s) =>
              getSessionSubject(s).toLowerCase() ===
              selectedSubjectFilter.toLowerCase(),
          ),
    [getSessionSubject, liveNowList, selectedSubjectFilter],
  );

  const filteredUpcomingList = useMemo(
    () =>
      selectedSubjectFilter === 'All'
        ? upcomingList
        : upcomingList.filter(
            (s) =>
              getSessionSubject(s).toLowerCase() ===
              selectedSubjectFilter.toLowerCase(),
          ),
    [getSessionSubject, upcomingList, selectedSubjectFilter],
  );

  const filteredCompletedList = useMemo(
    () =>
      selectedSubjectFilter === 'All'
        ? completedList
        : completedList.filter(
            (s) =>
              getSessionSubject(s).toLowerCase() ===
              selectedSubjectFilter.toLowerCase(),
          ),
    [completedList, getSessionSubject, selectedSubjectFilter],
  );

  const filteredLessons = useMemo(
    () =>
      selectedSubjectFilter === 'All'
        ? lessons
        : lessons.filter(
            (l) =>
              (l.subject || 'General').trim().toLowerCase() ===
              selectedSubjectFilter.toLowerCase(),
          ),
    [lessons, selectedSubjectFilter],
  );

  const filteredPdfLessons = useMemo(
    () =>
      selectedSubjectFilter === 'All'
        ? pdfLessons
        : pdfLessons.filter(
            (l) =>
              (l.subject || 'General').trim().toLowerCase() ===
              selectedSubjectFilter.toLowerCase(),
          ),
    [pdfLessons, selectedSubjectFilter],
  );

  const filteredMockTests = useMemo(
    () =>
      selectedTestCategory === 'all'
        ? mockTests
        : mockTests.filter(
            (t) => extractTestMetadata(t).category === selectedTestCategory,
          ),
    [mockTests, selectedTestCategory],
  );
  const facultyLabel = useMemo(() => {
    const names: string[] = [];
    if (course?.teacher?.full_name) {
      names.push(course.teacher.full_name);
    }
    for (const ct of coTeachers) {
      const name = ct.teacher?.full_name;
      if (name && !names.includes(name)) {
        names.push(`${name} (${ct.subject_name})`);
      }
    }
    return names.length > 0 ? names.join(', ') : 'TechStood Faculty';
  }, [coTeachers, course?.teacher?.full_name]);

  if (loading) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper">
        <ActivityIndicator size="large" color="#D9232D" />
      </ScreenSafeArea>
    );
  }

  if (!course) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-lg font-extrabold text-brand-ink">
          Course Not Found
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

  const priceAfterCoupon = appliedCoupon
    ? appliedCoupon.finalAmount
    : Number(course.price);
  const rewardPreview = computeRewardPreviewDiscount(
    priceAfterCoupon,
    rewardBalance,
  );
  const effectivePrice =
    useRewards && rewardPreview.eligible
      ? Math.max(0, priceAfterCoupon - rewardPreview.discountInr)
      : priceAfterCoupon;

  return (
    <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="flex-row items-center gap-3 border-b border-brand-border bg-white px-4 py-3">
        <Pressable
          onPress={() => router.back()}
          className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
        <Text
          numberOfLines={1}
          className="flex-1 text-base font-extrabold text-brand-ink"
        >
          {course.title}
        </Text>
      </View>

      {/* Enrolled / Assigned 6-Tab Careerwill/PW Batch View */}
      {hasAccess ? (
        <View className="flex-1">
          <View className="border-b border-brand-border bg-brand-indigo px-4 py-3.5">
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text
                  numberOfLines={1}
                  className="text-base font-extrabold text-white"
                >
                  {course.title}
                </Text>
                <Text
                  numberOfLines={1}
                  className="mt-0.5 text-[11px] font-medium text-slate-300"
                >
                  Faculty: {facultyLabel}
                </Text>
              </View>
              <View className="items-end gap-1">
                <View className="flex-row items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1">
                  <CalendarCheck color="#34D399" size={13} />
                  <Text className="text-[11px] font-extrabold text-emerald-300">
                    {attendedSessionIds.size}/{sessions.length} Attended
                  </Text>
                </View>
                {validityInfo ? (
                  <Text className="text-[10px] font-bold text-brand-saffron">
                    {validityInfo.badgeText}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          {/* 6 Scrollable Structured Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="max-h-12 border-b border-brand-border bg-white"
            contentContainerStyle={{ paddingHorizontal: 10, gap: 6 }}
          >
            {(
              [
                { id: 'overview', label: 'Overview', icon: Layers },
                { id: 'live', label: `Live (${sessions.length})`, icon: Radio },
                {
                  id: 'recorded',
                  label: `Recorded (${lessons.length})`,
                  icon: PlayCircle,
                },
                {
                  id: 'notes',
                  label: `PDF Notes (${pdfLessons.length})`,
                  icon: FileText,
                },
                {
                  id: 'tests',
                  label: `Tests (${mockTests.length})`,
                  icon: ClipboardCheck,
                },
                {
                  id: 'doubts',
                  label: `Doubts (${doubts.length})`,
                  icon: MessageCircleQuestion,
                },
                {
                  id: 'announcements',
                  label: `Notices (${announcements.length})`,
                  icon: Megaphone,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setActiveTab(t.id)}
                  className={`flex-row items-center gap-1.5 border-b-2 px-3 py-2.5 ${
                    active ? 'border-brand-crimson' : 'border-transparent'
                  }`}
                >
                  <Icon color={active ? '#D9232D' : '#64748B'} size={14} />
                  <Text
                    className={`text-xs font-extrabold ${
                      active ? 'text-brand-crimson' : 'text-brand-muted'
                    }`}
                  >
                    {t.label}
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
            {/* Batch Dynamic Subjects Filter Bar */}
            {(activeTab === 'live' ||
              activeTab === 'recorded' ||
              activeTab === 'notes') &&
            subjectFilterNames.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mb-4"
                contentContainerStyle={{ gap: 8 }}
              >
                {subjectFilterNames.map((subName) => {
                  const selected = selectedSubjectFilter === subName;
                  return (
                    <Pressable
                      key={subName}
                      onPress={() => setSelectedSubjectFilter(subName)}
                      className={`rounded-full border px-3.5 py-1.5 ${
                        selected
                          ? 'border-brand-indigo bg-brand-indigo'
                          : 'border-brand-border bg-white'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          selected ? 'text-white' : 'text-brand-ink'
                        }`}
                      >
                        {subName}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Batch Continue Watching Status Bar */}
            {resumeItem ? (
              <ContinueWatchingBar
                item={resumeItem}
                compact
                onDismiss={(key) => {
                  setResumeItem(null);
                  void dismissWatchProgress(profile?.id, key);
                }}
              />
            ) : null}

            {/* TAB 0: OVERVIEW (Batch Details + Validity + Invoice + Interactive Subject Hub) */}
            {activeTab === 'overview' ? (
              <View className="gap-4">
                {/* Course Description & Key Metrics */}
                <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
                  <View className="flex-row items-center gap-2">
                    <BookOpen color="#D9232D" size={18} />
                    <Text className="text-base font-extrabold text-brand-ink">
                      Batch Overview
                    </Text>
                  </View>
                  <Text className="mt-2 text-xs leading-5 text-slate-600">
                    {courseMeta?.cleanDescription ||
                      'Complete structured preparation batch with live interactive classes, recorded HD lectures, PDF study notes, and CBT mock tests.'}
                  </Text>

                  <View className="mt-4 flex-row flex-wrap gap-2">
                    <View className="min-w-[90px] flex-1 rounded-2xl bg-red-50 p-3">
                      <Text className="text-[10px] font-bold uppercase text-brand-crimson">
                        Live Classes
                      </Text>
                      <Text className="mt-0.5 text-lg font-extrabold text-brand-ink">
                        {sessions.length}
                      </Text>
                    </View>
                    <View className="min-w-[90px] flex-1 rounded-2xl bg-indigo-50 p-3">
                      <Text className="text-[10px] font-bold uppercase text-brand-indigo">
                        Recorded
                      </Text>
                      <Text className="mt-0.5 text-lg font-extrabold text-brand-ink">
                        {lessons.length}
                      </Text>
                    </View>
                    <View className="min-w-[90px] flex-1 rounded-2xl bg-emerald-50 p-3">
                      <Text className="text-[10px] font-bold uppercase text-brand-success">
                        PDF Notes
                      </Text>
                      <Text className="mt-0.5 text-lg font-extrabold text-brand-ink">
                        {pdfLessons.length}
                      </Text>
                    </View>
                    <View className="min-w-[90px] flex-1 rounded-2xl bg-amber-50 p-3">
                      <Text className="text-[10px] font-bold uppercase text-amber-700">
                        Mock Tests
                      </Text>
                      <Text className="mt-0.5 text-lg font-extrabold text-brand-ink">
                        {mockTests.length}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Validity & Payment Invoice Card */}
                {enrollmentDetails ? (
                  <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-2">
                        <Receipt color="#3730A3" size={18} />
                        <Text className="text-base font-extrabold text-brand-ink">
                          Validity & Payment Invoice
                        </Text>
                      </View>
                      <View className="rounded-full bg-emerald-50 px-2.5 py-0.5">
                        <Text className="text-[10px] font-extrabold uppercase text-brand-success">
                          Active Paid
                        </Text>
                      </View>
                    </View>

                    <View className="mt-3 gap-2 rounded-2xl bg-slate-50 p-3.5">
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-medium text-brand-muted">
                          Receipt / Order ID
                        </Text>
                        <Text className="text-xs font-extrabold text-brand-ink">
                          #TS-{enrollmentDetails.id.slice(0, 8).toUpperCase()}
                        </Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-medium text-brand-muted">
                          Purchase Date
                        </Text>
                        <Text className="text-xs font-bold text-brand-ink">
                          {new Date(
                            enrollmentDetails.enrolledAt,
                          ).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-medium text-brand-muted">
                          Course Validity
                        </Text>
                        <Text className="text-xs font-extrabold text-brand-crimson">
                          {validityInfo?.badgeText ?? 'Active'}
                          {validityInfo?.expiresAt
                            ? ` (till ${new Date(
                                validityInfo.expiresAt,
                              ).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })})`
                            : ''}
                        </Text>
                      </View>
                      <View className="flex-row justify-between border-t border-slate-200 pt-2">
                        <Text className="text-xs font-bold text-brand-ink">
                          Amount Paid
                        </Text>
                        <Text className="text-sm font-extrabold text-brand-success">
                          {enrollmentDetails.paidAmount === 0
                            ? 'FREE'
                            : `₹${enrollmentDetails.paidAmount.toLocaleString('en-IN')}`}
                          {enrollmentDetails.couponCode
                            ? ` (${enrollmentDetails.couponCode})`
                            : ''}
                        </Text>
                      </View>
                    </View>

                    <Pressable
                      onPress={() => setInvoiceModalOpen(true)}
                      className="mt-3 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-indigo py-2.5"
                    >
                      <Download color="#FFFFFF" size={14} />
                      <Text className="text-xs font-extrabold text-white">
                        View / Download Invoice
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                {/* Official Dynamic Course Certificate Card */}
                {isEnrolled ? (
                  <Pressable
                    onPress={() => router.push(`/certificate/${course.id}`)}
                    className="flex-row items-center justify-between rounded-3xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm"
                  >
                    <View className="flex-1 pr-3">
                      <Text className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                        Official Verified Credential
                      </Text>
                      <Text className="mt-0.5 text-sm font-extrabold text-brand-ink">
                        Course Certificate
                      </Text>
                      <Text className="mt-0.5 text-[11px] text-amber-900/80">
                        Pass the Certification Test to unlock & download your premium certificate.
                      </Text>
                    </View>
                    <View className="rounded-xl bg-amber-600 px-3.5 py-2">
                      <Text className="text-[11px] font-extrabold text-white">
                        View →
                      </Text>
                    </View>
                  </Pressable>
                ) : null}

                {/* Interactive Admin-Defined Subjects Hub */}
                <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-2">
                      <Layers color="#D9232D" size={18} />
                      <Text className="text-base font-extrabold text-brand-ink">
                        Subjects & Syllabus ({mergedSubjects.length})
                      </Text>
                    </View>
                    <Text className="text-[11px] font-bold text-brand-muted">
                      Tap to open
                    </Text>
                  </View>

                  {mergedSubjects.length === 0 ? (
                    <Text className="mt-2 text-xs text-brand-muted">
                      Admin/Faculty have not added subject folders yet. Use the Live, Recorded, Notes, and Tests tabs above to access all content.
                    </Text>
                  ) : (
                    <View className="mt-3 gap-2.5">
                      {mergedSubjects.map((sub) => {
                        const subKey = sub.name.toLowerCase();
                        const subLiveCount = sessions.filter(
                          (s) => getSessionSubject(s).toLowerCase() === subKey,
                        ).length;
                        const subVodCount = lessons.filter(
                          (l) =>
                            (l.subject || 'General').trim().toLowerCase() ===
                            subKey,
                        ).length;
                        const subPdfCount = pdfLessons.filter(
                          (l) =>
                            (l.subject || 'General').trim().toLowerCase() ===
                            subKey,
                        ).length;
                        const subTestCount = mockTests.filter((t) =>
                          extractTestMetadata(t).subjects.some(
                            (ts) => ts.toLowerCase() === subKey,
                          ),
                        ).length;
                        return (
                          <View
                            key={sub.id}
                            className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
                          >
                            <View className="flex-row items-center justify-between">
                              <View className="flex-1 pr-2">
                                <Text className="text-sm font-extrabold text-brand-ink">
                                  {sub.name}
                                </Text>
                                {sub.teacherName ? (
                                  <Text className="mt-0.5 text-[11px] font-bold text-brand-indigo">
                                    Faculty: {sub.teacherName}
                                  </Text>
                                ) : null}
                                {sub.topics.length > 0 ? (
                                  <Text
                                    numberOfLines={2}
                                    className="mt-0.5 text-[10px] text-slate-500"
                                  >
                                    Topics: {sub.topics.join(' • ')}
                                  </Text>
                                ) : null}
                              </View>
                            </View>
                            <View className="mt-2.5 flex-row flex-wrap gap-1.5">
                              <Pressable
                                onPress={() => {
                                  setSelectedSubjectFilter(sub.name);
                                  setActiveTab('recorded');
                                }}
                                className="rounded-lg bg-brand-crimson px-3 py-1.5"
                              >
                                <Text className="text-[10px] font-extrabold text-white">
                                  Classes ({subVodCount + subLiveCount})
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => {
                                  setSelectedSubjectFilter(sub.name);
                                  setActiveTab('notes');
                                }}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                              >
                                <Text className="text-[10px] font-extrabold text-brand-ink">
                                  PDFs ({subPdfCount})
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => {
                                  setActiveTab('tests');
                                }}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                              >
                                <Text className="text-[10px] font-extrabold text-brand-ink">
                                  Tests ({subTestCount})
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* Printable / Shareable Invoice Modal */}
                <Modal
                  visible={invoiceModalOpen}
                  transparent
                  animationType="fade"
                  onRequestClose={() => setInvoiceModalOpen(false)}
                >
                  <View className="flex-1 items-center justify-center bg-black/55 p-5">
                    <View className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
                      <View className="flex-row items-center justify-between border-b border-slate-200 pb-3">
                        <View>
                          <Text className="text-[10px] font-extrabold uppercase tracking-wider text-brand-crimson">
                            Official Tax Receipt
                          </Text>
                          <Text className="text-lg font-extrabold text-brand-ink">
                            TechStood Learning
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => setInvoiceModalOpen(false)}
                          className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                        >
                          <X color="#0F172A" size={16} />
                        </Pressable>
                      </View>

                      {enrollmentDetails ? (
                        <View className="mt-4 gap-2.5">
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-slate-500">Invoice #</Text>
                            <Text className="text-xs font-extrabold text-brand-ink">
                              TS-{enrollmentDetails.id.slice(0, 8).toUpperCase()}
                            </Text>
                          </View>
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-slate-500">Student</Text>
                            <Text className="text-xs font-bold text-brand-ink">
                              {profile?.full_name || profile?.email || 'Learner'}
                            </Text>
                          </View>
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-slate-500">Batch</Text>
                            <Text className="flex-1 pl-3 text-right text-xs font-bold text-brand-ink">
                              {course.title}
                            </Text>
                          </View>
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-slate-500">Purchased On</Text>
                            <Text className="text-xs font-bold text-brand-ink">
                              {new Date(enrollmentDetails.enrolledAt).toLocaleString('en-IN')}
                            </Text>
                          </View>
                          {enrollmentDetails.paymentId ? (
                            <View className="flex-row justify-between">
                              <Text className="text-xs text-slate-500">Payment Ref</Text>
                              <Text className="text-[11px] font-bold text-slate-700">
                                {enrollmentDetails.paymentId}
                              </Text>
                            </View>
                          ) : null}
                          <View className="flex-row justify-between border-t border-slate-200 pt-2.5">
                            <Text className="text-sm font-extrabold text-brand-ink">
                              Total Paid
                            </Text>
                            <Text className="text-base font-extrabold text-brand-success">
                              {enrollmentDetails.paidAmount === 0
                                ? 'FREE'
                                : `₹${enrollmentDetails.paidAmount.toLocaleString('en-IN')}`}
                            </Text>
                          </View>
                        </View>
                      ) : null}

                      <View className="mt-5 flex-row gap-2">
                        <Pressable
                          onPress={() => {
                            if (!enrollmentDetails) return;
                            const invNo = `TS-${enrollmentDetails.id.slice(0, 8).toUpperCase()}`;
                            const purchaseDate = new Date(
                              enrollmentDetails.enrolledAt,
                            ).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            });
                            void downloadOrShareInvoice({
                              invoiceNumber: invNo,
                              studentName: profile?.full_name || 'Student',
                              studentEmail: profile?.email,
                              courseTitle: course.title,
                              amountPaid: enrollmentDetails.paidAmount,
                              validityLabel: formatValidityLabel(
                                extractValidityFromCourse(course).validityDays,
                              ),
                              purchasedDate: purchaseDate,
                              expiresDate: validityInfo?.expiresAt
                                ? new Date(
                                    validityInfo.expiresAt,
                                  ).toLocaleDateString('en-IN', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                : null,
                              paymentStatus:
                                enrollmentDetails.paidAmount === 0
                                  ? 'FREE'
                                  : 'PAID',
                            }).catch((err) =>
                              Alert.alert(
                                'Export Failed',
                                err instanceof Error
                                  ? err.message
                                  : 'Could not download invoice.',
                              ),
                            );
                          }}
                          className="flex-1 items-center rounded-xl bg-brand-crimson py-3"
                        >
                          <Text className="text-xs font-extrabold text-white">
                            Download / Print Receipt
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setInvoiceModalOpen(false)}
                          className="items-center justify-center rounded-xl bg-slate-100 px-4 py-3"
                        >
                          <Text className="text-xs font-extrabold text-brand-ink">
                            Close
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </Modal>
              </View>
            ) : null}

            {/* TAB 1: LIVE CLASSES */}
            {activeTab === 'live' ? (
              sessions.length === 0 ? (
                <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                  <Radio color="#94A3B8" size={28} />
                  <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                    No Live Classes Scheduled
                  </Text>
                  <Text className="mt-1 text-center text-xs text-brand-muted">
                    Upcoming and live classes from your teachers will appear here.
                  </Text>
                </View>
              ) : (
                <>
                  {filteredLiveNowList.length > 0 ? (
                    <View className="mb-4">
                      <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-brand-crimson">
                        ● Live Now
                      </Text>
                      {filteredLiveNowList.map((s) => {
                        const subjLabel = getSessionSubject(s);
                        return (
                        <View
                          key={s.id}
                          className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-red-200 bg-white p-4 shadow-sm"
                        >
                          <View className="flex-1 pr-3">
                            <View className="flex-row flex-wrap items-center gap-1.5">
                              <View className="self-start rounded-full bg-brand-crimson px-2 py-0.5">
                                <Text className="text-[9px] font-extrabold uppercase text-white">
                                  LIVE NOW
                                </Text>
                              </View>
                              {subjLabel ? (
                                <View className="rounded-full bg-indigo-50 px-2 py-0.5">
                                  <Text className="text-[9px] font-extrabold uppercase text-brand-indigo">
                                    {subjLabel}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            <Text className="mt-1.5 text-sm font-extrabold text-brand-ink">
                              {s.title}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => router.push(`/classroom/${s.id}`)}
                            className="rounded-xl bg-brand-crimson px-4 py-2.5"
                          >
                            <Text className="text-xs font-extrabold text-white">
                              Join Class
                            </Text>
                          </Pressable>
                        </View>
                      )})}
                    </View>
                  ) : null}

                  {filteredUpcomingList.length > 0 ? (
                    <View className="mb-4">
                      <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-amber-800">
                        Upcoming Classes
                      </Text>
                      {filteredUpcomingList.map((s) => {
                        const reminded = reminderIds.has(s.id);
                        const subjLabel = getSessionSubject(s);
                        return (
                          <View
                            key={s.id}
                            className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
                          >
                            <View className="flex-1 pr-3">
                              {subjLabel ? (
                                <View className="mb-1 self-start rounded-full bg-indigo-50 px-2 py-0.5">
                                  <Text className="text-[9px] font-extrabold uppercase text-brand-indigo">
                                    {subjLabel}
                                  </Text>
                                </View>
                              ) : null}
                              <Text className="text-sm font-extrabold text-brand-ink">
                                {s.title}
                              </Text>
                              <Text className="mt-1 text-[11px] text-brand-muted">
                                {new Date(s.scheduled_at).toLocaleString()}
                              </Text>
                            </View>
                            {isFacultyMember ? (
                              <Pressable
                                onPress={() =>
                                  router.push({
                                    pathname: '/studio',
                                    params: { tab: 'live', courseId: course.id },
                                  })
                                }
                                className="rounded-xl bg-brand-indigo px-3 py-2"
                              >
                                <Text className="text-xs font-extrabold text-white">
                                  Studio
                                </Text>
                              </Pressable>
                            ) : (
                              <Pressable
                                onPress={() => toggleReminder(s)}
                                className={`flex-row items-center gap-1 rounded-xl px-3 py-2 ${
                                  reminded
                                    ? 'bg-emerald-50'
                                    : 'border border-brand-border bg-slate-50'
                                }`}
                              >
                                {reminded ? (
                                  <BellRing color="#059669" size={13} />
                                ) : (
                                  <Bell color="#0F172A" size={13} />
                                )}
                                <Text
                                  className={`text-xs font-extrabold ${
                                    reminded
                                      ? 'text-brand-success'
                                      : 'text-brand-ink'
                                  }`}
                                >
                                  {reminded ? 'Notified' : 'Notify Me'}
                                </Text>
                              </Pressable>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  {filteredCompletedList.length > 0 ? (
                    <View>
                      <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-brand-muted">
                        Completed Classes
                      </Text>
                      {filteredCompletedList.map((s) => {
                        const subjLabel = getSessionSubject(s);
                        const attended = attendedSessionIds.has(s.id);
                        const hasReplay = Boolean(
                          s.recording_url ||
                            (s.stream_provider === 'youtube' &&
                              s.youtube_video_id),
                        );
                        return (
                          <View
                            key={s.id}
                            className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
                          >
                            <View className="flex-1 pr-3">
                              <View className="flex-row items-center gap-1.5">
                                <Text className="text-sm font-bold text-brand-ink">
                                  {s.title}
                                </Text>
                                {attended ? (
                                  <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                                    <Text className="text-[9px] font-extrabold uppercase text-brand-success">
                                      Attended
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              <Text className="mt-0.5 text-[11px] text-brand-muted">
                                {subjLabel ? `${subjLabel} • ` : ''}
                                {new Date(s.scheduled_at).toLocaleDateString()} •{' '}
                                {hasReplay
                                  ? 'Recording Ready'
                                  : 'Completed Class'}
                              </Text>
                            </View>

                            {hasReplay ? (
                              <Pressable
                                onPress={() =>
                                  router.push({
                                    pathname: '/course/player',
                                    params: {
                                      sessionId: s.id,
                                      courseId: course.id,
                                    },
                                  })
                                }
                                className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-3.5 py-2"
                              >
                                <PlayCircle color="#FFFFFF" size={14} />
                                <Text className="text-xs font-extrabold text-white">
                                  Watch Replay
                                </Text>
                              </Pressable>
                            ) : isFacultyMember ? (
                              <Pressable
                                onPress={() => {
                                  setAttachSession(s);
                                  setAttachYoutubeUrl('');
                                  setAttachVideoAsset(null);
                                }}
                                className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2"
                              >
                                <Text className="text-[11px] font-extrabold text-brand-indigo">
                                  + Attach Replay
                                </Text>
                              </Pressable>
                            ) : (
                              <View className="rounded-full bg-slate-100 px-2.5 py-1">
                                <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                                  Ended
                                </Text>
                              </View>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </>
              )
            ) : null}

            {/* TAB 2: RECORDED CLASSES */}
            {activeTab === 'recorded' ? (
              filteredLessons.length === 0 ? (
                <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                  <PlayCircle color="#94A3B8" size={28} />
                  <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                    {lessons.length === 0
                      ? 'No Recorded Lectures Yet'
                      : `No Lectures Under "${selectedSubjectFilter}"`}
                  </Text>
                  <Text className="mt-1 text-center text-xs text-brand-muted">
                    Recorded classes uploaded by faculty will appear here.
                  </Text>
                </View>
              ) : (
                filteredLessons.map((lesson, idx) => {
                  const watched = watchedLessonIds.has(lesson.id);
                  return (
                    <Pressable
                      key={lesson.id}
                      onPress={() =>
                        router.push({
                          pathname: '/course/player',
                          params: { lessonId: lesson.id, courseId: course.id },
                        })
                      }
                      className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <View className="flex-1 pr-3">
                        <View className="flex-row flex-wrap items-center gap-1.5">
                          <Text className="text-[10px] font-extrabold uppercase text-brand-crimson">
                            Lecture {idx + 1}
                            {lesson.subject ? ` • ${lesson.subject}` : ''}
                            {lesson.chapter ? ` • ${lesson.chapter}` : ''}
                          </Text>
                          {lesson.is_free_demo ? (
                            <View className="rounded-full bg-amber-100 px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold text-amber-800">
                                FREE DEMO
                              </Text>
                            </View>
                          ) : null}
                          {watched ? (
                            <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold text-brand-success">
                                WATCHED ✓
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text className="mt-1 text-sm font-extrabold text-brand-ink">
                          {lesson.title}
                        </Text>
                        <View className="mt-1 flex-row items-center gap-1">
                          <Clock color="#64748B" size={12} />
                          <Text className="text-[11px] text-brand-muted">
                            {Math.max(1, Math.round(lesson.duration / 60))} mins
                            {lesson.pdf_notes_url ? ' • PDF Included' : ''}
                          </Text>
                        </View>
                      </View>
                      <PlayCircle color="#D9232D" size={28} />
                    </Pressable>
                  );
                })
              )
            ) : null}

            {/* TAB 3: PDF NOTES */}
            {activeTab === 'notes' ? (
              filteredPdfLessons.length === 0 ? (
                <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                  <FileText color="#94A3B8" size={28} />
                  <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                    {pdfLessons.length === 0
                      ? 'No PDF Notes Uploaded Yet'
                      : `No PDF Notes Under "${selectedSubjectFilter}"`}
                  </Text>
                  <Text className="mt-1 text-center text-xs text-brand-muted">
                    Class notes and study PDFs will appear here once uploaded.
                  </Text>
                </View>
              ) : (
                filteredPdfLessons.map((lesson) => {
                  const local = downloadedNotes[lesson.id];
                  const downloading = downloadingPdfId === lesson.id;
                  return (
                    <View
                      key={lesson.id}
                      className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <View className="flex-1 pr-3">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-[10px] font-bold uppercase text-brand-muted">
                            {lesson.subject || 'General'}
                            {lesson.chapter ? ` • ${lesson.chapter}` : ''}
                          </Text>
                          {lesson.is_free_demo ? (
                            <View className="rounded bg-amber-100 px-1.5 py-0.5">
                              <Text className="text-[9px] font-extrabold text-amber-800">
                                FREE DEMO
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text className="mt-0.5 text-sm font-extrabold text-brand-ink">
                          {lesson.title}
                        </Text>
                        <Text className="mt-0.5 text-[11px] text-brand-muted">
                          {local ? 'Saved Offline ✓' : 'PDF Study Material'}
                        </Text>
                      </View>
                      <Pressable
                        disabled={downloading}
                        onPress={() =>
                          handleDownloadOrOpenPdfById(lesson.id, lesson.title)
                        }
                        className={`flex-row items-center gap-1.5 rounded-xl px-3.5 py-2.5 ${
                          local ? 'bg-brand-success' : 'bg-brand-indigo'
                        }`}
                      >
                        {downloading ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : local ? (
                          <>
                            <ExternalLink color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              Open PDF
                            </Text>
                          </>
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
                  );
                })
              )
            ) : null}

            {/* TAB 4: MOCK TESTS */}
            {activeTab === 'tests' ? (
              <>
                {isFacultyMember ? (
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/studio',
                        params: { tab: 'tests', courseId: course.id },
                      })
                    }
                    className="mb-3 items-center rounded-2xl bg-brand-crimson py-3"
                  >
                    <Text className="text-xs font-extrabold uppercase text-white">
                      + Create / Manage Mock Tests in Studio
                    </Text>
                  </Pressable>
                ) : null}

                {/* Category Filter Pills for Mock Tests */}
                {mockTests.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    className="mb-3"
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {(
                      [
                        { id: 'all', label: `All (${mockTests.length})` },
                        ...TEST_CATEGORY_OPTIONS.map((c) => ({
                          id: c.id,
                          label: c.label,
                        })),
                      ] as const
                    ).map((chip) => {
                      const active = selectedTestCategory === chip.id;
                      return (
                        <Pressable
                          key={chip.id}
                          onPress={() => setSelectedTestCategory(chip.id)}
                          className={`rounded-full border px-3.5 py-1.5 ${
                            active
                              ? 'border-brand-crimson bg-brand-crimson'
                              : 'border-brand-border bg-white'
                          }`}
                        >
                          <Text
                            className={`text-xs font-extrabold ${
                              active ? 'text-white' : 'text-brand-ink'
                            }`}
                          >
                            {chip.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {filteredMockTests.length === 0 ? (
                  <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                    <ClipboardCheck color="#94A3B8" size={28} />
                    <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                      {mockTests.length === 0
                        ? 'No Mock Tests Added Yet'
                        : 'No Tests in This Category'}
                    </Text>
                    <Text className="mt-1 text-center text-xs text-brand-muted">
                      Online timed quizzes and test series will appear here.
                    </Text>
                  </View>
                ) : (
                  filteredMockTests.map((t) => {
                    const attempt = attemptByTest[t.id];
                    const draft = draftsByTest[t.id];
                    const hasActiveDraft = Boolean(
                      draft && draft.remainingSeconds > 0,
                    );
                    const tMeta = extractTestMetadata(t);
                    const catMeta = getTestCategoryMeta(tMeta.category);
                    return (
                      <View
                        key={t.id}
                        className="mb-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                      >
                        <View className="mb-2 flex-row flex-wrap items-center gap-1.5">
                          <View
                            style={{ backgroundColor: catMeta.badgeBg }}
                            className="rounded-full px-2.5 py-0.5"
                          >
                            <Text
                              style={{ color: catMeta.badgeText }}
                              className="text-[10px] font-extrabold uppercase"
                            >
                              {catMeta.label}
                            </Text>
                          </View>
                          {tMeta.isFeatured ? (
                            <View className="rounded-full bg-brand-saffron px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold uppercase text-brand-ink">
                                ★ POPULAR
                              </Text>
                            </View>
                          ) : null}
                          {tMeta.isCertificationTest ? (
                            <View className="rounded-full bg-amber-100 px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold uppercase text-amber-800">
                                CERTIFICATION • {tMeta.passingPercent}%+
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View className="flex-row items-start justify-between">
                          <View className="flex-1 pr-3">
                            <Text className="text-sm font-extrabold text-brand-ink">
                              {t.title}
                            </Text>
                            <Text className="mt-1 text-[11px] font-semibold text-brand-muted">
                              {t.duration_minutes} mins • +{t.positive_marks} / -
                              {t.negative_marks}
                            </Text>
                            {tMeta.subjects.length > 0 ? (
                              <Text className="mt-1 text-[11px] font-bold text-brand-indigo">
                                Subjects: {tMeta.subjects.join(' • ')}
                              </Text>
                            ) : null}
                          </View>
                          {attempt ? (
                            <View className="rounded-full bg-emerald-50 px-2.5 py-1">
                              <Text className="text-[10px] font-extrabold text-brand-success">
                                Score: {attempt.score} ({attempt.accuracy}%)
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {tMeta.cleanDescription ? (
                          <Text className="mt-2 text-xs text-brand-muted">
                            {tMeta.cleanDescription}
                          </Text>
                        ) : null}

                        {hasActiveDraft ? (
                          <View className="mt-3 flex-row gap-2">
                            <Pressable
                              onPress={() =>
                                router.push(
                                  `/course/test/${t.id}?mode=resume`,
                                )
                              }
                              className="flex-1 items-center rounded-xl bg-amber-500 py-2.5"
                            >
                              <Text className="text-xs font-extrabold uppercase text-white">
                                Resume Test (Q {(draft?.currentIdx ?? 0) + 1} •{' '}
                                {Math.max(
                                  0,
                                  Math.floor((draft?.remainingSeconds ?? 0) / 60),
                                )}
                                :{String(
                                  Math.max(
                                    0,
                                    Math.floor(draft?.remainingSeconds ?? 0) % 60,
                                  ),
                                ).padStart(2, '0')}
                                )
                              </Text>
                            </Pressable>
                            {attempt ? (
                              <Pressable
                                onPress={() =>
                                  router.push(
                                    `/course/test/${t.id}?mode=analysis`,
                                  )
                                }
                                className="flex-1 items-center rounded-xl border border-brand-indigo bg-indigo-50 py-2.5"
                              >
                                <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                                  Analysis
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        ) : attempt ? (
                          <View className="mt-3 flex-row gap-2">
                            <Pressable
                              onPress={() =>
                                router.push(
                                  `/course/test/${t.id}?mode=reattempt`,
                                )
                              }
                              className="flex-1 items-center rounded-xl bg-brand-crimson py-2.5"
                            >
                              <Text className="text-xs font-extrabold uppercase text-white">
                                Reattempt
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() =>
                                router.push(
                                  `/course/test/${t.id}?mode=analysis`,
                                )
                              }
                              className="flex-1 items-center rounded-xl border border-brand-indigo bg-indigo-50 py-2.5"
                            >
                              <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                                Analysis
                              </Text>
                            </Pressable>
                          </View>
                        ) : (
                          <Pressable
                            onPress={() => router.push(`/course/test/${t.id}`)}
                            className="mt-3 items-center rounded-xl bg-brand-indigo py-2.5"
                          >
                            <Text className="text-xs font-extrabold uppercase text-white">
                              Attempt Now →
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })
                )}
              </>
            ) : null}

            {/* TAB 5: DOUBT ENGINE (TEXT + PHOTO Q&A) */}
            {activeTab === 'doubts' ? (
              <>
                <View className="mb-4 rounded-2xl border border-brand-border bg-white p-4">
                  <Text className="text-sm font-extrabold text-brand-ink">
                    Ask a Doubt (Text + Photo)
                  </Text>
                  <TextInput
                    className="mt-2.5 h-20 rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                    placeholder="Type your question clearly for faculty..."
                    placeholderTextColor="#94A3B8"
                    multiline
                    textAlignVertical="top"
                    value={doubtQuestion}
                    onChangeText={setDoubtQuestion}
                  />
                  <View className="mt-2.5 flex-row items-center gap-2">
                    <Pressable
                      onPress={pickDoubtPhoto}
                      className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-brand-border bg-slate-50 py-2.5"
                    >
                      <ImagePlus color="#0F172A" size={14} />
                      <Text
                        numberOfLines={1}
                        className="text-xs font-bold text-brand-ink"
                      >
                        {doubtImage ? doubtImage.name : 'Attach Photo'}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={postingDoubt}
                      onPress={handlePostDoubt}
                      className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-4 py-2.5"
                    >
                      {postingDoubt ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Send color="#FFFFFF" size={14} />
                          <Text className="text-xs font-extrabold text-white">
                            Post Doubt
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </View>

                {doubts.length === 0 ? (
                  <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                    <MessageCircleQuestion color="#94A3B8" size={28} />
                    <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                      No Doubts Asked Yet
                    </Text>
                    <Text className="mt-1 text-center text-xs text-brand-muted">
                      Post any concept question or photo above and get verified
                      answers from batch faculty.
                    </Text>
                  </View>
                ) : (
                  doubts.map((d) => {
                    const resolved = d.status === 'resolved';
                    const isAnswering = answeringDoubtId === d.id;
                    return (
                      <View
                        key={d.id}
                        className="mb-3 rounded-2xl border border-brand-border bg-white p-4"
                      >
                        <View className="flex-row items-center justify-between">
                          <Text className="text-xs font-extrabold text-brand-ink">
                            {d.student?.full_name ||
                              d.student?.email ||
                              'Student'}
                          </Text>
                          <View
                            className={`rounded-full px-2.5 py-0.5 ${
                              resolved ? 'bg-emerald-50' : 'bg-amber-50'
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-extrabold uppercase ${
                                resolved
                                  ? 'text-brand-success'
                                  : 'text-amber-800'
                              }`}
                            >
                              {d.status}
                            </Text>
                          </View>
                        </View>

                        <Text className="mt-2 text-xs leading-5 text-brand-ink">
                          {d.question_text}
                        </Text>

                        {d.image_url ? (
                          <Image
                            source={{ uri: d.image_url }}
                            style={{
                              width: '100%',
                              height: 176,
                              borderRadius: 12,
                              marginTop: 10,
                            }}
                            className="mt-2.5 h-44 w-full rounded-xl bg-slate-100"
                            resizeMode="cover"
                          />
                        ) : null}

                        {d.answer_text ? (
                          <View className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                            <Text className="text-[10px] font-extrabold uppercase text-emerald-800">
                              Answer by {d.responder?.full_name || 'Faculty'}
                            </Text>
                            <Text className="mt-1 text-xs leading-4 text-brand-ink">
                              {d.answer_text}
                            </Text>
                          </View>
                        ) : null}

                        {isFacultyMember ? (
                          isAnswering ? (
                            <View className="mt-3 border-t border-slate-100 pt-3">
                              <TextInput
                                className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs text-brand-ink"
                                placeholder="Write solution / reply..."
                                placeholderTextColor="#94A3B8"
                                multiline
                                value={doubtReplyDraft}
                                onChangeText={setDoubtReplyDraft}
                              />
                              <View className="mt-2 flex-row gap-2">
                                <Pressable
                                  onPress={() => handleAnswerDoubt(d.id)}
                                  className="flex-1 items-center rounded-xl bg-brand-success py-2"
                                >
                                  <Text className="text-xs font-extrabold text-white">
                                    Submit Solution
                                  </Text>
                                </Pressable>
                                <Pressable
                                  onPress={() => {
                                    setAnsweringDoubtId(null);
                                    setDoubtReplyDraft('');
                                  }}
                                  className="rounded-xl bg-slate-100 px-3 py-2"
                                >
                                  <Text className="text-xs font-bold text-brand-muted">
                                    Cancel
                                  </Text>
                                </Pressable>
                              </View>
                            </View>
                          ) : (
                            <Pressable
                              onPress={() => {
                                setAnsweringDoubtId(d.id);
                                setDoubtReplyDraft(d.answer_text ?? '');
                              }}
                              className="mt-3 self-start rounded-xl bg-brand-indigo px-3 py-1.5"
                            >
                              <Text className="text-[11px] font-extrabold text-white">
                                {d.answer_text ? 'Edit Answer' : 'Reply / Resolve'}
                              </Text>
                            </Pressable>
                          )
                        ) : null}
                      </View>
                    );
                  })
                )}
              </>
            ) : null}

            {/* TAB 6: ANNOUNCEMENTS */}
            {activeTab === 'announcements' ? (
              <>
                {isFacultyMember ? (
                  <View className="mb-4 rounded-2xl border border-brand-border bg-white p-4">
                    <Text className="text-sm font-extrabold text-brand-ink">
                      Post Batch Announcement
                    </Text>
                    <TextInput
                      className="mt-2.5 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-brand-ink"
                      placeholder="Notice title (e.g. Class Timing Update)"
                      placeholderTextColor="#94A3B8"
                      value={announceTitle}
                      onChangeText={setAnnounceTitle}
                    />
                    <TextInput
                      className="mt-2 h-20 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                      placeholder="Write notice details for all batch students..."
                      placeholderTextColor="#94A3B8"
                      multiline
                      textAlignVertical="top"
                      value={announceBody}
                      onChangeText={setAnnounceBody}
                    />
                    <Pressable
                      disabled={postingAnnouncement}
                      onPress={handlePostAnnouncement}
                      className="mt-2.5 items-center rounded-xl bg-brand-crimson py-2.5"
                    >
                      {postingAnnouncement ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text className="text-xs font-extrabold uppercase text-white">
                          Publish & Notify Students
                        </Text>
                      )}
                    </Pressable>
                  </View>
                ) : null}

                {announcements.length === 0 ? (
                  <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
                    <Megaphone color="#94A3B8" size={28} />
                    <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                      No Announcements Yet
                    </Text>
                    <Text className="mt-1 text-center text-xs text-brand-muted">
                      Batch updates, schedule changes, and notices appear here.
                    </Text>
                  </View>
                ) : (
                  announcements.map((a) => (
                    <View
                      key={a.id}
                      className="mb-3 rounded-2xl border border-brand-border bg-white p-4"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-sm font-extrabold text-brand-ink">
                          {a.title}
                        </Text>
                        <Text className="text-[10px] font-semibold text-brand-muted">
                          {new Date(a.created_at).toLocaleDateString()}
                        </Text>
                      </View>
                      <Text className="mt-1.5 text-xs leading-5 text-slate-700">
                        {a.body}
                      </Text>
                      <Text className="mt-2 text-[10px] font-bold text-brand-crimson">
                        — {a.author?.full_name || 'Faculty'}
                      </Text>
                    </View>
                  ))
                )}
              </>
            ) : null}
          </ScrollView>
        </View>
      ) : (
        /* Unenrolled Student Preview + Free Demo Classes/PDFs + Coupon Checkout */
        <>
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 16, paddingBottom: 120 }}
            keyboardShouldPersistTaps="handled"
          >
            <View className="rounded-3xl bg-brand-indigo p-5">
              <View className="mb-2 self-start rounded-full bg-brand-saffron px-2.5 py-1">
                <Text className="text-[10px] font-extrabold uppercase text-brand-ink">
                  {Number(course.price) === 0 ? 'FREE BATCH' : 'LIVE + VOD BATCH'}
                </Text>
              </View>
              <Text className="text-2xl font-extrabold text-white">
                {course.title}
              </Text>
              <View className="mt-3 flex-row items-center gap-1.5">
                <UserCheck color="#CBD5E1" size={14} />
                <Text className="flex-1 text-xs font-semibold text-slate-200">
                  Faculty: {facultyLabel}
                </Text>
              </View>
              {courseMeta?.cleanDescription ? (
                <Text className="mt-3 text-xs leading-5 text-slate-300">
                  {courseMeta.cleanDescription}
                </Text>
              ) : null}
              {mergedSubjects.length > 0 ? (
                <View className="mt-3 flex-row flex-wrap gap-1.5">
                  {mergedSubjects.map((sub) => (
                    <View
                      key={sub.id}
                      className="rounded-full bg-white/15 px-2.5 py-1"
                    >
                      <Text className="text-[10px] font-extrabold text-white">
                        {sub.name}
                        {sub.teacherName ? ` (${sub.teacherName})` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {/* Subject-Wise Faculty Breakdown */}
            {coTeachers.length > 0 ? (
              <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
                <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-brand-muted">
                  Batch Faculty Team
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {coTeachers.map((ct) => (
                    <View
                      key={ct.id}
                      className="rounded-xl border border-brand-border bg-slate-50 px-3 py-1.5"
                    >
                      <Text className="text-xs font-extrabold text-brand-ink">
                        {ct.teacher?.full_name || 'Educator'}
                      </Text>
                      <Text className="text-[10px] font-bold text-brand-crimson">
                        {ct.subject_name}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Promo Coupon Box for Paid Batches */}
            {Number(course.price) > 0 ? (
              <View className="mt-5 gap-3">
                <View className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-1 pr-2">
                      <Text className="text-xs font-extrabold uppercase text-amber-900">
                        Reward Points ({rewardBalance} pts)
                      </Text>
                      <Text className="mt-0.5 text-[11px] font-medium text-amber-800">
                        {rewardPreview.eligible
                          ? `Apply ${rewardPreview.pointsToRedeem} pts to save ₹${rewardPreview.discountInr} instantly!`
                          : rewardPreview.reason}
                      </Text>
                    </View>
                    <Pressable
                      disabled={!rewardPreview.eligible}
                      onPress={() => setUseRewards((prev) => !prev)}
                      className={`rounded-xl px-3.5 py-2 ${
                        !rewardPreview.eligible
                          ? 'bg-slate-200 opacity-60'
                          : useRewards
                            ? 'bg-brand-success'
                            : 'bg-brand-crimson'
                      }`}
                    >
                      <Text className="text-[11px] font-extrabold text-white">
                        {useRewards && rewardPreview.eligible
                          ? `Applied -₹${rewardPreview.discountInr}`
                          : 'Apply'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
                <View className="rounded-2xl border border-brand-border bg-white p-4">
                <View className="flex-row items-center gap-1.5">
                  <Tag color="#D9232D" size={14} />
                  <Text className="text-xs font-extrabold uppercase text-brand-ink">
                    Have a Promo Coupon?
                  </Text>
                </View>

                {appliedCoupon ? (
                  <View className="mt-2.5 flex-row items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
                    <View>
                      <Text className="text-xs font-extrabold text-brand-success">
                        {appliedCoupon.code} ({appliedCoupon.discountPercent}%
                        OFF)
                      </Text>
                      <Text className="text-[11px] text-emerald-700">
                        You save ₹{appliedCoupon.discountAmount.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        setAppliedCoupon(null);
                        setCouponInput('');
                      }}
                      className="rounded-lg bg-white px-2.5 py-1"
                    >
                      <Text className="text-[11px] font-extrabold text-brand-crimson">
                        Remove
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View className="mt-2.5 flex-row gap-2">
                    <TextInput
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-bold uppercase text-brand-ink"
                      placeholder="Enter promo code (e.g. BATCH20)"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="characters"
                      value={couponInput}
                      onChangeText={setCouponInput}
                    />
                    <Pressable
                      disabled={validatingCoupon || !couponInput.trim()}
                      onPress={handleApplyCoupon}
                      className="items-center justify-center rounded-xl bg-brand-indigo px-4"
                    >
                      {validatingCoupon ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text className="text-xs font-extrabold text-white">
                          Apply
                        </Text>
                      )}
                    </Pressable>
                  </View>
                )}
                </View>
              </View>
            ) : null}

            <Text className="mb-2.5 mt-6 text-base font-extrabold text-brand-ink">
              Live Schedule Preview ({sessions.length})
            </Text>
            {sessions.length === 0 ? (
              <View className="rounded-2xl border border-brand-border bg-white p-4">
                <Text className="text-xs text-brand-muted">
                  No live sessions scheduled yet.
                </Text>
              </View>
            ) : (
              sessions.map((session) => (
                <View
                  key={session.id}
                  className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-sm font-extrabold text-brand-ink">
                      {session.title}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-brand-muted">
                      {new Date(session.scheduled_at).toLocaleString()}
                    </Text>
                  </View>
                  <Lock color="#94A3B8" size={18} />
                </View>
              ))
            )}

            <Text className="mb-2.5 mt-6 text-base font-extrabold text-brand-ink">
              Syllabus & Free Demo Classes ({curriculum.length})
            </Text>
            {curriculum.length === 0 ? (
              <View className="rounded-2xl border border-brand-border bg-white p-4">
                <Text className="text-xs text-brand-muted">
                  Syllabus lessons will appear here once added by faculty.
                </Text>
              </View>
            ) : (
              curriculum.map((item, idx) => {
                const isDemo = Boolean(item.is_free_demo);
                return (
                  <View
                    key={item.id}
                    className={`mb-2.5 rounded-2xl border p-4 ${
                      isDemo
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-brand-border bg-white'
                    }`}
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-[10px] font-bold uppercase text-brand-muted">
                            Lecture {idx + 1}
                            {item.subject ? ` • ${item.subject}` : ''}
                          </Text>
                          {isDemo ? (
                            <View className="rounded-full bg-brand-saffron px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold uppercase text-brand-ink">
                                FREE DEMO
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text className="mt-0.5 text-sm font-extrabold text-brand-ink">
                          {item.title}
                        </Text>
                        <Text className="mt-0.5 text-[11px] text-brand-muted">
                          {Math.max(1, Math.round(item.duration / 60))} mins
                          {item.has_pdf ? ' • PDF Included' : ''}
                        </Text>
                      </View>

                      {isDemo ? (
                        <Pressable
                          onPress={() =>
                            router.push({
                              pathname: '/course/player',
                              params: { lessonId: item.id, courseId: course.id },
                            })
                          }
                          className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
                        >
                          <PlayCircle color="#FFFFFF" size={14} />
                          <Text className="text-xs font-extrabold text-white">
                            Watch Free
                          </Text>
                        </Pressable>
                      ) : (
                        <Lock color="#94A3B8" size={18} />
                      )}
                    </View>

                    {isDemo && item.has_pdf ? (
                      <Pressable
                        onPress={() =>
                          handleDownloadOrOpenPdfById(item.id, item.title)
                        }
                        className="mt-2.5 flex-row items-center gap-1.5 self-start rounded-xl bg-white px-3 py-1.5"
                      >
                        <FileText color="#D9232D" size={13} />
                        <Text className="text-[11px] font-extrabold text-brand-crimson">
                          Download Free Demo PDF
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>

          <View className="absolute bottom-0 left-0 right-0 flex-row items-center justify-between border-t border-brand-border bg-white px-5 py-4">
            <View>
              <Text className="text-[10px] font-bold uppercase text-brand-muted">
                {appliedCoupon ? 'Discounted Fee' : 'Total Batch Fee'}
              </Text>
              <View className="flex-row items-baseline gap-2">
                <Text className="text-2xl font-extrabold text-brand-ink">
                  {effectivePrice === 0
                    ? 'FREE'
                    : `₹${effectivePrice.toLocaleString('en-IN')}`}
                </Text>
                {appliedCoupon ? (
                  <Text className="text-xs font-bold text-slate-400 line-through">
                    ₹{Number(course.price).toLocaleString('en-IN')}
                  </Text>
                ) : null}
              </View>
            </View>

            <Pressable
              disabled={checkingOut}
              onPress={handleEnrollPress}
              className="flex-row items-center gap-2 rounded-2xl bg-brand-crimson px-6 py-3.5"
            >
              {checkingOut ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <CreditCard color="#FFFFFF" size={16} />
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                    {validityInfo?.isExpired
                      ? 'Renew Batch'
                      : effectivePrice === 0
                        ? 'Enroll Free Now'
                        : `Enroll (${formatValidityLabel(extractValidityFromCourse(course).validityDays)})`}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </>
      )}

      {/* Attach Recording Modal for Ended Live Class (Faculty / Admin) */}
      <Modal
        visible={Boolean(attachSession)}
        transparent
        animationType="slide"
        onRequestClose={() => setAttachSession(null)}
      >
        <View className="flex-1 justify-end bg-black/55">
          <View className="rounded-t-3xl bg-white p-6">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-base font-extrabold text-brand-ink">
                Publish Live Class Recording
              </Text>
              <Pressable onPress={() => setAttachSession(null)}>
                <X color="#64748B" size={18} />
              </Pressable>
            </View>
            <Text className="mb-4 text-xs text-brand-muted">
              Attach an MP4/WebM recording or Unlisted YouTube link for &quot;
              {attachSession?.title}&quot;. Students will watch it immediately in
              Live Replays and Recorded Classes.
            </Text>

            <Pressable
              onPress={handlePickReplayVideo}
              className="mb-3 flex-row items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-3.5"
            >
              <PlayCircle color="#D9232D" size={18} />
              <Text className="text-xs font-extrabold text-brand-ink">
                {attachVideoAsset
                  ? `Selected: ${attachVideoAsset.name}`
                  : 'Pick MP4 / WebM Recording File'}
              </Text>
            </Pressable>

            <Text className="mb-1 text-[11px] font-bold uppercase text-brand-muted">
              Or Paste YouTube Replay URL / ID
            </Text>
            <TextInput
              className="mb-4 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm text-brand-ink"
              placeholder="https://youtube.com/watch?v=..."
              placeholderTextColor="#94A3B8"
              value={attachYoutubeUrl}
              onChangeText={setAttachYoutubeUrl}
              autoCapitalize="none"
            />

            <Pressable
              disabled={uploadingReplay}
              onPress={handleSaveSessionReplay}
              className="items-center justify-center rounded-2xl bg-brand-crimson py-3.5"
            >
              {uploadingReplay ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                  Save & Publish Replay
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Mock Checkout Fallback Modal */}
      <Modal
        visible={Boolean(mockOrder)}
        transparent
        animationType="slide"
        onRequestClose={() => setMockOrder(null)}
      >
        <View className="flex-1 justify-end bg-black/50">
          <View className="rounded-t-3xl bg-white p-6">
            <View className="mb-3 flex-row items-center justify-between">
              <View className="rounded-full bg-amber-100 px-3 py-1">
                <Text className="text-[10px] font-extrabold uppercase text-amber-800">
                  Razorpay Test Checkout
                </Text>
              </View>
              <Pressable onPress={() => setMockOrder(null)}>
                <X color="#64748B" size={18} />
              </Pressable>
            </View>

            <Text className="text-xl font-extrabold text-brand-ink">
              {mockOrder?.courseTitle}
            </Text>

            <View className="my-5 rounded-2xl bg-slate-50 p-4">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-brand-muted">
                  Order ID
                </Text>
                <Text className="text-xs font-bold text-brand-ink">
                  {mockOrder?.orderId}
                </Text>
              </View>
              {mockOrder?.couponCode ? (
                <View className="mt-2 flex-row items-center justify-between">
                  <Text className="text-xs font-semibold text-brand-muted">
                    Promo Applied
                  </Text>
                  <Text className="text-xs font-extrabold text-brand-success">
                    {mockOrder.couponCode} (-₹{mockOrder.discountAmount ?? 0})
                  </Text>
                </View>
              ) : null}
              <View className="mt-2 flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-brand-muted">
                  Payable Amount
                </Text>
                <Text className="text-lg font-extrabold text-brand-crimson">
                  ₹{((mockOrder?.amount ?? 0) / 100).toLocaleString('en-IN')}
                </Text>
              </View>
            </View>

            <Pressable
              disabled={verifyingMock}
              onPress={handleCompleteMockPayment}
              className="flex-row items-center justify-center gap-2 rounded-2xl bg-brand-success py-4"
            >
              {verifyingMock ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <ShieldCheck color="#FFFFFF" size={18} />
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                    Complete Payment & Unlock Batch
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </ScreenSafeArea>
  );
}
