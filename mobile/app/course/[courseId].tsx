import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  PlayCircle,
  Radio,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  Course,
  CurriculumPreviewItem,
  LiveSession,
  RecordedLesson,
} from '@/types';

interface CreateOrderResponse {
  mode: 'razorpay' | 'mock';
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  courseTitle: string;
}

export default function CourseDetailScreen() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [course, setCourse] = useState<Course | null>(null);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [curriculum, setCurriculum] = useState<CurriculumPreviewItem[]>([]);
  const [lessons, setLessons] = useState<RecordedLesson[]>([]);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);

  // Mock checkout modal state (used when Razorpay keys are empty or running in Expo Go)
  const [mockOrder, setMockOrder] = useState<CreateOrderResponse | null>(null);
  const [verifyingMock, setVerifyingMock] = useState(false);

  const isTeacherOrAdmin =
    profile?.role === 'admin' ||
    (profile?.role === 'teacher' && course?.teacher_id === profile.id);

  const hasAccess = isEnrolled || isTeacherOrAdmin;

  const loadCourseDetails = useCallback(async () => {
    if (!courseId) return;
    try {
      const [courseRes, sessionsRes, previewRes, enrollRes] = await Promise.all([
        supabase
          .from('courses')
          .select(
            'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
          .eq('id', courseId)
          .single(),
        supabase
          .from('live_sessions')
          .select('*')
          .eq('course_id', courseId)
          .order('scheduled_at', { ascending: true }),
        supabase.rpc('get_course_curriculum_preview', {
          p_course_id: courseId,
        }),
        profile?.id
          ? supabase
              .from('enrollments')
              .select('id')
              .eq('user_id', profile.id)
              .eq('course_id', courseId)
              .eq('status', 'active')
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const loadedCourse = courseRes.data as unknown as Course | null;
      setCourse(loadedCourse);
      setSessions((sessionsRes.data as LiveSession[]) ?? []);
      setCurriculum((previewRes.data as CurriculumPreviewItem[]) ?? []);

      const enrolled = Boolean(enrollRes.data);
      setIsEnrolled(enrolled);

      const canViewLessons =
        enrolled ||
        profile?.role === 'admin' ||
        (profile?.role === 'teacher' && loadedCourse?.teacher_id === profile.id);

      if (canViewLessons) {
        const { data: lessonRows } = await supabase
          .from('recorded_lessons')
          .select('*')
          .eq('course_id', courseId)
          .order('order_index', { ascending: true });
        setLessons((lessonRows as RecordedLesson[]) ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [courseId, profile?.id, profile?.role]);

  useEffect(() => {
    loadCourseDetails();
  }, [loadCourseDetails]);

  const handleEnrollPress = async () => {
    if (!course || !profile) return;
    setCheckingOut(true);

    try {
      const order = await api.post<CreateOrderResponse>(
        '/api/payments/create-order',
        { courseId: course.id },
      );

      if (order.mode === 'mock') {
        setMockOrder(order);
        return;
      }

      // Attempt native Razorpay checkout if native module is linked (Dev Client / Prod build)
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
      });

      setMockOrder(null);
      Alert.alert(
        'Test Payment Verified!',
        'Batch unlocked immediately in Supabase.',
      );
      await loadCourseDetails();
    } catch (err) {
      Alert.alert(
        'Verification Error',
        err instanceof Error ? err.message : 'Could not verify mock payment.',
      );
    } finally {
      setVerifyingMock(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-brand-paper">
        <ActivityIndicator size="large" color="#D9232D" />
      </SafeAreaView>
    );
  }

  if (!course) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-lg font-extrabold text-brand-ink">
          Course Not Found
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

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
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

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
      >
        {/* Hero Banner */}
        <View className="rounded-3xl bg-brand-indigo p-5">
          <View className="mb-2 self-start rounded-full bg-brand-saffron px-2.5 py-1">
            <Text className="text-[10px] font-extrabold uppercase text-brand-ink">
              Live + Recorded Batch
            </Text>
          </View>
          <Text className="text-2xl font-extrabold text-white">
            {course.title}
          </Text>
          <View className="mt-3 flex-row items-center gap-1.5">
            <UserCheck color="#CBD5E1" size={14} />
            <Text className="text-xs font-semibold text-slate-200">
              By {course.teacher?.full_name || 'TechStood Faculty'}
            </Text>
          </View>
          {course.description ? (
            <Text className="mt-3 text-xs leading-5 text-slate-300">
              {course.description}
            </Text>
          ) : null}
        </View>

        {hasAccess ? (
          <View className="mt-4 flex-row items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5">
            <CheckCircle2 color="#059669" size={18} />
            <Text className="flex-1 text-xs font-extrabold text-emerald-800">
              {isTeacherOrAdmin
                ? 'Instructor / Admin Access Active'
                : 'Batch Unlocked! Join live classes or watch recorded lectures below.'}
            </Text>
          </View>
        ) : null}

        {/* Live Classes */}
        <Text className="mb-2.5 mt-6 text-base font-extrabold text-brand-ink">
          Live Classroom Sessions ({sessions.length})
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
                <View className="flex-row items-center gap-1.5">
                  <Radio
                    color={session.status === 'live' ? '#D9232D' : '#64748B'}
                    size={13}
                  />
                  <Text className="text-[10px] font-extrabold uppercase text-brand-crimson">
                    {session.status}
                  </Text>
                </View>
                <Text className="mt-1 text-sm font-extrabold text-brand-ink">
                  {session.title}
                </Text>
                <Text className="mt-0.5 text-[11px] text-brand-muted">
                  {new Date(session.scheduled_at).toLocaleString()}
                </Text>
              </View>

              {hasAccess ? (
                <Pressable
                  onPress={() => router.push(`/classroom/${session.id}`)}
                  className="rounded-xl bg-brand-crimson px-3.5 py-2.5"
                >
                  <Text className="text-xs font-extrabold text-white">
                    {session.status === 'live' ? 'Join Live' : 'Open Room'}
                  </Text>
                </Pressable>
              ) : (
                <Lock color="#94A3B8" size={18} />
              )}
            </View>
          ))
        )}

        {/* Recorded Lectures */}
        <Text className="mb-2.5 mt-6 text-base font-extrabold text-brand-ink">
          Recorded Lectures ({hasAccess ? lessons.length : curriculum.length})
        </Text>

        {hasAccess ? (
          lessons.length === 0 ? (
            <View className="rounded-2xl border border-brand-border bg-white p-4">
              <Text className="text-xs text-brand-muted">
                No recorded lectures uploaded yet.
              </Text>
            </View>
          ) : (
            lessons.map((lesson, idx) => (
              <Pressable
                key={lesson.id}
                onPress={() =>
                  router.push({
                    pathname: '/course/player',
                    params: { lessonId: lesson.id, courseId: course.id },
                  })
                }
                className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase text-brand-muted">
                    Lecture {idx + 1}
                  </Text>
                  <Text className="mt-0.5 text-sm font-extrabold text-brand-ink">
                    {lesson.title}
                  </Text>
                  <View className="mt-1 flex-row items-center gap-1">
                    <Clock color="#64748B" size={12} />
                    <Text className="text-[11px] text-brand-muted">
                      {Math.max(1, Math.round(lesson.duration / 60))} mins
                      {lesson.pdf_notes_url ? ' • PDF Notes Included' : ''}
                    </Text>
                  </View>
                </View>
                <PlayCircle color="#D9232D" size={26} />
              </Pressable>
            ))
          )
        ) : curriculum.length === 0 ? (
          <View className="rounded-2xl border border-brand-border bg-white p-4">
            <Text className="text-xs text-brand-muted">
              Syllabus lessons will appear here as the teacher adds them.
            </Text>
          </View>
        ) : (
          curriculum.map((item, idx) => (
            <View
              key={item.id}
              className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4"
            >
              <View className="flex-1 pr-3">
                <Text className="text-[10px] font-bold uppercase text-brand-muted">
                  Lecture {idx + 1}
                </Text>
                <Text className="mt-0.5 text-sm font-bold text-brand-ink">
                  {item.title}
                </Text>
                <Text className="mt-0.5 text-[11px] text-brand-muted">
                  {Math.max(1, Math.round(item.duration / 60))} mins
                </Text>
              </View>
              <Lock color="#94A3B8" size={18} />
            </View>
          ))
        )}
      </ScrollView>

      {/* Sticky Bottom Checkout Bar */}
      {!hasAccess ? (
        <View className="absolute bottom-0 left-0 right-0 flex-row items-center justify-between border-t border-brand-border bg-white px-5 py-4">
          <View>
            <Text className="text-[10px] font-bold uppercase text-brand-muted">
              Total Batch Fee
            </Text>
            <Text className="text-2xl font-extrabold text-brand-ink">
              {Number(course.price) === 0
                ? 'FREE'
                : `₹${Number(course.price).toLocaleString('en-IN')}`}
            </Text>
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
                  Enroll Now
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* Mock / Test Checkout Fallback Modal */}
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
                  Test / Mock Checkout Mode
                </Text>
              </View>
              <Pressable onPress={() => setMockOrder(null)}>
                <Text className="text-xs font-bold text-brand-muted">Cancel</Text>
              </Pressable>
            </View>

            <Text className="text-xl font-extrabold text-brand-ink">
              {mockOrder?.courseTitle}
            </Text>
            <Text className="mt-1 text-xs text-brand-muted">
              Razorpay keys are empty — using test payment simulation so you
              can verify enrollment end-to-end.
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
                    Simulate Successful Payment
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
