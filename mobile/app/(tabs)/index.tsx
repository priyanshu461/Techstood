import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  PlusCircle,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  StopCircle,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react-native';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  Coupon,
  Course,
  CourseTeacher,
  LiveSession,
  Profile,
  SessionAttendance,
  UserRole,
} from '@/types';

type FilterChip = 'all' | 'free' | 'paid' | 'enrolled';
type AdminUserFilter = 'all' | 'student' | 'teacher' | 'admin';

const USERS_PAGE_SIZE = 20;

export default function HomeScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );

  const role: UserRole = profile?.role ?? 'student';

  const [courses, setCourses] = useState<Course[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set());
  const [lessonCounts, setLessonCounts] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterChip>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Teacher-specific live data
  const [teacherStats, setTeacherStats] = useState({
    courses: 0,
    sessions: 0,
    students: 0,
  });
  const [courseStudentCounts, setCourseStudentCounts] = useState<
    Record<string, number>
  >({});
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [attendanceModalSession, setAttendanceModalSession] =
    useState<LiveSession | null>(null);
  const [attendanceRows, setAttendanceRows] = useState<SessionAttendance[]>([]);
  const [loadingAttendance, setLoadingAttendance] = useState(false);

  // Admin-specific live data
  const [adminUsers, setAdminUsers] = useState<Profile[]>([]);
  const [teachersList, setTeachersList] = useState<Profile[]>([]);
  const [userFilter, setUserFilter] = useState<AdminUserFilter>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [hasMoreUsers, setHasMoreUsers] = useState(false);
  const [adminMetrics, setAdminMetrics] = useState({
    students: 0,
    teachers: 0,
    publishedCourses: 0,
    totalCourses: 0,
    enrollments: 0,
    revenue: 0,
  });
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [togglingCourseId, setTogglingCourseId] = useState<string | null>(null);

  // Admin Create/Edit Batch Modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [batchTitle, setBatchTitle] = useState('');
  const [batchDesc, setBatchDesc] = useState('');
  const [batchPrice, setBatchPrice] = useState('0');
  const [batchThumb, setBatchThumb] = useState('');
  const [assignedTeacherId, setAssignedTeacherId] = useState('');
  const [batchPublished, setBatchPublished] = useState(true);
  const [savingBatch, setSavingBatch] = useState(false);

  // Admin Multi-Teacher Subject Faculty Modal
  const [facultyModalCourse, setFacultyModalCourse] = useState<Course | null>(
    null,
  );
  const [batchFaculty, setBatchFaculty] = useState<CourseTeacher[]>([]);
  const [facultyTeacherId, setFacultyTeacherId] = useState('');
  const [facultySubject, setFacultySubject] = useState('Mathematics');
  const [savingFaculty, setSavingFaculty] = useState(false);

  // Admin Coupons Management State
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponPercent, setNewCouponPercent] = useState('20');
  const [newCouponMaxDiscount, setNewCouponMaxDiscount] = useState('500');
  const [newCouponMaxUses, setNewCouponMaxUses] = useState('100');
  const [savingCoupon, setSavingCoupon] = useState(false);

  // Real-time unread notification badge listener
  useEffect(() => {
    if (!profile?.id) return;
    const channel = supabase
      .channel(`home-bell-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications' },
        () => {
          refreshUnreadNotifications(profile.id);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, refreshUnreadNotifications]);

  const loadAdminUsersPage = useCallback(
    async (page: number, filter: AdminUserFilter, queryText: string) => {
      const from = 0;
      const to = page * USERS_PAGE_SIZE - 1;

      let req = supabase
        .from('profiles')
        .select('id, full_name, email, phone, avatar_url, role, created_at', {
          count: 'exact',
        })
        .order('created_at', { ascending: false })
        .range(from, to);

      if (filter !== 'all') {
        req = req.eq('role', filter);
      }
      if (queryText.trim()) {
        const q = queryText.trim();
        req = req.or(`full_name.ilike.%${q}%,email.ilike.%${q}%`);
      }

      const { data, count } = await req;
      const rows = (data as Profile[]) ?? [];
      setAdminUsers(rows);
      setHasMoreUsers(typeof count === 'number' ? rows.length < count : false);
    },
    [],
  );

  const loadDashboardData = useCallback(async () => {
    try {
      if (profile?.id) {
        await Promise.all([
          fetchProfile(profile.id),
          refreshUnreadNotifications(profile.id),
        ]);
      }

      if (role === 'admin') {
        const [
          studentCountRes,
          teacherCountRes,
          teachersListRes,
          coursesRes,
          enrollRes,
          couponsRes,
        ] = await Promise.all([
          supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'student'),
          supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'teacher'),
          supabase
            .from('profiles')
            .select('id, full_name, email, phone, avatar_url, role, created_at')
            .eq('role', 'teacher')
            .order('full_name', { ascending: true }),
          supabase
            .from('courses')
            .select(
              'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
            )
            .order('created_at', { ascending: false }),
          supabase
            .from('enrollments')
            .select('id, paid_amount, course:courses(price)')
            .eq('status', 'active'),
          supabase
            .from('coupons')
            .select('*')
            .order('created_at', { ascending: false }),
        ]);

        await loadAdminUsersPage(userPage, userFilter, userSearch);

        const teachers = (teachersListRes.data as Profile[]) ?? [];
        const courseList = (coursesRes.data as unknown as Course[]) ?? [];
        const enrollList =
          (enrollRes.data as unknown as Array<{
            id: string;
            paid_amount: number | null;
            course: { price: number } | null;
          }>) ?? [];

        const totalRevenue = enrollList.reduce(
          (sum, row) =>
            sum +
            Number(
              row.paid_amount !== null && row.paid_amount !== undefined
                ? row.paid_amount
                : (row.course?.price ?? 0),
            ),
          0,
        );

        setTeachersList(teachers);
        setCourses(courseList);
        setCoupons((couponsRes.data as Coupon[]) ?? []);
        setAdminMetrics({
          students: studentCountRes.count ?? 0,
          teachers: teacherCountRes.count ?? 0,
          publishedCourses: courseList.filter((c) => c.is_published).length,
          totalCourses: courseList.length,
          enrollments: enrollList.length,
          revenue: totalRevenue,
        });
        return;
      }

      if (role === 'teacher' && profile?.id) {
        const [{ data: leadData }, { data: coData }] = await Promise.all([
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

        const mergedCourses = new Map<string, Course>();
        for (const c of (leadData as Course[]) ?? []) {
          mergedCourses.set(c.id, c);
        }
        for (const row of (coData as unknown as Array<{ course: Course | null }>) ??
          []) {
          if (row.course) {
            mergedCourses.set(row.course.id, row.course);
          }
        }
        const myCourseList = Array.from(mergedCourses.values());
        const courseIds = myCourseList.map((c) => c.id);

        if (courseIds.length === 0) {
          setCourses([]);
          setLiveSessions([]);
          setCourseStudentCounts({});
          setTeacherStats({ courses: 0, sessions: 0, students: 0 });
          return;
        }

        const [sessionsRes, enrollRes] = await Promise.all([
          supabase
            .from('live_sessions')
            .select('*, course:courses(id, title)')
            .in('course_id', courseIds)
            .order('scheduled_at', { ascending: false })
            .limit(10),
          supabase
            .from('enrollments')
            .select('course_id')
            .in('course_id', courseIds)
            .eq('status', 'active'),
        ]);

        const mySessionList =
          (sessionsRes.data as unknown as LiveSession[]) ?? [];
        const enrollRows =
          (enrollRes.data as Array<{ course_id: string }>) ?? [];

        const counts: Record<string, number> = {};
        for (const row of enrollRows) {
          counts[row.course_id] = (counts[row.course_id] ?? 0) + 1;
        }

        setCourses(myCourseList);
        setLiveSessions(mySessionList);
        setCourseStudentCounts(counts);
        setTeacherStats({
          courses: myCourseList.length,
          sessions: mySessionList.length,
          students: enrollRows.length,
        });
        return;
      }

      // Default: Student marketplace
      const [coursesRes, sessionsRes, enrollmentsRes, countsRes] =
        await Promise.all([
          supabase
            .from('courses')
            .select(
              'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
            )
            .eq('is_published', true)
            .order('created_at', { ascending: false }),
          supabase
            .from('live_sessions')
            .select(
              'id, course_id, title, livekit_room_name, scheduled_at, status, recording_url, course:courses(id, title, thumbnail_url)',
            )
            .in('status', ['live', 'scheduled'])
            .order('scheduled_at', { ascending: true })
            .limit(10),
          profile?.id
            ? supabase
                .from('enrollments')
                .select('course_id')
                .eq('user_id', profile.id)
                .eq('status', 'active')
            : Promise.resolve({ data: [] as Array<{ course_id: string }> }),
          api
            .get<{ lessonCounts: Record<string, number> }>(
              '/api/videos/course-counts',
            )
            .catch(() => ({ lessonCounts: {} })),
        ]);

      setCourses((coursesRes.data as unknown as Course[]) ?? []);
      setLiveSessions((sessionsRes.data as unknown as LiveSession[]) ?? []);
      setEnrolledIds(
        new Set((enrollmentsRes.data ?? []).map((row) => row.course_id)),
      );
      setLessonCounts(countsRes.lessonCounts ?? {});
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [
    fetchProfile,
    loadAdminUsersPage,
    profile?.id,
    refreshUnreadNotifications,
    role,
    userFilter,
    userPage,
    userSearch,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadDashboardData();
    }, [loadDashboardData]),
  );

  // Bell Button Component
  const BellButton = () => (
    <Pressable
      onPress={() => router.push('/notifications' as Href)}
      className="relative h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
    >
      <Bell color="#0F172A" size={18} />
      {unreadNotifications > 0 ? (
        <View className="absolute -right-1 -top-1 min-w-[18px] items-center justify-center rounded-full bg-brand-crimson px-1 py-0.5">
          <Text className="text-[9px] font-extrabold text-white">
            {unreadNotifications > 9 ? '9+' : unreadNotifications}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );

  // Admin Batch Modal Helpers
  const openCreateBatchModal = () => {
    setEditingCourseId(null);
    setBatchTitle('');
    setBatchDesc('');
    setBatchPrice('0');
    setBatchThumb('');
    setAssignedTeacherId(teachersList[0]?.id ?? profile?.id ?? '');
    setBatchPublished(true);
    setBatchModalOpen(true);
  };

  const openEditBatchModal = (course: Course) => {
    setEditingCourseId(course.id);
    setBatchTitle(course.title);
    setBatchDesc(course.description ?? '');
    setBatchPrice(String(course.price));
    setBatchThumb(course.thumbnail_url ?? '');
    setAssignedTeacherId(course.teacher_id);
    setBatchPublished(course.is_published);
    setBatchModalOpen(true);
  };

  const handleAdminSaveBatch = async () => {
    if (!batchTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a batch title.');
      return;
    }
    const numericPrice = Number(batchPrice);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      Alert.alert('Invalid Price', 'Enter a valid numeric fee (0 or more).');
      return;
    }
    if (!assignedTeacherId) {
      Alert.alert(
        'Assign Teacher',
        'Promote at least one user to Teacher or select an instructor.',
      );
      return;
    }

    setSavingBatch(true);
    try {
      if (editingCourseId) {
        const { error } = await supabase
          .from('courses')
          .update({
            title: batchTitle.trim(),
            description: batchDesc.trim() || null,
            price: numericPrice,
            thumbnail_url: batchThumb.trim() || null,
            teacher_id: assignedTeacherId,
            is_published: batchPublished,
          })
          .eq('id', editingCourseId);

        if (error) {
          Alert.alert('Update Failed', error.message);
          return;
        }
      } else {
        const { error } = await supabase.from('courses').insert({
          title: batchTitle.trim(),
          description: batchDesc.trim() || null,
          price: numericPrice,
          thumbnail_url: batchThumb.trim() || null,
          teacher_id: assignedTeacherId,
          is_published: batchPublished,
        });

        if (error) {
          Alert.alert('Create Failed', error.message);
          return;
        }
      }

      setBatchModalOpen(false);
      await loadDashboardData();
    } finally {
      setSavingBatch(false);
    }
  };

  // Multi-Teacher Faculty Modal Handlers
  const openFacultyModal = async (course: Course) => {
    setFacultyModalCourse(course);
    setFacultyTeacherId(teachersList[0]?.id ?? '');
    const { data } = await supabase
      .from('course_teachers')
      .select(
        'id, course_id, teacher_id, subject_name, created_at, teacher:profiles!course_teachers_teacher_id_fkey(id, full_name, email, avatar_url)',
      )
      .eq('course_id', course.id)
      .order('created_at', { ascending: true });
    setBatchFaculty((data as unknown as CourseTeacher[]) ?? []);
  };

  const handleAddCoTeacher = async () => {
    if (!facultyModalCourse || !facultyTeacherId || !facultySubject.trim()) {
      Alert.alert('Select Faculty', 'Choose a teacher and subject name.');
      return;
    }
    setSavingFaculty(true);
    try {
      const { error } = await supabase.from('course_teachers').upsert(
        {
          course_id: facultyModalCourse.id,
          teacher_id: facultyTeacherId,
          subject_name: facultySubject.trim(),
        },
        { onConflict: 'course_id,teacher_id' },
      );

      if (error) {
        Alert.alert('Error', error.message);
        return;
      }

      await openFacultyModal(facultyModalCourse);
    } finally {
      setSavingFaculty(false);
    }
  };

  const handleRemoveCoTeacher = async (rowId: string) => {
    if (!facultyModalCourse) return;
    await supabase.from('course_teachers').delete().eq('id', rowId);
    await openFacultyModal(facultyModalCourse);
  };

  // Admin Coupon CRUD Handlers
  const handleCreateCoupon = async () => {
    const cleanCode = newCouponCode.trim().toUpperCase();
    const pct = Number(newCouponPercent);
    const maxDisc = Number(newCouponMaxDiscount || 0);
    const maxUses = Math.max(1, Number(newCouponMaxUses || 100));

    if (!cleanCode) {
      Alert.alert('Missing Code', 'Enter a coupon code (e.g. LAUNCH20).');
      return;
    }
    if (Number.isNaN(pct) || pct < 1 || pct > 100) {
      Alert.alert('Invalid %', 'Enter a discount between 1 and 100.');
      return;
    }

    setSavingCoupon(true);
    try {
      const { error } = await supabase.from('coupons').insert({
        code: cleanCode,
        discount_percent: Math.round(pct),
        max_discount_amount: Math.max(0, maxDisc),
        max_uses: Math.round(maxUses),
        is_active: true,
      });

      if (error) {
        Alert.alert('Error', error.message);
        return;
      }

      setCouponModalOpen(false);
      setNewCouponCode('');
      await loadDashboardData();
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: Coupon) => {
    const next = !coupon.is_active;
    await supabase.from('coupons').update({ is_active: next }).eq('id', coupon.id);
    setCoupons((prev) =>
      prev.map((c) => (c.id === coupon.id ? { ...c, is_active: next } : c)),
    );
  };

  const handleDeleteCoupon = async (coupon: Coupon) => {
    await supabase.from('coupons').delete().eq('id', coupon.id);
    setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
  };

  const handleAdminChangeUserRole = async (
    targetUser: Profile,
    nextRole: UserRole,
  ) => {
    if (targetUser.role === nextRole) return;
    setUpdatingUserId(targetUser.id);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ role: nextRole })
        .eq('id', targetUser.id);

      if (error) {
        Alert.alert('Role Update Error', error.message);
        return;
      }

      await loadDashboardData();
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleTogglePublish = async (course: Course) => {
    setTogglingCourseId(course.id);
    try {
      const nextPublished = !course.is_published;
      const { error } = await supabase
        .from('courses')
        .update({ is_published: nextPublished })
        .eq('id', course.id);

      if (error) {
        Alert.alert('Update Error', error.message);
        return;
      }

      const updatedCourses = courses.map((c) =>
        c.id === course.id ? { ...c, is_published: nextPublished } : c,
      );
      setCourses(updatedCourses);
      setAdminMetrics((prev) => ({
        ...prev,
        publishedCourses: updatedCourses.filter((c) => c.is_published).length,
      }));
    } finally {
      setTogglingCourseId(null);
    }
  };

  const handleAdminDeleteCourse = (course: Course) => {
    Alert.alert(
      'Delete Batch?',
      `Permanently delete "${course.title}" along with its live sessions and lessons?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase
              .from('courses')
              .delete()
              .eq('id', course.id);

            if (error) {
              Alert.alert('Delete Error', error.message);
              return;
            }

            await loadDashboardData();
          },
        },
      ],
    );
  };

  const handleLaunchTeacherLive = async (session: LiveSession) => {
    setBusySessionId(session.id);
    try {
      await api.post('/api/livekit/rooms', { sessionId: session.id });
      router.push(`/classroom/${session.id}`);
    } catch (err) {
      Alert.alert(
        'Live Room Error',
        err instanceof Error
          ? err.message
          : 'Could not start LiveKit room. Ensure backend is running.',
      );
    } finally {
      setBusySessionId(null);
    }
  };

  const handleEndTeacherLive = async (session: LiveSession) => {
    setBusySessionId(session.id);
    try {
      await api.post('/api/livekit/rooms/end', { sessionId: session.id });
      setLiveSessions((prev) =>
        prev.map((s) =>
          s.id === session.id ? { ...s, status: 'ended' } : s,
        ),
      );
    } catch (err) {
      Alert.alert(
        'Error',
        err instanceof Error ? err.message : 'Unable to end live session.',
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

  const liveNowSessions = useMemo(
    () => liveSessions.filter((s) => s.status === 'live'),
    [liveSessions],
  );

  const filteredStudentCourses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return courses.filter((course) => {
      if (query) {
        const matchesTitle = course.title.toLowerCase().includes(query);
        const matchesDesc = (course.description ?? '')
          .toLowerCase()
          .includes(query);
        const matchesTeacher = (course.teacher?.full_name ?? '')
          .toLowerCase()
          .includes(query);
        if (!matchesTitle && !matchesDesc && !matchesTeacher) return false;
      }
      if (activeFilter === 'free') return Number(course.price) === 0;
      if (activeFilter === 'paid') return Number(course.price) > 0;
      if (activeFilter === 'enrolled') return enrolledIds.has(course.id);
      return true;
    });
  }, [activeFilter, courses, enrolledIds, searchQuery]);

  // ============================================================================
  // 1. ADMIN CONTROL PANEL (Super Admin / Institute Owner)
  // ============================================================================
  if (role === 'admin') {
    return (
      <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
        <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
          <View className="flex-row items-center gap-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-brand-indigo">
              <ShieldCheck color="#FFFFFF" size={20} />
            </View>
            <View>
              <Text className="text-lg font-extrabold text-brand-ink">
                Admin Control Panel
              </Text>
              <Text className="text-[11px] font-semibold text-brand-muted">
                Institute Overview • Batches • Faculty
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-2">
            <BellButton />
            <Pressable
              onPress={openCreateBatchModal}
              className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
            >
              <PlusCircle color="#FFFFFF" size={14} />
              <Text className="text-xs font-extrabold text-white">Batch</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadDashboardData();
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
              {/* Executive KPI Grid */}
              <View className="mb-5 flex-row flex-wrap gap-2.5">
                <View className="w-[31%] rounded-2xl border border-brand-border bg-white p-3">
                  <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                    Students
                  </Text>
                  <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                    {adminMetrics.students}
                  </Text>
                </View>
                <View className="w-[31%] rounded-2xl border border-brand-border bg-white p-3">
                  <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                    Teachers
                  </Text>
                  <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                    {adminMetrics.teachers}
                  </Text>
                </View>
                <View className="w-[31%] rounded-2xl border border-brand-border bg-white p-3">
                  <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                    Batches
                  </Text>
                  <Text className="mt-1 text-xl font-extrabold text-brand-crimson">
                    {adminMetrics.publishedCourses}/{adminMetrics.totalCourses}
                  </Text>
                </View>
                <View className="w-[48%] rounded-2xl border border-brand-border bg-white p-4">
                  <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                    Active Enrollments
                  </Text>
                  <Text className="mt-1 text-2xl font-extrabold text-brand-indigo">
                    {adminMetrics.enrollments}
                  </Text>
                </View>
                <View className="w-[48%] rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <Text className="text-[10px] font-extrabold uppercase text-emerald-700">
                    Total Revenue
                  </Text>
                  <Text className="mt-1 text-2xl font-extrabold text-brand-success">
                    ₹{adminMetrics.revenue.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>

              {/* Batch Management (Admin-only Create, Assign Teacher, Publish, Delete) */}
              <View className="mb-2.5 flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <BarChart3 color="#D9232D" size={16} />
                  <Text className="text-base font-extrabold text-brand-ink">
                    Batch Management ({courses.length})
                  </Text>
                </View>
                <Pressable onPress={openCreateBatchModal}>
                  <Text className="text-xs font-extrabold text-brand-crimson">
                    + Create Batch
                  </Text>
                </Pressable>
              </View>

              {courses.length === 0 ? (
                <View className="mb-5 rounded-2xl border border-brand-border bg-white p-5">
                  <Text className="text-xs text-brand-muted">
                    No batches created yet. Tap "+ Create Batch" and assign a
                    Teacher.
                  </Text>
                </View>
              ) : (
                courses.map((course) => (
                  <View
                    key={course.id}
                    className="mb-2.5 rounded-2xl border border-brand-border bg-white p-3.5"
                  >
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-sm font-extrabold text-brand-ink">
                          {course.title}
                        </Text>
                        <Text className="mt-0.5 text-[11px] font-semibold text-brand-muted">
                          {Number(course.price) === 0
                            ? 'FREE'
                            : `₹${Number(course.price).toLocaleString('en-IN')}`}{' '}
                          • Assigned: {course.teacher?.full_name || 'Unassigned'}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-1.5">
                        <Pressable
                          onPress={() => openFacultyModal(course)}
                          className="h-8 w-8 items-center justify-center rounded-xl bg-amber-50"
                        >
                          <UserPlus color="#B45309" size={14} />
                        </Pressable>
                        <Pressable
                          onPress={() => openEditBatchModal(course)}
                          className="h-8 w-8 items-center justify-center rounded-xl bg-slate-100"
                        >
                          <Edit3 color="#0F172A" size={14} />
                        </Pressable>
                        <Pressable
                          onPress={() => handleAdminDeleteCourse(course)}
                          className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                        >
                          <Trash2 color="#D9232D" size={14} />
                        </Pressable>
                      </View>
                    </View>

                    <View className="mt-2.5 flex-row gap-2">
                      <Pressable
                        disabled={togglingCourseId === course.id}
                        onPress={() => handleTogglePublish(course)}
                        className={`flex-1 items-center rounded-xl py-2 ${
                          course.is_published ? 'bg-emerald-50' : 'bg-amber-50'
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-extrabold uppercase ${
                            course.is_published
                              ? 'text-brand-success'
                              : 'text-amber-800'
                          }`}
                        >
                          {course.is_published ? 'Published' : 'Draft (Publish)'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => router.push(`/course/${course.id}`)}
                        className="flex-1 items-center rounded-xl bg-brand-indigo py-2"
                      >
                        <Text className="text-[11px] font-extrabold text-white">
                          Open Batch
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}

              {/* Promo Codes & Coupons Section */}
              <View className="mb-2.5 mt-4 flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <Tag color="#D9232D" size={16} />
                  <Text className="text-base font-extrabold text-brand-ink">
                    Promo Coupons ({coupons.length})
                  </Text>
                </View>
                <Pressable onPress={() => setCouponModalOpen(true)}>
                  <Text className="text-xs font-extrabold text-brand-crimson">
                    + Create Coupon
                  </Text>
                </Pressable>
              </View>

              {coupons.length === 0 ? (
                <View className="mb-4 rounded-2xl border border-brand-border bg-white p-4">
                  <Text className="text-xs text-brand-muted">
                    No promo coupons yet. Tap "+ Create Coupon" to add batch
                    discounts.
                  </Text>
                </View>
              ) : (
                coupons.map((cp) => (
                  <View
                    key={cp.id}
                    className="mb-2 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-3.5"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-xs font-extrabold text-brand-ink">
                        {cp.code} • {cp.discount_percent}% OFF
                      </Text>
                      <Text className="mt-0.5 text-[10px] text-brand-muted">
                        Used: {cp.used_count}/{cp.max_uses} • Max Cap: ₹
                        {cp.max_discount_amount}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1.5">
                      <Pressable
                        onPress={() => handleToggleCoupon(cp)}
                        className={`rounded-xl px-2.5 py-1.5 ${
                          cp.is_active ? 'bg-emerald-50' : 'bg-slate-100'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-extrabold uppercase ${
                            cp.is_active
                              ? 'text-brand-success'
                              : 'text-brand-muted'
                          }`}
                        >
                          {cp.is_active ? 'Active' : 'Paused'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleDeleteCoupon(cp)}
                        className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                      >
                        <Trash2 color="#D9232D" size={14} />
                      </Pressable>
                    </View>
                  </View>
                ))
              )}

              {/* Scalable Paginated User Directory */}
              <View className="mb-2.5 mt-4 flex-row items-center gap-1.5">
                <Users color="#D9232D" size={16} />
                <Text className="text-base font-extrabold text-brand-ink">
                  User Directory
                </Text>
              </View>

              <View className="mb-2.5 flex-row items-center rounded-2xl border border-brand-border bg-white px-3.5">
                <Search color="#64748B" size={15} />
                <TextInput
                  className="ml-2 flex-1 py-2.5 text-xs font-medium text-brand-ink"
                  placeholder="Search name or email..."
                  placeholderTextColor="#94A3B8"
                  value={userSearch}
                  onChangeText={(val) => {
                    setUserSearch(val);
                    setUserPage(1);
                    loadAdminUsersPage(1, userFilter, val);
                  }}
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mb-3"
                contentContainerStyle={{ gap: 8 }}
              >
                {(
                  [
                    { id: 'all', label: 'All Users' },
                    { id: 'student', label: 'Students' },
                    { id: 'teacher', label: 'Teachers' },
                    { id: 'admin', label: 'Admins' },
                  ] as const
                ).map((chip) => (
                  <Pressable
                    key={chip.id}
                    onPress={() => {
                      setUserFilter(chip.id);
                      setUserPage(1);
                      loadAdminUsersPage(1, chip.id, userSearch);
                    }}
                    className={`rounded-full px-3.5 py-1.5 ${
                      userFilter === chip.id
                        ? 'bg-brand-crimson'
                        : 'border border-brand-border bg-white'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        userFilter === chip.id ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              {adminUsers.length === 0 ? (
                <View className="rounded-2xl border border-brand-border bg-white p-4">
                  <Text className="text-xs text-brand-muted">
                    No users matched this filter.
                  </Text>
                </View>
              ) : (
                <>
                  {adminUsers.map((u) => (
                    <View
                      key={u.id}
                      className="mb-2.5 rounded-2xl border border-brand-border bg-white p-3.5"
                    >
                      <View className="flex-row items-center justify-between">
                        <View className="flex-1 pr-2">
                          <Text className="text-sm font-extrabold text-brand-ink">
                            {u.full_name || 'Registered User'}
                          </Text>
                          <Text className="text-xs text-brand-muted">
                            {u.email}
                          </Text>
                        </View>
                        {updatingUserId === u.id ? (
                          <ActivityIndicator size="small" color="#D9232D" />
                        ) : null}
                      </View>
                      <View className="mt-2.5 flex-row gap-1.5">
                        {(['student', 'teacher', 'admin'] as const).map((r) => {
                          const active = u.role === r;
                          return (
                            <Pressable
                              key={r}
                              disabled={updatingUserId === u.id}
                              onPress={() => handleAdminChangeUserRole(u, r)}
                              className={`flex-1 items-center rounded-xl py-1.5 ${
                                active ? 'bg-brand-crimson' : 'bg-slate-100'
                              }`}
                            >
                              <Text
                                className={`text-[10px] font-extrabold uppercase ${
                                  active ? 'text-white' : 'text-brand-ink'
                                }`}
                              >
                                {r}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ))}

                  {hasMoreUsers ? (
                    <Pressable
                      onPress={() => {
                        const nextPage = userPage + 1;
                        setUserPage(nextPage);
                        loadAdminUsersPage(nextPage, userFilter, userSearch);
                      }}
                      className="mt-1 items-center rounded-2xl border border-brand-border bg-white py-3"
                    >
                      <Text className="text-xs font-extrabold text-brand-crimson">
                        Load More Users
                      </Text>
                    </Pressable>
                  ) : null}
                </>
              )}
            </>
          )}
        </ScrollView>

        {/* Admin Create / Edit Batch Modal */}
        <Modal
          visible={batchModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setBatchModalOpen(false)}
        >
          <View className="flex-1 justify-end bg-black/55">
            <ScrollView
              className="max-h-[85%] rounded-t-3xl bg-white p-5"
              keyboardShouldPersistTaps="handled"
            >
              <View className="mb-4 flex-row items-center justify-between border-b border-brand-border pb-3">
                <Text className="text-base font-extrabold text-brand-ink">
                  {editingCourseId
                    ? 'Edit Batch & Teacher'
                    : 'Create & Assign Batch'}
                </Text>
                <Pressable
                  onPress={() => setBatchModalOpen(false)}
                  className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                >
                  <X color="#0F172A" size={16} />
                </Pressable>
              </View>

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Batch Title
              </Text>
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Batch name"
                placeholderTextColor="#94A3B8"
                value={batchTitle}
                onChangeText={setBatchTitle}
              />

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Description
              </Text>
              <TextInput
                className="mb-3 h-20 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Syllabus & highlights"
                placeholderTextColor="#94A3B8"
                multiline
                textAlignVertical="top"
                value={batchDesc}
                onChangeText={setBatchDesc}
              />

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Fee (INR ₹)
              </Text>
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-bold text-brand-ink"
                keyboardType="numeric"
                value={batchPrice}
                onChangeText={setBatchPrice}
              />

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Assign Faculty / Teacher
              </Text>
              {teachersList.length === 0 ? (
                <Text className="mb-3 text-xs text-brand-crimson">
                  No users with role "teacher" found yet. Promote a user to
                  Teacher in User Directory first (or select yourself below).
                </Text>
              ) : null}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mb-3"
                contentContainerStyle={{ gap: 8 }}
              >
                {teachersList.map((t) => {
                  const selected = assignedTeacherId === t.id;
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => setAssignedTeacherId(t.id)}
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
                        {t.full_name || t.email}
                      </Text>
                    </Pressable>
                  );
                })}
                {profile && !teachersList.some((t) => t.id === profile.id) ? (
                  <Pressable
                    onPress={() => setAssignedTeacherId(profile.id)}
                    className={`rounded-xl border px-3.5 py-2 ${
                      assignedTeacherId === profile.id
                        ? 'border-brand-crimson bg-red-50'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {profile.full_name || 'Admin'} (Self)
                    </Text>
                  </Pressable>
                ) : null}
              </ScrollView>

              <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
                <Text className="text-sm font-bold text-brand-ink">
                  Publish on Marketplace
                </Text>
                <Switch
                  value={batchPublished}
                  onValueChange={setBatchPublished}
                  trackColor={{ false: '#CBD5E1', true: '#D9232D' }}
                />
              </View>

              <Pressable
                disabled={savingBatch}
                onPress={handleAdminSaveBatch}
                className="mb-6 items-center justify-center rounded-2xl bg-brand-crimson py-4"
              >
                {savingBatch ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                    {editingCourseId ? 'Save Batch' : 'Create & Assign Batch'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </Modal>

        {/* Admin Multi-Teacher Subject Faculty Modal */}
        <Modal
          visible={Boolean(facultyModalCourse)}
          transparent
          animationType="slide"
          onRequestClose={() => setFacultyModalCourse(null)}
        >
          <View className="flex-1 justify-end bg-black/55">
            <ScrollView
              className="max-h-[82%] rounded-t-3xl bg-white p-5"
              keyboardShouldPersistTaps="handled"
            >
              <View className="mb-4 flex-row items-center justify-between border-b border-brand-border pb-3">
                <View className="flex-1 pr-2">
                  <Text className="text-base font-extrabold text-brand-ink">
                    Subject Faculty Team
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="text-xs font-medium text-brand-muted"
                  >
                    {facultyModalCourse?.title}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setFacultyModalCourse(null)}
                  className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                >
                  <X color="#0F172A" size={16} />
                </Pressable>
              </View>

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Subject Name (e.g. Maths, Reasoning, GS)
              </Text>
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Mathematics"
                placeholderTextColor="#94A3B8"
                value={facultySubject}
                onChangeText={setFacultySubject}
              />

              <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                Pick Teacher
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mb-3"
                contentContainerStyle={{ gap: 8 }}
              >
                {teachersList.map((t) => {
                  const selected = facultyTeacherId === t.id;
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => setFacultyTeacherId(t.id)}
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
                        {t.full_name || t.email}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable
                disabled={savingFaculty}
                onPress={handleAddCoTeacher}
                className="mb-5 items-center rounded-2xl bg-brand-crimson py-3.5"
              >
                {savingFaculty ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase text-white">
                    + Assign Faculty to Batch
                  </Text>
                )}
              </Pressable>

              <Text className="mb-2 text-xs font-extrabold uppercase text-brand-muted">
                Assigned Co-Teachers ({batchFaculty.length})
              </Text>
              {batchFaculty.map((ct) => (
                <View
                  key={ct.id}
                  className="mb-2 flex-row items-center justify-between rounded-2xl border border-brand-border bg-slate-50 p-3"
                >
                  <View>
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {ct.teacher?.full_name || ct.teacher?.email || 'Teacher'}
                    </Text>
                    <Text className="text-[10px] font-bold text-brand-crimson">
                      Subject: {ct.subject_name}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleRemoveCoTeacher(ct.id)}
                    className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                  >
                    <Trash2 color="#D9232D" size={14} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        </Modal>

        {/* Admin Create Promo Coupon Modal */}
        <Modal
          visible={couponModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setCouponModalOpen(false)}
        >
          <View className="flex-1 justify-end bg-black/55">
            <View className="rounded-t-3xl bg-white p-5">
              <View className="mb-4 flex-row items-center justify-between border-b border-brand-border pb-3">
                <Text className="text-base font-extrabold text-brand-ink">
                  Create Promo Coupon
                </Text>
                <Pressable
                  onPress={() => setCouponModalOpen(false)}
                  className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                >
                  <X color="#0F172A" size={16} />
                </Pressable>
              </View>

              <Text className="mb-1 text-xs font-bold uppercase text-brand-muted">
                Coupon Code
              </Text>
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-extrabold uppercase text-brand-ink"
                placeholder="e.g. LAUNCH20"
                placeholderTextColor="#94A3B8"
                autoCapitalize="characters"
                value={newCouponCode}
                onChangeText={setNewCouponCode}
              />

              <View className="mb-4 flex-row gap-2">
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    Discount %
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={newCouponPercent}
                    onChangeText={setNewCouponPercent}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    Max ₹ Off (0=No Cap)
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={newCouponMaxDiscount}
                    onChangeText={setNewCouponMaxDiscount}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[10px] font-bold uppercase text-brand-muted">
                    Max Uses
                  </Text>
                  <TextInput
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-bold text-brand-ink"
                    keyboardType="numeric"
                    value={newCouponMaxUses}
                    onChangeText={setNewCouponMaxUses}
                  />
                </View>
              </View>

              <Pressable
                disabled={savingCoupon}
                onPress={handleCreateCoupon}
                className="mb-2 items-center rounded-2xl bg-brand-crimson py-4"
              >
                {savingCoupon ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                    Create Active Coupon
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  // ============================================================================
  // 2. TEACHER DASHBOARD (Assigned Batches Only — No Course Creation/Deletion)
  // ============================================================================
  if (role === 'teacher') {
    return (
      <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
        <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
          <View className="flex-row items-center gap-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-brand-crimson">
              <UserCheck color="#FFFFFF" size={20} />
            </View>
            <View>
              <Text className="text-lg font-extrabold text-brand-ink">
                Faculty Studio
              </Text>
              <Text className="text-[11px] font-semibold text-brand-muted">
                {profile?.full_name
                  ? `Welcome, ${profile.full_name}`
                  : 'Assigned Batches & Live Classes'}
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-2">
            <BellButton />
            <Pressable
              onPress={() => router.push('/studio')}
              className="rounded-xl bg-brand-indigo px-3 py-2"
            >
              <Text className="text-xs font-extrabold text-white">Studio</Text>
            </Pressable>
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
                loadDashboardData();
              }}
              tintColor="#D9232D"
            />
          }
        >
          {/* Teacher Live Metrics */}
          <View className="mb-4 flex-row gap-2.5">
            <View className="flex-1 rounded-2xl border border-brand-border bg-white p-3.5">
              <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                Assigned
              </Text>
              <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                {teacherStats.courses}
              </Text>
            </View>
            <View className="flex-1 rounded-2xl border border-brand-border bg-white p-3.5">
              <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                Live Classes
              </Text>
              <Text className="mt-1 text-xl font-extrabold text-brand-crimson">
                {teacherStats.sessions}
              </Text>
            </View>
            <View className="flex-1 rounded-2xl border border-brand-border bg-white p-3.5">
              <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                Students
              </Text>
              <Text className="mt-1 text-xl font-extrabold text-brand-indigo">
                {teacherStats.students}
              </Text>
            </View>
          </View>

          {/* Teacher Quick Actions (No Create Batch) */}
          <View className="mb-2.5 flex-row gap-2.5">
            <Pressable
              onPress={() =>
                router.push({ pathname: '/studio', params: { tab: 'live' } })
              }
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3.5"
            >
              <Radio color="#FFFFFF" size={18} />
              <Text className="text-xs font-extrabold text-white">
                Schedule / Go Live
              </Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({ pathname: '/studio', params: { tab: 'vod' } })
              }
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-indigo py-3.5"
            >
              <Video color="#FFFFFF" size={18} />
              <Text className="text-xs font-extrabold text-white">
                Upload VOD / PDF
              </Text>
            </Pressable>
          </View>

          <View className="mb-5 flex-row gap-2.5">
            <Pressable
              onPress={() =>
                router.push({ pathname: '/studio', params: { tab: 'tests' } })
              }
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-brand-border bg-white py-3"
            >
              <ClipboardCheck color="#D9232D" size={16} />
              <Text className="text-xs font-extrabold text-brand-ink">
                Mock Tests Builder
              </Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push({ pathname: '/studio', params: { tab: 'notices' } })
              }
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-brand-border bg-white py-3"
            >
              <Bell color="#1E293B" size={16} />
              <Text className="text-xs font-extrabold text-brand-ink">
                Notices & Doubts
              </Text>
            </Pressable>
          </View>

          {/* Live Class Launcher & Attendance */}
          {liveSessions.length > 0 ? (
            <View className="mb-5">
              <Text className="mb-2.5 text-base font-extrabold text-brand-ink">
                Your Live Sessions
              </Text>
              {liveSessions.slice(0, 4).map((session) => {
                const busy = busySessionId === session.id;
                return (
                  <View
                    key={session.id}
                    className="mb-2.5 rounded-2xl border border-brand-border bg-white p-3.5"
                  >
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-sm font-extrabold text-brand-ink">
                          {session.title}
                        </Text>
                        <Text className="mt-0.5 text-[11px] font-semibold text-brand-muted">
                          {session.course?.title ?? 'Batch'} •{' '}
                          {session.status.toUpperCase()}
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

                    {session.status !== 'ended' ? (
                      <View className="mt-3 flex-row gap-2">
                        <Pressable
                          disabled={busy}
                          onPress={() => handleLaunchTeacherLive(session)}
                          className="flex-1 items-center rounded-xl bg-brand-crimson py-2.5"
                        >
                          {busy ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text className="text-xs font-extrabold text-white">
                              {session.status === 'live'
                                ? 'Enter Live Room'
                                : 'Go Live Now'}
                            </Text>
                          )}
                        </Pressable>

                        {session.status === 'live' ? (
                          <Pressable
                            disabled={busy}
                            onPress={() => handleEndTeacherLive(session)}
                            className="flex-row items-center justify-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2.5"
                          >
                            <StopCircle color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              End
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Assigned Batches */}
          <Text className="mb-2.5 text-base font-extrabold text-brand-ink">
            Batches Assigned to You ({courses.length})
          </Text>

          {loading ? (
            <View className="items-center py-10">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : courses.length === 0 ? (
            <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
              <BookOpen color="#94A3B8" size={32} />
              <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
                No Assigned Batches Yet
              </Text>
              <Text className="mt-1 text-center text-xs text-brand-muted">
                Once the Admin assigns you to a batch, it will appear here so
                you can start live classes and upload lectures.
              </Text>
            </View>
          ) : (
            courses.map((course) => {
              const studentCount = courseStudentCounts[course.id] ?? 0;
              return (
                <View
                  key={course.id}
                  className="mb-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-2">
                      <Text className="text-base font-extrabold text-brand-ink">
                        {course.title}
                      </Text>
                      <Text className="mt-1 text-xs font-semibold text-brand-muted">
                        {studentCount}{' '}
                        {studentCount === 1 ? 'Student' : 'Students'} Enrolled •{' '}
                        {course.is_published ? 'Live on Store' : 'Draft'}
                      </Text>
                    </View>
                  </View>

                  <View className="mt-3 flex-row gap-2 border-t border-slate-100 pt-3">
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/studio',
                          params: { tab: 'live', courseId: course.id },
                        })
                      }
                      className="flex-1 items-center rounded-xl bg-brand-crimson py-2.5"
                    >
                      <Text className="text-xs font-extrabold text-white">
                        Live Class
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/studio',
                          params: { tab: 'vod', courseId: course.id },
                        })
                      }
                      className="flex-1 items-center rounded-xl bg-brand-indigo py-2.5"
                    >
                      <Text className="text-xs font-extrabold text-white">
                        Upload Lecture
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* Teacher Attendance Modal */}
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
                    Session Attendance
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
                    No attendance recorded yet.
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
      </SafeAreaView>
    );
  }

  // ============================================================================
  // 3. STUDENT MARKETPLACE (Clean Distraction-Free Interface)
  // ============================================================================
  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="border-b border-brand-border bg-white px-4 py-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2.5">
            <Image
              source={require('@/assets/icon.png')}
              className="h-9 w-9 rounded-xl"
              resizeMode="cover"
            />
            <View>
              <Text className="text-lg font-extrabold tracking-tight text-brand-ink">
                TechStood
              </Text>
              <Text className="text-[10px] font-bold uppercase tracking-wider text-brand-muted">
                {profile?.full_name
                  ? `Namaste, ${profile.full_name.split(' ')[0]}`
                  : 'LIVE BATCHES • DAILY STUDY'}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center gap-2">
            <View className="flex-row items-center gap-1 rounded-full bg-red-50 px-2.5 py-1.5">
              <Radio color="#D9232D" size={13} />
              <Text className="text-[11px] font-extrabold text-brand-crimson">
                {liveNowSessions.length} LIVE
              </Text>
            </View>
            <BellButton />
          </View>
        </View>

        <View className="mt-3 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
          <Search color="#64748B" size={16} />
          <TextInput
            className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
            placeholder="Search batches, exams, teachers..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-3"
          contentContainerStyle={{ gap: 8 }}
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'free', label: 'Free' },
              { id: 'paid', label: 'Paid' },
              { id: 'enrolled', label: 'Enrolled' },
            ] as const
          ).map((chip) => {
            const active = activeFilter === chip.id;
            return (
              <Pressable
                key={chip.id}
                onPress={() => setActiveFilter(chip.id)}
                className={`rounded-full px-3.5 py-1.5 ${
                  active
                    ? 'bg-brand-crimson'
                    : 'border border-brand-border bg-white'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    active ? 'text-white' : 'text-brand-ink'
                  }`}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadDashboardData();
            }}
            tintColor="#D9232D"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {liveSessions.length > 0 ? (
          <View className="mb-5">
            <View className="mb-2.5 flex-row items-center justify-between">
              <View className="flex-row items-center gap-1.5">
                <Radio color="#D9232D" size={16} />
                <Text className="text-base font-extrabold text-brand-ink">
                  Live & Upcoming Classes
                </Text>
              </View>
              <Text className="text-xs font-bold text-brand-crimson">
                {liveNowSessions.length > 0 ? 'Streaming Now' : 'Scheduled'}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12 }}
            >
              {liveSessions.map((session) => {
                const isLive = session.status === 'live';
                const canEnter = enrolledIds.has(session.course_id);
                return (
                  <Pressable
                    key={session.id}
                    onPress={() => {
                      if (canEnter) {
                        router.push(`/classroom/${session.id}`);
                      } else {
                        router.push(`/course/${session.course_id}`);
                      }
                    }}
                    className="w-72 rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm"
                  >
                    <View className="flex-row items-center justify-between">
                      <View
                        className={`rounded-full px-2.5 py-0.5 ${
                          isLive ? 'bg-brand-crimson' : 'bg-amber-100'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-extrabold uppercase ${
                            isLive ? 'text-white' : 'text-amber-800'
                          }`}
                        >
                          {isLive ? '● LIVE NOW' : 'UPCOMING'}
                        </Text>
                      </View>
                      <Text className="text-[11px] font-semibold text-brand-muted">
                        {new Date(session.scheduled_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    <Text
                      numberOfLines={2}
                      className="mt-2 text-sm font-extrabold text-brand-ink"
                    >
                      {session.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      className="mt-1 text-xs font-medium text-brand-muted"
                    >
                      {session.course?.title ?? 'Batch Class'}
                    </Text>

                    <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-2.5">
                      <Text className="text-xs font-extrabold text-brand-crimson">
                        {canEnter ? 'Join Live →' : 'Enroll to Join →'}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        <View className="mb-3 flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5">
            <Sparkles color="#D9232D" size={16} />
            <Text className="text-base font-extrabold text-brand-ink">
              Featured Batches
            </Text>
          </View>
          <Text className="text-xs font-bold text-brand-muted">
            {filteredStudentCourses.length} batches
          </Text>
        </View>

        {loading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : filteredStudentCourses.length === 0 ? (
          <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
            <BookOpen color="#94A3B8" size={32} />
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              No Batches Found
            </Text>
            <Text className="mt-1 text-center text-xs text-brand-muted">
              New live and recorded batches will appear here as soon as they are
              published.
            </Text>
          </View>
        ) : (
          filteredStudentCourses.map((course) => {
            const isEnrolled = enrolledIds.has(course.id);
            const isFree = Number(course.price) === 0;
            const totalLessons = lessonCounts[course.id] ?? 0;
            return (
              <Pressable
                key={course.id}
                onPress={() => router.push(`/course/${course.id}`)}
                className="mb-4 overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm"
              >
                <View className="h-40 w-full bg-brand-indigo">
                  {course.thumbnail_url ? (
                    <Image
                      source={{ uri: course.thumbnail_url }}
                      className="h-full w-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="flex-1 justify-between bg-brand-indigo p-4">
                      <View className="self-start rounded-full bg-brand-saffron px-2.5 py-1">
                        <Text className="text-[10px] font-extrabold uppercase text-brand-ink">
                          {isFree ? 'FREE BATCH' : 'LIVE + VOD'}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        className="text-xl font-extrabold text-white"
                      >
                        {course.title}
                      </Text>
                    </View>
                  )}

                  {isEnrolled ? (
                    <View className="absolute right-3 top-3 flex-row items-center gap-1 rounded-full bg-brand-success px-2.5 py-1">
                      <CheckCircle2 color="#FFFFFF" size={12} />
                      <Text className="text-[10px] font-extrabold uppercase text-white">
                        ENROLLED
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View className="p-4">
                  <Text
                    numberOfLines={2}
                    className="text-lg font-extrabold text-brand-ink"
                  >
                    {course.title}
                  </Text>
                  {course.description ? (
                    <Text
                      numberOfLines={2}
                      className="mt-1 text-xs leading-5 text-brand-muted"
                    >
                      {course.description}
                    </Text>
                  ) : null}

                  <View className="mt-3 flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5">
                      <UserCheck color="#64748B" size={14} />
                      <Text className="text-xs font-semibold text-slate-700">
                        {course.teacher?.full_name || 'Educator'}
                      </Text>
                    </View>
                    <Text className="text-xs font-bold text-brand-muted">
                      {totalLessons} {totalLessons === 1 ? 'Lesson' : 'Lessons'}
                    </Text>
                  </View>

                  <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-3">
                    <View>
                      <Text className="text-[10px] font-bold uppercase text-brand-muted">
                        Batch Fee
                      </Text>
                      <Text className="text-xl font-extrabold text-brand-ink">
                        {isFree
                          ? 'FREE'
                          : `₹${Number(course.price).toLocaleString('en-IN')}`}
                      </Text>
                    </View>

                    <View
                      className={`rounded-xl px-4 py-2.5 ${
                        isEnrolled ? 'bg-brand-indigo' : 'bg-brand-crimson'
                      }`}
                    >
                      <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                        {isEnrolled ? 'Start Learning' : 'View & Enroll'}
                      </Text>
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
