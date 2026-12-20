import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  Gift,
  Globe,
  Image as ImageIcon,
  Layers,
  Mail,
  MessageCircle,
  Play,
  PlusCircle,
  Radio,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  StopCircle,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
  Youtube,
} from 'lucide-react-native';
import { ContinueWatchingBar } from '@/components/ContinueWatchingBar';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { api } from '@/lib/api';
import { readFastCache, writeFastCache } from '@/lib/fastCache';
import {
  dismissWatchProgress,
  getLatestIncompleteWatch,
  type WatchProgressItem,
} from '@/lib/watchProgress';
import {
  encodeCourseMetadataDescription,
  extractCourseMetadata,
  type CourseSubjectItem,
} from '@/lib/courseSubjects';
import {
  VALIDITY_PRESETS,
  extractValidityFromCourse,
  formatValidityLabel,
  getEnrollmentValidityInfo,
} from '@/lib/courseValidity';
import { extractTestMetadata, getTestCategoryMeta } from '@/lib/testConfig';
import { uploadImageAssetToBucket } from '@/lib/storageUpload';
import { supabase } from '@/lib/supabase';
import { openSafeExternalUrl } from '@/lib/urlSafety';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  AppSettings,
  Coupon,
  Course,
  CourseTeacher,
  HomeBanner,
  LiveSession,
  MockTest,
  Profile,
  RecordedLesson,
  SessionAttendance,
  UserRole,
} from '@/types';

type FilterChip = 'all' | 'free' | 'paid' | 'enrolled';
type AdminUserFilter = 'all' | 'student' | 'teacher' | 'admin';
type AdminTab =
  | 'overview'
  | 'classes'
  | 'banners'
  | 'users'
  | 'coupons'
  | 'site';

interface AdminHydratedSession extends LiveSession {
  courseTitle?: string;
  subjectName?: string;
  assignedTeacherId?: string | null;
  assignedTeacherName?: string;
}

interface AdminHydratedLesson extends RecordedLesson {
  courseTitle?: string;
}

const USERS_PAGE_SIZE = 20;

export default function HomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const profile = useAuthStore((s) => s.profile);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );

  const role: UserRole = profile?.role ?? 'student';

  const [courses, setCourses] = useState<Course[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [homeBanners, setHomeBanners] = useState<HomeBanner[]>([]);
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [schemaMissingMsg, setSchemaMissingMsg] = useState<string | null>(null);

  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set());
  const [latestEnrollment, setLatestEnrollment] = useState<{
    course_id: string;
    enrolled_at: string;
    expires_at?: string | null;
  } | null>(null);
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
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [togglingCourseId, setTogglingCourseId] = useState<string | null>(null);

  // Admin Create/Edit Batch Modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [batchTitle, setBatchTitle] = useState('');
  const [batchDesc, setBatchDesc] = useState('');
  const [batchPrice, setBatchPrice] = useState('0');
  const [batchValidityDays, setBatchValidityDays] = useState('365');
  const [batchThumb, setBatchThumb] = useState('');
  const [assignedTeacherId, setAssignedTeacherId] = useState('');
  const [batchPublished, setBatchPublished] = useState(true);
  const [batchSubjects, setBatchSubjects] = useState<CourseSubjectItem[]>([]);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectTopics, setNewSubjectTopics] = useState('');
  const [newSubjectTeacherId, setNewSubjectTeacherId] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  // Admin Classes Management State
  const [adminLiveClasses, setAdminLiveClasses] = useState<
    AdminHydratedSession[]
  >([]);
  const [adminRecordedClasses, setAdminRecordedClasses] = useState<
    AdminHydratedLesson[]
  >([]);
  const [loadingAdminClasses, setLoadingAdminClasses] = useState(false);
  const [classCourseId, setClassCourseId] = useState('');
  const [classTitle, setClassTitle] = useState('');
  const [classSubject, setClassSubject] = useState('');
  const [classTeacherId, setClassTeacherId] = useState('');
  const [classProvider, setClassProvider] = useState<'livekit' | 'youtube'>(
    'livekit',
  );
  const [classYoutubeId, setClassYoutubeId] = useState('');
  const [savingAdminClass, setSavingAdminClass] = useState(false);
  const [busyAdminClassId, setBusyAdminClassId] = useState<string | null>(null);

  // Student Popular / Featured Tests
  const [featuredTests, setFeaturedTests] = useState<MockTest[]>([]);
  const [resumeItem, setResumeItem] = useState<WatchProgressItem | null>(null);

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

  // Admin Console Section Tabs + Banners + Site Settings State
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerImageUrl, setBannerImageUrl] = useState('');
  const [bannerBadge, setBannerBadge] = useState('Featured');
  const [bannerCourseId, setBannerCourseId] = useState('');
  const [bannerActionUrl, setBannerActionUrl] = useState('');
  const [uploadingBannerImg, setUploadingBannerImg] = useState(false);
  const [savingBanner, setSavingBanner] = useState(false);

  const [sitePlatformName, setSitePlatformName] = useState('TechStood');
  const [siteTagline, setSiteTagline] = useState('');
  const [siteEmail, setSiteEmail] = useState('');
  const [siteWhatsapp, setSiteWhatsapp] = useState('');
  const [siteTelegram, setSiteTelegram] = useState('');
  const [siteYoutube, setSiteYoutube] = useState('');
  const [siteInstagram, setSiteInstagram] = useState('');
  const [siteWebsite, setSiteWebsite] = useState('');
  const [siteApkUrl, setSiteApkUrl] = useState('');
  const [sitePrivacy, setSitePrivacy] = useState('');
  const [siteTerms, setSiteTerms] = useState('');
  const [savingSiteSettings, setSavingSiteSettings] = useState(false);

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
          bannersRes,
          settingsRes,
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
              '*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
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
          supabase
            .from('home_banners')
            .select('*')
            .order('order_index', { ascending: true })
            .order('created_at', { ascending: false }),
          supabase
            .from('app_settings')
            .select('*')
            .eq('id', 'default')
            .maybeSingle<AppSettings>(),
        ]);

        const missingErrors = [
          couponsRes.error?.message,
          bannersRes.error?.message,
          settingsRes.error?.message,
        ].filter((msg): msg is string => Boolean(msg && msg.includes('schema cache')));
        setSchemaMissingMsg(
          missingErrors.length > 0
            ? 'Database tables are missing or outdated. Run supabase/setup_all.sql in your Supabase SQL Editor to enable Banners, Site Links, Coupons, Tests, and Stealth YouTube.'
            : null,
        );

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

        const loadedSettings = settingsRes.data ?? null;
        setAppSettings(loadedSettings);
        if (loadedSettings) {
          setSitePlatformName(loadedSettings.platform_name || 'TechStood');
          setSiteTagline(loadedSettings.tagline ?? '');
          setSiteEmail(loadedSettings.support_email ?? '');
          setSiteWhatsapp(loadedSettings.whatsapp_url ?? '');
          setSiteTelegram(loadedSettings.telegram_url ?? '');
          setSiteYoutube(loadedSettings.youtube_url ?? '');
          setSiteInstagram(loadedSettings.instagram_url ?? '');
          setSiteWebsite(loadedSettings.website_url ?? '');
          setSiteApkUrl(loadedSettings.android_apk_url ?? '');
          setSitePrivacy(loadedSettings.privacy_policy ?? '');
          setSiteTerms(loadedSettings.terms_of_service ?? '');
        }

        setHomeBanners((bannersRes.data as HomeBanner[]) ?? []);
        setTeachersList(teachers);
        setCourses(courseList);
        setCoupons((couponsRes.data as Coupon[]) ?? []);
        if (!classCourseId && courseList[0]?.id) {
          setClassCourseId(courseList[0].id);
        }
        if (!classTeacherId && teachers[0]?.id) {
          setClassTeacherId(teachers[0].id);
        }
        api
          .get<{
            liveSessions: AdminHydratedSession[];
            recordedLessons: AdminHydratedLesson[];
          }>('/api/admin/classes')
          .then((res) => {
            setAdminLiveClasses(res.liveSessions ?? []);
            setAdminRecordedClasses(res.recordedLessons ?? []);
          })
          .catch(() => undefined);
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

      // Default: Student marketplace (stale-while-revalidate for instant post-login load)
      const studentCacheKey = `techstood_student_home_v1:${profile?.id || 'anon'}`;
      const cachedHome = await readFastCache<{
        courses: Course[];
        featuredTests: MockTest[];
        banners: HomeBanner[];
        enrolledIds: string[];
        latestEnrollment?: {
          course_id: string;
          enrolled_at: string;
          expires_at?: string | null;
        } | null;
      }>(studentCacheKey);
      if (cachedHome) {
        setCourses(cachedHome.courses);
        setFeaturedTests(cachedHome.featuredTests);
        setHomeBanners(cachedHome.banners);
        setEnrolledIds(new Set(cachedHome.enrolledIds));
        if (cachedHome.latestEnrollment !== undefined) {
          setLatestEnrollment(cachedHome.latestEnrollment);
        }
        setLoading(false);
      }

      const [
        coursesRes,
        sessionsRes,
        enrollmentsRes,
        countsRes,
        bannersRes,
        settingsRes,
        testsRes,
        latestResume,
      ] = await Promise.all([
        supabase
          .from('courses')
          .select(
            '*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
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
              .select('course_id, enrolled_at, expires_at')
              .eq('user_id', profile.id)
              .eq('status', 'active')
              .order('enrolled_at', { ascending: false })
          : Promise.resolve({
              data: [] as Array<{
                course_id: string;
                enrolled_at: string;
                expires_at?: string | null;
              }>,
            }),
        api
          .get<{ lessonCounts: Record<string, number> }>(
            '/api/videos/course-counts',
          )
          .catch(() => ({ lessonCounts: {} })),
        supabase
          .from('home_banners')
          .select('*')
          .eq('is_active', true)
          .order('order_index', { ascending: true })
          .order('created_at', { ascending: false }),
        supabase
          .from('app_settings')
          .select('*')
          .eq('id', 'default')
          .maybeSingle<AppSettings>(),
        supabase
          .from('mock_tests')
          .select('*')
          .eq('is_published', true)
          .order('created_at', { ascending: false })
          .limit(24),
        getLatestIncompleteWatch(profile?.id),
      ]);

      const nextCourses = (coursesRes.data as unknown as Course[]) ?? [];
      const nextBanners = (bannersRes.data as HomeBanner[]) ?? [];
      const enrollmentRows = enrollmentsRes.data ?? [];
      const nextEnrolledIds = enrollmentRows.map((row) => row.course_id);
      const nextLatestEnrollment = enrollmentRows[0] ?? null;
      setCourses(nextCourses);
      setLiveSessions((sessionsRes.data as unknown as LiveSession[]) ?? []);
      setHomeBanners(nextBanners);
      setAppSettings(settingsRes.data ?? null);
      const publishedTests = (testsRes.data as MockTest[]) ?? [];
      const prioritizedTests = [
        ...publishedTests.filter((t) => extractTestMetadata(t).isFeatured),
        ...publishedTests.filter((t) => !extractTestMetadata(t).isFeatured),
      ].slice(0, 8);
      setFeaturedTests(prioritizedTests);
      setResumeItem(latestResume);
      setEnrolledIds(new Set(nextEnrolledIds));
      setLatestEnrollment(nextLatestEnrollment);
      setLessonCounts(countsRes.lessonCounts ?? {});

      void writeFastCache(studentCacheKey, {
        courses: nextCourses,
        featuredTests: prioritizedTests,
        banners: nextBanners,
        enrolledIds: nextEnrolledIds,
        latestEnrollment: nextLatestEnrollment,
      });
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

  const handlePickBannerImage = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'image/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      setUploadingBannerImg(true);
      const url = await uploadImageAssetToBucket({
        bucket: 'banners',
        folder: 'home',
        asset: res.assets[0],
      });
      setBannerImageUrl(url);
      Alert.alert('Banner Photo Uploaded', 'Image URL attached automatically.');
    } catch (err) {
      Alert.alert(
        'Upload Failed',
        err instanceof Error
          ? err.message
          : 'Run setup_all.sql in Supabase so the banners bucket exists.',
      );
    } finally {
      setUploadingBannerImg(false);
    }
  };

  const handleSaveBanner = async () => {
    if (!bannerTitle.trim() || !bannerImageUrl.trim()) {
      Alert.alert(
        'Missing Fields',
        'Provide a Banner Title and upload or paste an Image URL.',
      );
      return;
    }
    setSavingBanner(true);
    try {
      const { error } = await supabase.from('home_banners').insert({
        title: bannerTitle.trim(),
        subtitle: bannerSubtitle.trim() || null,
        image_url: bannerImageUrl.trim(),
        badge_text: bannerBadge.trim() || 'Featured',
        course_id: bannerCourseId.trim() || null,
        action_url: bannerActionUrl.trim() || null,
        order_index: homeBanners.length + 1,
        is_active: true,
      });
      if (error) {
        Alert.alert('Banner Error', error.message);
        return;
      }
      setBannerTitle('');
      setBannerSubtitle('');
      setBannerImageUrl('');
      setBannerCourseId('');
      setBannerActionUrl('');
      await loadDashboardData();
      Alert.alert('Banner Published', 'Live immediately on Student Home.');
    } finally {
      setSavingBanner(false);
    }
  };

  const handleToggleBanner = async (banner: HomeBanner) => {
    const next = !banner.is_active;
    await supabase
      .from('home_banners')
      .update({ is_active: next })
      .eq('id', banner.id);
    setHomeBanners((prev) =>
      prev.map((b) => (b.id === banner.id ? { ...b, is_active: next } : b)),
    );
  };

  const handleDeleteBanner = async (banner: HomeBanner) => {
    await supabase.from('home_banners').delete().eq('id', banner.id);
    setHomeBanners((prev) => prev.filter((b) => b.id !== banner.id));
  };

  const handleSaveSiteSettings = async () => {
    setSavingSiteSettings(true);
    try {
      const { error } = await supabase.from('app_settings').upsert(
        {
          id: 'default',
          platform_name: sitePlatformName.trim() || 'TechStood',
          tagline: siteTagline.trim() || null,
          support_email: siteEmail.trim() || null,
          whatsapp_url: siteWhatsapp.trim() || null,
          telegram_url: siteTelegram.trim() || null,
          youtube_url: siteYoutube.trim() || null,
          instagram_url: siteInstagram.trim() || null,
          website_url: siteWebsite.trim() || null,
          android_apk_url: siteApkUrl.trim() || null,
          privacy_policy: sitePrivacy.trim() || undefined,
          terms_of_service: siteTerms.trim() || undefined,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
      if (error) {
        Alert.alert('Save Failed', error.message);
        return;
      }
      await loadDashboardData();
      Alert.alert(
        'Settings Saved',
        'Connect With Us links and Legal Policies updated across all apps.',
      );
    } finally {
      setSavingSiteSettings(false);
    }
  };

  // Admin Batch Modal Helpers
  const openCreateBatchModal = () => {
    setEditingCourseId(null);
    setBatchTitle('');
    setBatchDesc('');
    setBatchPrice('0');
    setBatchValidityDays('365');
    setBatchThumb('');
    setAssignedTeacherId(teachersList[0]?.id ?? profile?.id ?? '');
    setBatchPublished(true);
    setBatchSubjects([]);
    setNewSubjectName('');
    setNewSubjectTopics('');
    setNewSubjectTeacherId(teachersList[0]?.id ?? '');
    setBatchModalOpen(true);
  };

  const openEditBatchModal = (course: Course) => {
    const meta = extractCourseMetadata(course);
    setEditingCourseId(course.id);
    setBatchTitle(course.title);
    setBatchDesc(meta.cleanDescription);
    setBatchPrice(String(course.price));
    setBatchValidityDays(String(meta.validityDays));
    setBatchThumb(course.thumbnail_url ?? '');
    setAssignedTeacherId(course.teacher_id);
    setBatchPublished(course.is_published);
    setBatchSubjects(meta.subjects);
    setNewSubjectName('');
    setNewSubjectTopics('');
    setNewSubjectTeacherId(teachersList[0]?.id ?? '');
    setBatchModalOpen(true);
  };

  const handleAddSubjectToBatchDraft = () => {
    const name = newSubjectName.trim();
    if (!name) {
      Alert.alert('Subject Required', 'Enter a subject name (e.g. Polity, Physics, Maths).');
      return;
    }
    const topics = Array.from(
      new Set(
        newSubjectTopics
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );
    const chosenTeacher = teachersList.find((t) => t.id === newSubjectTeacherId);
    setBatchSubjects((prev) => {
      const existingIdx = prev.findIndex(
        (s) => s.name.toLowerCase() === name.toLowerCase(),
      );
      const existingItem = existingIdx >= 0 ? prev[existingIdx] : undefined;
      const nextItem: CourseSubjectItem = {
        id:
          existingItem?.id ||
          `sub-${Date.now()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name,
        topics: existingItem
          ? Array.from(new Set([...existingItem.topics, ...topics]))
          : topics,
        teacherId: chosenTeacher?.id ?? existingItem?.teacherId ?? null,
        teacherName:
          chosenTeacher?.full_name ??
          chosenTeacher?.email ??
          existingItem?.teacherName ??
          null,
      };
      if (existingIdx >= 0) {
        return prev.map((s, idx) => (idx === existingIdx ? nextItem : s));
      }
      return [...prev, nextItem];
    });
    setNewSubjectName('');
    setNewSubjectTopics('');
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
    const parsedValidity = Math.floor(Number(batchValidityDays || 0));
    if (Number.isNaN(parsedValidity) || parsedValidity < 0) {
      Alert.alert(
        'Invalid Validity',
        'Enter validity in days (0 for Lifetime, or 30, 180, 365...).',
      );
      return;
    }
    if (!assignedTeacherId) {
      Alert.alert(
        'Assign Teacher',
        'Promote at least one user to Teacher or select an instructor.',
      );
      return;
    }

    const existingCourse = editingCourseId
      ? courses.find((c) => c.id === editingCourseId)
      : undefined;
    const existingClassAssignments = existingCourse
      ? extractCourseMetadata(existingCourse).classAssignments
      : {};

    const cleanDesc = extractValidityFromCourse({
      description: batchDesc.trim(),
    }).cleanDescription;
    const encodedDesc = encodeCourseMetadataDescription({
      cleanDescription: cleanDesc,
      validityDays: parsedValidity,
      subjects: batchSubjects,
      classAssignments: existingClassAssignments,
    });

    setSavingBatch(true);
    try {
      const payload: Record<string, unknown> = {
        title: batchTitle.trim(),
        description: encodedDesc || null,
        price: numericPrice,
        validity_days: parsedValidity,
        subjects_json: batchSubjects,
        thumbnail_url: batchThumb.trim() || null,
        teacher_id: assignedTeacherId,
        is_published: batchPublished,
      };

      const runWrite = async (data: Record<string, unknown>) =>
        editingCourseId
          ? await supabase
              .from('courses')
              .update(data)
              .eq('id', editingCourseId)
              .select('id')
              .single<{ id: string }>()
          : await supabase
              .from('courses')
              .insert(data)
              .select('id')
              .single<{ id: string }>();

      let { data: savedRow, error } = await runWrite(payload);

      // Graceful fallback if validity_days / subjects_json columns aren't migrated yet
      if (
        error?.message?.includes('validity_days') ||
        error?.message?.includes('subjects_json') ||
        error?.message?.includes('schema cache')
      ) {
        const fallbackPayload = {
          title: batchTitle.trim(),
          description: encodedDesc,
          price: numericPrice,
          thumbnail_url: batchThumb.trim() || null,
          teacher_id: assignedTeacherId,
          is_published: batchPublished,
        };
        ({ data: savedRow, error } = await runWrite(fallbackPayload));
      }

      if (error) {
        Alert.alert(
          editingCourseId ? 'Update Failed' : 'Create Failed',
          error.message,
        );
        return;
      }

      const savedCourseId = editingCourseId ?? savedRow?.id;
      if (savedCourseId) {
        for (const sub of batchSubjects) {
          if (sub.teacherId && sub.teacherId !== assignedTeacherId) {
            await supabase.from('course_teachers').upsert(
              {
                course_id: savedCourseId,
                teacher_id: sub.teacherId,
                subject_name: sub.name,
              },
              { onConflict: 'course_id,teacher_id' },
            );
          }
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

      // Keep course subjects_json / description synced when Admin assigns a subject co-teacher
      const courseMeta = extractCourseMetadata(facultyModalCourse);
      const subjectLabel = facultySubject.trim();
      const matchedTeacher = teachersList.find((t) => t.id === facultyTeacherId);
      const existingSubIdx = courseMeta.subjects.findIndex(
        (s) => s.name.toLowerCase() === subjectLabel.toLowerCase(),
      );
      const nextSubjects = [...courseMeta.subjects];
      const existingSub =
        existingSubIdx >= 0 ? courseMeta.subjects[existingSubIdx] : undefined;
      if (existingSub && existingSubIdx >= 0) {
        nextSubjects[existingSubIdx] = {
          ...existingSub,
          teacherId: facultyTeacherId,
          teacherName: matchedTeacher?.full_name ?? matchedTeacher?.email ?? null,
        };
      } else {
        nextSubjects.push({
          id: `sub-${Date.now()}-${subjectLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: subjectLabel,
          topics: [],
          teacherId: facultyTeacherId,
          teacherName: matchedTeacher?.full_name ?? matchedTeacher?.email ?? null,
        });
      }
      await api
        .put(`/api/admin/courses/${facultyModalCourse.id}/subjects`, {
          subjects: nextSubjects,
        })
        .catch(() => undefined);

      await openFacultyModal(facultyModalCourse);
      await loadDashboardData();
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
    if (targetUser.id === profile?.id && nextRole !== 'admin') {
      Alert.alert(
        'Protected Account',
        'You cannot demote your own currently signed-in admin account.',
      );
      return;
    }
    setUpdatingUserId(targetUser.id);
    try {
      await api.post('/api/auth/admin/set-role', {
        userId: targetUser.id,
        role: nextRole,
      });
      await loadDashboardData();
    } catch (err) {
      Alert.alert(
        'Role Update Error',
        err instanceof Error ? err.message : 'Unable to update user role.',
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleAdminRemoveUser = (targetUser: Profile) => {
    if (targetUser.id === profile?.id) {
      Alert.alert(
        'Protected Account',
        'You cannot delete your own active admin account.',
      );
      return;
    }
    const runDelete = async () => {
      setDeletingUserId(targetUser.id);
      try {
        await api.delete(`/api/admin/users/${targetUser.id}`);
        await loadDashboardData();
        Alert.alert(
          'User Removed',
          `${targetUser.full_name || targetUser.email} was removed safely.`,
        );
      } catch (err) {
        Alert.alert(
          'Remove User Failed',
          err instanceof Error ? err.message : 'Unable to remove user.',
        );
      } finally {
        setDeletingUserId(null);
      }
    };

    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(
          `Remove ${targetUser.full_name || targetUser.email} (${targetUser.role})? Any batches owned by them will transfer to you.`,
        )
      ) {
        return;
      }
      void runDelete();
      return;
    }

    Alert.alert(
      'Remove User?',
      `Remove ${targetUser.full_name || targetUser.email} (${targetUser.role})? Any batches they own will safely transfer to your admin account.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void runDelete() },
      ],
    );
  };

  const refreshAdminClasses = useCallback(async () => {
    setLoadingAdminClasses(true);
    try {
      const res = await api.get<{
        liveSessions: AdminHydratedSession[];
        recordedLessons: AdminHydratedLesson[];
      }>('/api/admin/classes');
      setAdminLiveClasses(res.liveSessions ?? []);
      setAdminRecordedClasses(res.recordedLessons ?? []);
    } catch {
      // ignore
    } finally {
      setLoadingAdminClasses(false);
    }
  }, []);

  const handleCreateAdminLiveClass = async () => {
    const targetCourseId = classCourseId || courses[0]?.id;
    if (!targetCourseId || !classTitle.trim()) {
      Alert.alert(
        'Missing Class Info',
        'Select a batch and enter a class title.',
      );
      return;
    }
    setSavingAdminClass(true);
    try {
      await api.post('/api/admin/classes/live', {
        courseId: targetCourseId,
        title: classTitle.trim(),
        subjectName: classSubject.trim() || 'General',
        assignedTeacherId: classTeacherId || teachersList[0]?.id || profile?.id || null,
        streamProvider: classProvider,
        youtubeVideoId: classProvider === 'youtube' ? classYoutubeId.trim() : null,
        status: 'scheduled',
      });
      setClassTitle('');
      setClassYoutubeId('');
      await refreshAdminClasses();
      Alert.alert(
        'Class Assigned',
        'Live class scheduled and assigned to the selected subject teacher.',
      );
    } catch (err) {
      Alert.alert(
        'Create Class Error',
        err instanceof Error ? err.message : 'Unable to create live class.',
      );
    } finally {
      setSavingAdminClass(false);
    }
  };

  const handleReassignAdminClassTeacher = async (
    sessionId: string,
    newTeacherId: string,
  ) => {
    setBusyAdminClassId(sessionId);
    try {
      await api.patch(`/api/admin/classes/live/${sessionId}`, {
        assignedTeacherId: newTeacherId,
      });
      await refreshAdminClasses();
    } catch (err) {
      Alert.alert(
        'Reassign Failed',
        err instanceof Error ? err.message : 'Unable to reassign class.',
      );
    } finally {
      setBusyAdminClassId(null);
    }
  };

  const handleEndAdminLiveClass = async (sessionId: string) => {
    setBusyAdminClassId(sessionId);
    try {
      await api.patch(`/api/admin/classes/live/${sessionId}`, {
        status: 'ended',
      });
      await refreshAdminClasses();
    } catch (err) {
      Alert.alert(
        'End Class Error',
        err instanceof Error ? err.message : 'Unable to end live class.',
      );
    } finally {
      setBusyAdminClassId(null);
    }
  };

  const handleDeleteAdminLiveClass = (session: AdminHydratedSession) => {
    const runDelete = async () => {
      setBusyAdminClassId(session.id);
      try {
        await api.delete(`/api/admin/classes/live/${session.id}`);
        await refreshAdminClasses();
      } catch (err) {
        Alert.alert(
          'Delete Failed',
          err instanceof Error ? err.message : 'Unable to delete class.',
        );
      } finally {
        setBusyAdminClassId(null);
      }
    };
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(`Remove live class "${session.title}"?`)
      ) {
        return;
      }
      void runDelete();
      return;
    }
    Alert.alert('Remove Class?', `Delete "${session.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
    ]);
  };

  const handleDeleteAdminRecordedClass = (lesson: AdminHydratedLesson) => {
    const runDelete = async () => {
      setBusyAdminClassId(lesson.id);
      try {
        await api.delete(`/api/admin/classes/recorded/${lesson.id}`);
        await refreshAdminClasses();
      } catch (err) {
        Alert.alert(
          'Delete Failed',
          err instanceof Error ? err.message : 'Unable to remove lecture.',
        );
      } finally {
        setBusyAdminClassId(null);
      }
    };
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(`Remove recorded lecture "${lesson.title}"?`)
      ) {
        return;
      }
      void runDelete();
      return;
    }
    Alert.alert('Remove Lecture?', `Delete "${lesson.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
    ]);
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
    const runDelete = async () => {
      const { error } = await supabase
        .from('courses')
        .delete()
        .eq('id', course.id);
      if (error) {
        Alert.alert('Delete Error', error.message);
        return;
      }
      await loadDashboardData();
    };

    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(`Permanently delete "${course.title}"?`)
      ) {
        return;
      }
      void runDelete();
      return;
    }

    Alert.alert(
      'Delete Batch?',
      `Permanently delete "${course.title}" along with its live sessions and lessons?`,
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

  const handleLaunchTeacherLive = async (session: LiveSession) => {
    setBusySessionId(session.id);
    try {
      if (session.stream_provider === 'youtube') {
        const { error } = await supabase
          .from('live_sessions')
          .update({ status: 'live' })
          .eq('id', session.id);
        if (error) throw new Error(error.message);
      } else {
        await api.post('/api/livekit/rooms', { sessionId: session.id });
      }
      router.push(`/classroom/${session.id}`);
    } catch (err) {
      Alert.alert(
        'Live Room Error',
        err instanceof Error
          ? err.message
          : 'Could not start live room. Verify backend & LiveKit configuration.',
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
  // 1. ADMIN CONTROL PANEL (Super Admin / Institute Owner — Mobile & Desktop)
  // ============================================================================
  if (role === 'admin') {
    return (
      <ResponsiveShell
        title="Admin Panel"
        subtitle="Batches • Banners • Faculty • Site"
        rightSlot={
          <Pressable
            onPress={openCreateBatchModal}
            className="h-9 flex-row items-center gap-1 rounded-xl bg-brand-crimson px-2.5 active:opacity-90"
          >
            <PlusCircle color="#FFFFFF" size={14} />
            <Text className="text-xs font-extrabold text-white">Batch</Text>
          </Pressable>
        }
      >
        <View className="border-b border-slate-200 bg-white px-4 py-2.5">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {(
              [
                ['overview', 'Overview & Batches'],
                ['classes', `Classes (${adminLiveClasses.length})`],
                ['banners', `Banners (${homeBanners.length})`],
                ['users', 'Users & Roles'],
                ['coupons', `Coupons (${coupons.length})`],
                ['site', 'Site & Links'],
              ] as const
            ).map(([id, label]) => (
              <Pressable
                key={id}
                onPress={() => {
                  setAdminTab(id);
                  if (id === 'classes') {
                    void refreshAdminClasses();
                  }
                }}
                className={`rounded-full px-3.5 py-1.5 ${
                  adminTab === id
                    ? 'bg-brand-crimson'
                    : 'border border-slate-200 bg-slate-50'
                }`}
              >
                <Text
                  className={`text-xs font-extrabold ${
                    adminTab === id ? 'text-white' : 'text-slate-700'
                  }`}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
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
          <View className="mx-auto w-full max-w-6xl">
            {schemaMissingMsg ? (
              <View className="mb-4 flex-row items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                <AlertTriangle color="#B45309" size={20} />
                <View className="flex-1">
                  <Text className="text-xs font-extrabold text-amber-900">
                    Supabase Migration Required
                  </Text>
                  <Text className="mt-0.5 text-xs leading-4 text-amber-800">
                    {schemaMissingMsg}
                  </Text>
                </View>
              </View>
            ) : null}

            {loading ? (
              <View className="items-center py-12">
                <ActivityIndicator size="large" color="#D9232D" />
              </View>
            ) : (
              <>
                {adminTab === 'overview' ? (
                  <>
                    {/* Executive KPI Grid */}
                    <View className="mb-5 flex-row flex-wrap gap-2.5">
                      <View className="w-[48%] flex-1 basis-[47%] rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm sm:min-w-[140px]">
                        <Text className="text-[10px] font-extrabold uppercase tracking-wide text-brand-muted">
                          Students
                        </Text>
                        <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                          {adminMetrics.students}
                        </Text>
                      </View>
                      <View className="w-[48%] flex-1 basis-[47%] rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm sm:min-w-[140px]">
                        <Text className="text-[10px] font-extrabold uppercase tracking-wide text-brand-muted">
                          Teachers
                        </Text>
                        <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                          {adminMetrics.teachers}
                        </Text>
                      </View>
                      <View className="w-[48%] flex-1 basis-[47%] rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm sm:min-w-[140px]">
                        <Text className="text-[10px] font-extrabold uppercase tracking-wide text-brand-muted">
                          Batches
                        </Text>
                        <Text className="mt-1 text-xl font-extrabold text-brand-crimson">
                          {adminMetrics.publishedCourses}/
                          {adminMetrics.totalCourses}
                        </Text>
                      </View>
                      <View className="w-[48%] flex-1 basis-[47%] rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm sm:min-w-[140px]">
                        <Text className="text-[10px] font-extrabold uppercase tracking-wide text-brand-muted">
                          Enrollments
                        </Text>
                        <Text className="mt-1 text-xl font-extrabold text-brand-indigo">
                          {adminMetrics.enrollments}
                        </Text>
                      </View>
                      <View className="w-full flex-1 basis-full rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 shadow-sm sm:min-w-[160px] sm:basis-0">
                        <Text className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-700">
                          Total Revenue
                        </Text>
                        <Text className="mt-1 text-xl font-extrabold text-brand-success">
                          ₹{adminMetrics.revenue.toLocaleString('en-IN')}
                        </Text>
                      </View>
                    </View>

                    {/* Batch Management */}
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
                          No batches created yet. Tap &quot;+ Create Batch&quot;
                          and assign a Teacher.
                        </Text>
                      </View>
                    ) : (
                      <View className="gap-2.5 md:flex-row md:flex-wrap">
                        {courses.map((course) => (
                          <View
                            key={course.id}
                            className="rounded-2xl border border-brand-border bg-white p-3.5 md:w-[48%]"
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
                                  •{' '}
                                  {formatValidityLabel(
                                    extractValidityFromCourse(course).validityDays,
                                  )}{' '}
                                  • {course.teacher?.full_name || 'Unassigned'}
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
                                  onPress={() =>
                                    handleAdminDeleteCourse(course)
                                  }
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
                                  course.is_published
                                    ? 'bg-emerald-50'
                                    : 'bg-amber-50'
                                }`}
                              >
                                <Text
                                  className={`text-[11px] font-extrabold uppercase ${
                                    course.is_published
                                      ? 'text-brand-success'
                                      : 'text-amber-800'
                                  }`}
                                >
                                  {course.is_published
                                    ? 'Published'
                                    : 'Draft (Publish)'}
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() =>
                                  router.push(`/course/${course.id}`)
                                }
                                className="flex-1 items-center rounded-xl bg-brand-indigo py-2"
                              >
                                <Text className="text-[11px] font-extrabold text-white">
                                  Open Batch
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                ) : null}

                {adminTab === 'classes' ? (
                  <View className="gap-4">
                    {/* Schedule / Assign Subject Class */}
                    <View className="rounded-3xl border border-brand-border bg-white p-5">
                      <View className="flex-row items-center gap-2">
                        <Radio color="#D9232D" size={18} />
                        <Text className="text-base font-extrabold text-brand-ink">
                          Assign & Schedule Live Class
                        </Text>
                      </View>
                      <Text className="mt-1 text-xs text-brand-muted">
                        Pick batch, subject, and faculty member. Teachers immediately see assigned classes in their Studio.
                      </Text>

                      <Text className="mb-1.5 mt-3 text-[11px] font-bold uppercase text-brand-muted">
                        1. Select Batch
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {courses.map((c) => {
                          const selected = (classCourseId || courses[0]?.id) === c.id;
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => {
                                setClassCourseId(c.id);
                                const subs = extractCourseMetadata(c).subjects;
                                if (subs[0]) {
                                  setClassSubject(subs[0].name);
                                  if (subs[0].teacherId) {
                                    setClassTeacherId(subs[0].teacherId);
                                  }
                                }
                              }}
                              className={`rounded-xl border px-3 py-2 ${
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
                                {c.title}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>

                      {(() => {
                        const chosenCourse = courses.find(
                          (c) => c.id === (classCourseId || courses[0]?.id),
                        );
                        const subs = chosenCourse
                          ? extractCourseMetadata(chosenCourse).subjects
                          : [];
                        return (
                          <View className="mt-3">
                            <Text className="mb-1 text-[11px] font-bold uppercase text-brand-muted">
                              2. Subject Name {subs.length > 0 ? '(Tap batch subject or type)' : ''}
                            </Text>
                            {subs.length > 0 ? (
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                className="mb-2"
                                contentContainerStyle={{ gap: 6 }}
                              >
                                {subs.map((sub) => (
                                  <Pressable
                                    key={sub.id}
                                    onPress={() => {
                                      setClassSubject(sub.name);
                                      if (sub.teacherId) {
                                        setClassTeacherId(sub.teacherId);
                                      }
                                    }}
                                    className={`rounded-full border px-3 py-1 ${
                                      classSubject.toLowerCase() === sub.name.toLowerCase()
                                        ? 'border-brand-indigo bg-brand-indigo'
                                        : 'border-slate-200 bg-slate-50'
                                    }`}
                                  >
                                    <Text
                                      className={`text-[11px] font-extrabold ${
                                        classSubject.toLowerCase() === sub.name.toLowerCase()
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
                              value={classSubject}
                              onChangeText={setClassSubject}
                              placeholder="Subject (e.g. Polity, Quantitative Aptitude)"
                              placeholderTextColor="#94A3B8"
                              className="rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-brand-ink"
                            />
                          </View>
                        );
                      })()}

                      <Text className="mb-1.5 mt-3 text-[11px] font-bold uppercase text-brand-muted">
                        3. Assign Teacher
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {teachersList.map((t) => {
                          const selected = classTeacherId === t.id;
                          return (
                            <Pressable
                              key={t.id}
                              onPress={() => setClassTeacherId(t.id)}
                              className={`rounded-xl border px-3 py-2 ${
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
                        {profile ? (
                          <Pressable
                            onPress={() => setClassTeacherId(profile.id)}
                            className={`rounded-xl border px-3 py-2 ${
                              classTeacherId === profile.id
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

                      <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-brand-muted">
                        4. Class Title
                      </Text>
                      <TextInput
                        value={classTitle}
                        onChangeText={setClassTitle}
                        placeholder="e.g. L-04: Fundamental Rights & Writs"
                        placeholderTextColor="#94A3B8"
                        className="rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                      />

                      <View className="mt-3 flex-row gap-2">
                        {(
                          [
                            ['livekit', 'TechStood Studio (LiveKit)'],
                            ['youtube', 'Stealth YouTube Live'],
                          ] as const
                        ).map(([id, label]) => (
                          <Pressable
                            key={id}
                            onPress={() => setClassProvider(id)}
                            className={`flex-1 items-center rounded-xl border py-2 ${
                              classProvider === id
                                ? 'border-brand-indigo bg-indigo-50'
                                : 'border-brand-border bg-slate-50'
                            }`}
                          >
                            <Text
                              className={`text-[11px] font-extrabold ${
                                classProvider === id
                                  ? 'text-brand-indigo'
                                  : 'text-brand-ink'
                              }`}
                            >
                              {label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>

                      {classProvider === 'youtube' ? (
                        <TextInput
                          value={classYoutubeId}
                          onChangeText={setClassYoutubeId}
                          placeholder="YouTube Unlisted Live URL or Video ID"
                          placeholderTextColor="#94A3B8"
                          autoCapitalize="none"
                          className="mt-2.5 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                        />
                      ) : null}

                      <Pressable
                        disabled={savingAdminClass}
                        onPress={handleCreateAdminLiveClass}
                        className="mt-4 items-center rounded-2xl bg-brand-crimson py-3.5"
                      >
                        {savingAdminClass ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                            + Assign & Schedule Class
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {/* Manage Active & Scheduled Live Classes */}
                    <View className="rounded-3xl border border-brand-border bg-white p-5">
                      <View className="mb-3 flex-row items-center justify-between">
                        <Text className="text-base font-extrabold text-brand-ink">
                          All Faculty Live Classes ({adminLiveClasses.length})
                        </Text>
                        {loadingAdminClasses ? (
                          <ActivityIndicator size="small" color="#D9232D" />
                        ) : null}
                      </View>

                      {adminLiveClasses.length === 0 ? (
                        <Text className="text-xs text-brand-muted">
                          No live classes found yet.
                        </Text>
                      ) : (
                        adminLiveClasses.map((cls) => {
                          const busy = busyAdminClassId === cls.id;
                          return (
                            <View
                              key={cls.id}
                              className="mb-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
                            >
                              <View className="flex-row items-start justify-between">
                                <View className="flex-1 pr-2">
                                  <View className="flex-row flex-wrap items-center gap-1.5">
                                    <View
                                      className={`rounded-full px-2 py-0.5 ${
                                        cls.status === 'live'
                                          ? 'bg-brand-crimson'
                                          : cls.status === 'scheduled'
                                            ? 'bg-amber-100'
                                            : 'bg-slate-200'
                                      }`}
                                    >
                                      <Text
                                        className={`text-[9px] font-extrabold uppercase ${
                                          cls.status === 'live'
                                            ? 'text-white'
                                            : 'text-slate-800'
                                        }`}
                                      >
                                        {cls.status}
                                      </Text>
                                    </View>
                                    <View className="rounded-full bg-indigo-100 px-2 py-0.5">
                                      <Text className="text-[9px] font-extrabold uppercase text-brand-indigo">
                                        {cls.subjectName || 'General'}
                                      </Text>
                                    </View>
                                  </View>
                                  <Text className="mt-1.5 text-sm font-extrabold text-brand-ink">
                                    {cls.title}
                                  </Text>
                                  <Text className="mt-0.5 text-[11px] font-semibold text-brand-muted">
                                    {cls.courseTitle} • Teacher:{' '}
                                    {cls.assignedTeacherName || 'Faculty'}
                                  </Text>
                                </View>

                                <Pressable
                                  disabled={busy}
                                  onPress={() => handleDeleteAdminLiveClass(cls)}
                                  className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                                >
                                  <Trash2 color="#D9232D" size={14} />
                                </Pressable>
                              </View>

                              {/* Reassign Teacher + Live Controls */}
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                className="mt-2.5"
                                contentContainerStyle={{ gap: 6 }}
                              >
                                {teachersList.map((t) => {
                                  const isAssigned = cls.assignedTeacherId === t.id;
                                  return (
                                    <Pressable
                                      key={t.id}
                                      disabled={busy || isAssigned}
                                      onPress={() =>
                                        handleReassignAdminClassTeacher(cls.id, t.id)
                                      }
                                      className={`rounded-lg border px-2.5 py-1 ${
                                        isAssigned
                                          ? 'border-brand-indigo bg-brand-indigo'
                                          : 'border-slate-200 bg-white'
                                      }`}
                                    >
                                      <Text
                                        className={`text-[10px] font-bold ${
                                          isAssigned ? 'text-white' : 'text-slate-700'
                                        }`}
                                      >
                                        {isAssigned
                                          ? `Assigned: ${t.full_name || t.email}`
                                          : `Reassign → ${t.full_name || t.email}`}
                                      </Text>
                                    </Pressable>
                                  );
                                })}
                              </ScrollView>

                              <View className="mt-2.5 flex-row gap-2">
                                <Pressable
                                  disabled={busy}
                                  onPress={() => router.push(`/classroom/${cls.id}`)}
                                  className="flex-1 items-center rounded-xl bg-brand-indigo py-2"
                                >
                                  <Text className="text-[11px] font-extrabold text-white">
                                    Open Room
                                  </Text>
                                </Pressable>
                                {cls.status === 'live' ? (
                                  <Pressable
                                    disabled={busy}
                                    onPress={() => handleEndAdminLiveClass(cls.id)}
                                    className="flex-1 items-center rounded-xl bg-slate-900 py-2"
                                  >
                                    <Text className="text-[11px] font-extrabold text-white">
                                      End Live Class
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                            </View>
                          );
                        })
                      )}
                    </View>

                    {/* Recorded Lectures Management */}
                    <View className="rounded-3xl border border-brand-border bg-white p-5">
                      <Text className="mb-3 text-base font-extrabold text-brand-ink">
                        Uploaded Recorded Classes ({adminRecordedClasses.length})
                      </Text>
                      {adminRecordedClasses.length === 0 ? (
                        <Text className="text-xs text-brand-muted">
                          No recorded lectures found yet.
                        </Text>
                      ) : (
                        adminRecordedClasses.slice(0, 30).map((lec) => (
                          <View
                            key={lec.id}
                            className="mb-2 flex-row items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3"
                          >
                            <View className="flex-1 pr-2">
                              <Text className="text-xs font-extrabold text-brand-ink">
                                {lec.title}
                              </Text>
                              <Text className="mt-0.5 text-[10px] font-medium text-brand-muted">
                                {lec.courseTitle} • {lec.subject || 'General'}
                                {lec.chapter ? ` / ${lec.chapter}` : ''}
                              </Text>
                            </View>
                            <Pressable
                              disabled={busyAdminClassId === lec.id}
                              onPress={() => handleDeleteAdminRecordedClass(lec)}
                              className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                            >
                              <Trash2 color="#D9232D" size={14} />
                            </Pressable>
                          </View>
                        ))
                      )}
                    </View>
                  </View>
                ) : null}

                {adminTab === 'banners' ? (
                  <View className="gap-4">
                    <View className="rounded-3xl border border-slate-200 bg-white p-5">
                      <View className="flex-row items-center gap-2">
                        <ImageIcon color="#D9232D" size={18} />
                        <Text className="text-base font-extrabold text-brand-ink">
                          Add Home Promotional Photo Banner
                        </Text>
                      </View>
                      <Text className="mt-1 text-xs text-slate-500">
                        Uploaded photos appear immediately inside the scrollable
                        carousel on Student Home.
                      </Text>

                      <View className="mt-4 flex-row flex-wrap gap-2.5">
                        <Pressable
                          onPress={handlePickBannerImage}
                          disabled={uploadingBannerImg}
                          className="flex-row items-center gap-2 rounded-xl bg-brand-indigo px-4 py-2.5"
                        >
                          {uploadingBannerImg ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Upload color="#FFFFFF" size={15} />
                          )}
                          <Text className="text-xs font-extrabold text-white">
                            {uploadingBannerImg
                              ? 'Uploading Photo...'
                              : 'Upload Photo from Device'}
                          </Text>
                        </Pressable>
                      </View>

                      <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                        Banner Image URL
                      </Text>
                      <TextInput
                        value={bannerImageUrl}
                        onChangeText={setBannerImageUrl}
                        placeholder="https://... (auto-filled after upload)"
                        autoCapitalize="none"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                      />

                      {bannerImageUrl ? (
                        <Image
                          source={{ uri: bannerImageUrl }}
                          style={{
                            width: '100%',
                            height: 144,
                            borderRadius: 16,
                            marginTop: 12,
                          }}
                          className="mt-3 h-36 w-full rounded-2xl bg-slate-100"
                          resizeMode="cover"
                        />
                      ) : null}

                      <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                        Banner Title
                      </Text>
                      <TextInput
                        value={bannerTitle}
                        onChangeText={setBannerTitle}
                        placeholder="e.g. New Target Batch Admissions Open"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                      />

                      <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                        Subtitle & Badge
                      </Text>
                      <View className="flex-row gap-2">
                        <TextInput
                          value={bannerSubtitle}
                          onChangeText={setBannerSubtitle}
                          placeholder="Short highlight"
                          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                        />
                        <TextInput
                          value={bannerBadge}
                          onChangeText={setBannerBadge}
                          placeholder="Featured"
                          className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-brand-ink"
                        />
                      </View>

                      <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                        Optional Action URL (or leave empty)
                      </Text>
                      <TextInput
                        value={bannerActionUrl}
                        onChangeText={setBannerActionUrl}
                        placeholder="https://... (optional click link)"
                        autoCapitalize="none"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                      />

                      {courses.length > 0 ? (
                        <>
                          <Text className="mb-1.5 mt-3 text-[11px] font-bold uppercase text-slate-500">
                            Link to Batch (Optional)
                          </Text>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ gap: 6 }}
                          >
                            <Pressable
                              onPress={() => setBannerCourseId('')}
                              className={`rounded-lg px-3 py-1.5 ${
                                !bannerCourseId
                                  ? 'bg-brand-ink'
                                  : 'bg-slate-100'
                              }`}
                            >
                              <Text
                                className={`text-[11px] font-bold ${
                                  !bannerCourseId
                                    ? 'text-white'
                                    : 'text-slate-700'
                                }`}
                              >
                                None
                              </Text>
                            </Pressable>
                            {courses.map((c) => (
                              <Pressable
                                key={c.id}
                                onPress={() => setBannerCourseId(c.id)}
                                className={`rounded-lg px-3 py-1.5 ${
                                  bannerCourseId === c.id
                                    ? 'bg-brand-crimson'
                                    : 'bg-slate-100'
                                }`}
                              >
                                <Text
                                  className={`text-[11px] font-bold ${
                                    bannerCourseId === c.id
                                      ? 'text-white'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {c.title}
                                </Text>
                              </Pressable>
                            ))}
                          </ScrollView>
                        </>
                      ) : null}

                      <Pressable
                        onPress={handleSaveBanner}
                        disabled={savingBanner}
                        className="mt-4 items-center rounded-2xl bg-brand-crimson py-3.5"
                      >
                        {savingBanner ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <Text className="text-xs font-extrabold uppercase text-white">
                            Publish Home Banner
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {homeBanners.map((b) => (
                      <View
                        key={b.id}
                        className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3"
                      >
                        <Image
                          source={{ uri: b.image_url }}
                          style={{ width: 96, height: 64, borderRadius: 12 }}
                          className="h-16 w-24 shrink-0 rounded-xl bg-slate-100"
                          resizeMode="cover"
                        />
                        <View className="flex-1">
                          <Text className="text-xs font-extrabold text-brand-ink">
                            {b.title}
                          </Text>
                          {b.subtitle ? (
                            <Text className="mt-0.5 text-[11px] text-slate-500">
                              {b.subtitle}
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          onPress={() => handleToggleBanner(b)}
                          className={`rounded-lg px-2.5 py-1.5 ${
                            b.is_active ? 'bg-emerald-50' : 'bg-slate-100'
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-extrabold uppercase ${
                              b.is_active
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {b.is_active ? 'Active' : 'Hidden'}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => handleDeleteBanner(b)}
                          className="h-8 w-8 items-center justify-center rounded-lg bg-red-50"
                        >
                          <Trash2 color="#D9232D" size={14} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}

                {adminTab === 'coupons' ? (
                  <View>
                    <View className="mb-3 flex-row items-center justify-between">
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
                      <View className="rounded-2xl border border-brand-border bg-white p-4">
                        <Text className="text-xs text-brand-muted">
                          No promo coupons yet. Tap &quot;+ Create Coupon&quot;
                          to add batch discounts.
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
                  </View>
                ) : null}

                {adminTab === 'users' ? (
                  <View>
                    <View className="mb-2.5 flex-row items-center gap-1.5">
                      <Users color="#D9232D" size={16} />
                      <Text className="text-base font-extrabold text-brand-ink">
                        User Directory & Role Management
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
                              userFilter === chip.id
                                ? 'text-white'
                                : 'text-brand-ink'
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
                              {updatingUserId === u.id ||
                              deletingUserId === u.id ? (
                                <ActivityIndicator
                                  size="small"
                                  color="#D9232D"
                                />
                              ) : u.id !== profile?.id ? (
                                <Pressable
                                  onPress={() => handleAdminRemoveUser(u)}
                                  className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                                >
                                  <Trash2 color="#D9232D" size={14} />
                                </Pressable>
                              ) : (
                                <View className="rounded-full bg-indigo-50 px-2 py-0.5">
                                  <Text className="text-[9px] font-extrabold uppercase text-brand-indigo">
                                    You
                                  </Text>
                                </View>
                              )}
                            </View>
                            <View className="mt-2.5 flex-row gap-1.5">
                              {(['student', 'teacher', 'admin'] as const).map(
                                (r) => {
                                  const active = u.role === r;
                                  return (
                                    <Pressable
                                      key={r}
                                      disabled={
                                        updatingUserId === u.id ||
                                        deletingUserId === u.id
                                      }
                                      onPress={() =>
                                        handleAdminChangeUserRole(u, r)
                                      }
                                      className={`flex-1 items-center rounded-xl py-1.5 ${
                                        active
                                          ? 'bg-brand-crimson'
                                          : 'bg-slate-100'
                                      }`}
                                    >
                                      <Text
                                        className={`text-[10px] font-extrabold uppercase ${
                                          active
                                            ? 'text-white'
                                            : 'text-brand-ink'
                                        }`}
                                      >
                                        {r}
                                      </Text>
                                    </Pressable>
                                  );
                                },
                              )}
                            </View>
                          </View>
                        ))}

                        {hasMoreUsers ? (
                          <Pressable
                            onPress={() => {
                              const nextPage = userPage + 1;
                              setUserPage(nextPage);
                              loadAdminUsersPage(
                                nextPage,
                                userFilter,
                                userSearch,
                              );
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
                  </View>
                ) : null}

                {adminTab === 'site' ? (
                  <View className="rounded-3xl border border-slate-200 bg-white p-5">
                    <View className="flex-row items-center gap-2">
                      <Globe color="#D9232D" size={18} />
                      <Text className="text-base font-extrabold text-brand-ink">
                        Site Branding, Connect With Us & Legal Policies
                      </Text>
                    </View>
                    <Text className="mt-1 text-xs text-slate-500">
                      Configure social URLs, support email, desktop/Android
                      links, Privacy Policy, and Terms visible to all users.
                    </Text>

                    {[
                      ['Platform Name', sitePlatformName, setSitePlatformName],
                      ['Tagline', siteTagline, setSiteTagline],
                      ['Support Email', siteEmail, setSiteEmail],
                      ['WhatsApp Link', siteWhatsapp, setSiteWhatsapp],
                      ['Telegram Channel URL', siteTelegram, setSiteTelegram],
                      ['YouTube Channel URL', siteYoutube, setSiteYoutube],
                      ['Instagram URL', siteInstagram, setSiteInstagram],
                      ['Official Website URL', siteWebsite, setSiteWebsite],
                      ['Android APK Download URL', siteApkUrl, setSiteApkUrl],
                    ].map(([label, val, setter]) => (
                      <View key={label as string} className="mt-3">
                        <Text className="mb-1 text-[11px] font-bold uppercase text-slate-500">
                          {label as string}
                        </Text>
                        <TextInput
                          value={val as string}
                          onChangeText={setter as (v: string) => void}
                          autoCapitalize="none"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-brand-ink"
                        />
                      </View>
                    ))}

                    <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                      Privacy Policy
                    </Text>
                    <TextInput
                      value={sitePrivacy}
                      onChangeText={setSitePrivacy}
                      multiline
                      className="h-24 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-brand-ink"
                    />

                    <Text className="mb-1 mt-3 text-[11px] font-bold uppercase text-slate-500">
                      Terms of Service
                    </Text>
                    <TextInput
                      value={siteTerms}
                      onChangeText={setSiteTerms}
                      multiline
                      className="h-24 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-brand-ink"
                    />

                    <Pressable
                      onPress={handleSaveSiteSettings}
                      disabled={savingSiteSettings}
                      className="mt-4 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3.5"
                    >
                      {savingSiteSettings ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <>
                          <Save color="#FFFFFF" size={16} />
                          <Text className="text-xs font-extrabold uppercase text-white">
                            Save Site Settings
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                ) : null}
              </>
            )}
          </View>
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

              <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                Batch Validity (Days • 0 = Lifetime)
              </Text>
              <View className="mb-2 flex-row flex-wrap gap-1.5">
                {VALIDITY_PRESETS.map((preset) => {
                  const active =
                    String(preset.days) === String(batchValidityDays).trim();
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() => setBatchValidityDays(String(preset.days))}
                      className={`rounded-xl border px-3 py-1.5 ${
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
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-2.5 text-sm font-bold text-brand-ink"
                keyboardType="numeric"
                placeholder="Custom days (e.g. 365, or 0 for Lifetime)"
                placeholderTextColor="#94A3B8"
                value={batchValidityDays}
                onChangeText={setBatchValidityDays}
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

              {/* Dynamic Batch Subjects, Topics & Per-Subject Teachers */}
              <View className="mb-4 rounded-2xl border border-brand-border bg-slate-50 p-3.5">
                <View className="mb-2 flex-row items-center gap-1.5">
                  <Layers color="#3730A3" size={15} />
                  <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                    Subjects, Topics & Subject Teachers ({batchSubjects.length})
                  </Text>
                </View>
                <Text className="mb-2.5 text-[11px] text-brand-muted">
                  Students browse classes & PDFs grouped under these subjects. Add subjects now or update them anytime later.
                </Text>

                {batchSubjects.map((sub) => (
                  <View
                    key={sub.id}
                    className="mb-2 flex-row items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-xs font-extrabold text-brand-ink">
                        {sub.name}
                      </Text>
                      {sub.topics.length > 0 ? (
                        <Text className="text-[10px] text-brand-muted">
                          Topics: {sub.topics.join(', ')}
                        </Text>
                      ) : null}
                      {sub.teacherName ? (
                        <Text className="text-[10px] font-bold text-brand-indigo">
                          Teacher: {sub.teacherName}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() =>
                        setBatchSubjects((prev) =>
                          prev.filter((item) => item.id !== sub.id),
                        )
                      }
                      className="h-7 w-7 items-center justify-center rounded-lg bg-red-50"
                    >
                      <Trash2 color="#D9232D" size={13} />
                    </Pressable>
                  </View>
                ))}

                <TextInput
                  className="mb-2 rounded-xl border border-brand-border bg-white px-3 py-2 text-xs font-semibold text-brand-ink"
                  placeholder="Subject name (e.g. History, Physics, Reasoning)"
                  placeholderTextColor="#94A3B8"
                  value={newSubjectName}
                  onChangeText={setNewSubjectName}
                />
                <TextInput
                  className="mb-2 rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-ink"
                  placeholder="Topics comma-separated (optional: Ancient, Medieval)"
                  placeholderTextColor="#94A3B8"
                  value={newSubjectTopics}
                  onChangeText={setNewSubjectTopics}
                />
                {teachersList.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    className="mb-2"
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {teachersList.map((t) => {
                      const picked = newSubjectTeacherId === t.id;
                      return (
                        <Pressable
                          key={t.id}
                          onPress={() => setNewSubjectTeacherId(t.id)}
                          className={`rounded-lg border px-2.5 py-1 ${
                            picked
                              ? 'border-brand-indigo bg-indigo-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-bold ${
                              picked ? 'text-brand-indigo' : 'text-slate-700'
                            }`}
                          >
                            {t.full_name || t.email}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}
                <Pressable
                  onPress={handleAddSubjectToBatchDraft}
                  className="items-center rounded-xl bg-brand-indigo py-2"
                >
                  <Text className="text-[11px] font-extrabold uppercase text-white">
                    + Add Subject / Topic to Batch
                  </Text>
                </Pressable>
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
                Subject Name (Pick batch subject or type custom)
              </Text>
              {facultyModalCourse &&
              extractCourseMetadata(facultyModalCourse).subjects.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="mb-2"
                  contentContainerStyle={{ gap: 6 }}
                >
                  {extractCourseMetadata(facultyModalCourse).subjects.map(
                    (sub) => (
                      <Pressable
                        key={sub.id}
                        onPress={() => setFacultySubject(sub.name)}
                        className={`rounded-full border px-3 py-1 ${
                          facultySubject.toLowerCase() ===
                          sub.name.toLowerCase()
                            ? 'border-brand-crimson bg-brand-crimson'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-extrabold ${
                            facultySubject.toLowerCase() ===
                            sub.name.toLowerCase()
                              ? 'text-white'
                              : 'text-slate-700'
                          }`}
                        >
                          {sub.name}
                        </Text>
                      </Pressable>
                    ),
                  )}
                </ScrollView>
              ) : null}
              <TextInput
                className="mb-3 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3 text-sm font-medium text-brand-ink"
                placeholder="Subject Name (e.g. Polity, Physics, Maths)"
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
      </ResponsiveShell>
    );
  }

  // ============================================================================
  // 2. TEACHER DASHBOARD (Assigned Batches Only — No Course Creation/Deletion)
  // ============================================================================
  if (role === 'teacher') {
    return (
      <ResponsiveShell
        title="Faculty Studio"
        subtitle={
          profile?.full_name
            ? `Welcome, ${profile.full_name}`
            : 'Assigned Batches & Live Classes'
        }
        rightSlot={
          <Pressable
            onPress={() => router.push('/studio')}
            className="h-9 items-center justify-center rounded-xl bg-brand-indigo px-3 active:opacity-90"
          >
            <Text className="text-xs font-extrabold text-white">Studio</Text>
          </Pressable>
        }
      >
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
          <View className="mx-auto w-full max-w-6xl">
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
          </View>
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
      </ResponsiveShell>
    );
  }

  // ============================================================================
  // 3. STUDENT MARKETPLACE (Scrollable Photo Banners, Study Hub, Courses, Footer)
  // ============================================================================
  const bannerWidth = isDesktop ? Math.min(820, width - 340) : width - 32;

  return (
    <ResponsiveShell
      title={appSettings?.platform_name || 'TechStood'}
      subtitle={
        profile?.full_name
          ? `Welcome, ${profile.full_name.split(' ')[0]}`
          : 'Live Batches & Daily Study'
      }
      rightSlot={
        <View className="flex-row items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1.5">
          <Radio color="#D9232D" size={13} />
          <Text className="text-[11px] font-extrabold text-brand-crimson">
            {liveNowSessions.length} LIVE
          </Text>
        </View>
      }
    >
      <View className="border-b border-brand-border bg-white px-4 py-3">
        <View className="mx-auto w-full max-w-6xl">
          <View className="flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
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
                { id: 'all', label: 'All Batches' },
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
        showsVerticalScrollIndicator={false}
      >
        <View className="mx-auto w-full max-w-6xl">
          {/* Dynamic Scrollable Promotional Photo Carousel */}
          {homeBanners.length > 0 ? (
            <View className="mb-5">
              <ScrollView
                horizontal
                pagingEnabled={!isDesktop}
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                onMomentumScrollEnd={(e) => {
                  const x = e.nativeEvent.contentOffset.x;
                  if (bannerWidth > 0) {
                    setActiveBannerIdx(Math.round(x / bannerWidth));
                  }
                }}
                contentContainerStyle={{ gap: 12 }}
              >
                {homeBanners.map((banner) => (
                  <Pressable
                    key={banner.id}
                    style={{ width: bannerWidth }}
                    onPress={() => {
                      if (banner.course_id) {
                        router.push(`/course/${banner.course_id}`);
                      } else if (banner.action_url) {
                        void openSafeExternalUrl(banner.action_url);
                      }
                    }}
                    className="h-48 overflow-hidden rounded-3xl border border-slate-200 bg-brand-ink shadow-sm"
                  >
                    <Image
                      source={{ uri: banner.image_url }}
                      style={{ width: '100%', height: '100%' }}
                      className="h-full w-full"
                      resizeMode="cover"
                    />
                    <View className="absolute inset-0 justify-end bg-black/45 p-4">
                      {banner.badge_text ? (
                        <View className="mb-1.5 self-start rounded-full bg-brand-saffron px-2.5 py-0.5">
                          <Text className="text-[10px] font-extrabold uppercase text-brand-ink">
                            {banner.badge_text}
                          </Text>
                        </View>
                      ) : null}
                      <Text
                        numberOfLines={2}
                        className="text-lg font-extrabold text-white"
                      >
                        {banner.title}
                      </Text>
                      {banner.subtitle ? (
                        <Text
                          numberOfLines={1}
                          className="mt-0.5 text-xs font-medium text-slate-200"
                        >
                          {banner.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
              {homeBanners.length > 1 ? (
                <View className="mt-2.5 flex-row justify-center gap-1.5">
                  {homeBanners.map((b, idx) => (
                    <View
                      key={b.id}
                      className={`h-1.5 rounded-full ${
                        idx === activeBannerIdx
                          ? 'w-5 bg-brand-crimson'
                          : 'w-1.5 bg-slate-300'
                      }`}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : !latestEnrollment ? (
            <View className="mb-5 rounded-3xl bg-brand-ink p-5">
              <Text className="text-[10px] font-extrabold uppercase tracking-widest text-brand-saffron">
                {appSettings?.platform_name || 'TechStood Learning'}
              </Text>
              <Text className="mt-1.5 text-xl font-extrabold text-white">
                {appSettings?.tagline ||
                  'Live Classes, Recorded Lectures, Mock Tests & PDF Notes'}
              </Text>
              <Pressable
                onPress={() => router.push('/free-material' as Href)}
                className="mt-3 self-start rounded-xl bg-brand-crimson px-4 py-2"
              >
                <Text className="text-xs font-extrabold text-white">
                  Explore Free Demo Material
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Dynamic Latest Purchased Course Card (shown once enrolled) */}
          {(() => {
            if (!latestEnrollment) return null;
            const latestCourse = courses.find(
              (c) => c.id === latestEnrollment.course_id,
            );
            if (!latestCourse) return null;
            const validity = getEnrollmentValidityInfo({
              courseValidityDays: latestCourse.validity_days,
              courseDescription: latestCourse.description,
              enrolledAt: latestEnrollment.enrolled_at,
              expiresAt: latestEnrollment.expires_at,
            });
            const purchasedLabel = new Date(
              latestEnrollment.enrolled_at,
            ).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
            return (
              <View className="mb-5 overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm">
                <View className="flex-row items-center gap-3.5 p-4">
                  <View className="h-20 w-24 overflow-hidden rounded-2xl bg-brand-indigo">
                    {latestCourse.thumbnail_url ? (
                      <Image
                        source={{ uri: latestCourse.thumbnail_url }}
                        className="h-full w-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <View className="flex-1 items-center justify-center">
                        <BookOpen color="#FFFFFF" size={24} />
                      </View>
                    )}
                  </View>
                  <View className="flex-1">
                    <View className="flex-row flex-wrap items-center gap-1.5">
                      <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                        <Text className="text-[9px] font-extrabold uppercase text-brand-success">
                          Latest Purchased Course
                        </Text>
                      </View>
                      <View
                        className={`rounded-full px-2 py-0.5 ${
                          validity.isExpired ? 'bg-red-50' : 'bg-indigo-50'
                        }`}
                      >
                        <Text
                          className={`text-[9px] font-extrabold ${
                            validity.isExpired
                              ? 'text-brand-crimson'
                              : 'text-brand-indigo'
                          }`}
                        >
                          {validity.badgeText}
                        </Text>
                      </View>
                    </View>
                    <Text
                      numberOfLines={2}
                      className="mt-1.5 text-base font-extrabold text-brand-ink"
                    >
                      {latestCourse.title}
                    </Text>
                    <Text className="mt-0.5 text-[11px] font-semibold text-brand-muted">
                      Purchased on {purchasedLabel}
                    </Text>
                  </View>
                </View>

                <View className="flex-row items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/course/${latestCourse.id}?tab=overview` as Href,
                      )
                    }
                    className="flex-1 items-center rounded-xl bg-brand-crimson py-2.5"
                  >
                    <Text className="text-xs font-extrabold text-white">
                      Open Overview →
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/course/${latestCourse.id}?tab=overview&showInvoice=1` as Href,
                      )
                    }
                    className="items-center rounded-xl border border-brand-border bg-white px-4 py-2.5"
                  >
                    <Text className="text-xs font-extrabold text-brand-ink">
                      Invoice
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })()}

          {/* Continue Watching Incomplete Class Status Bar */}
          {resumeItem ? (
            <ContinueWatchingBar
              item={resumeItem}
              onDismiss={(key) => {
                setResumeItem(null);
                void dismissWatchProgress(profile?.id, key);
              }}
            />
          ) : null}

          {/* Quick Study Hub Tiles */}
          <View className="mb-5 flex-row flex-wrap gap-2.5">
            {[
              {
                label: 'Free Material',
                sub: 'Demo videos & PDFs',
                href: '/free-material',
                icon: Gift,
                bg: 'bg-amber-50',
                color: '#D97706',
              },
              {
                label: 'My Batches',
                sub: 'Enrolled courses',
                href: '/batches',
                icon: BookOpen,
                bg: 'bg-indigo-50',
                color: '#4F46E5',
              },
              {
                label: 'Offline PDFs',
                sub: 'Saved notes',
                href: '/notes',
                icon: Download,
                bg: 'bg-emerald-50',
                color: '#059669',
              },
              {
                label: 'Connect With Us',
                sub: 'Support & channels',
                href: '/legal?tab=connect',
                icon: Globe,
                bg: 'bg-red-50',
                color: '#D9232D',
              },
            ].map((tile) => {
              const IconComp = tile.icon;
              return (
                <Pressable
                  key={tile.label}
                  onPress={() => router.push(tile.href as never)}
                  className="min-w-[155px] flex-1 flex-row items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3"
                >
                  <View
                    className={`h-9 w-9 items-center justify-center rounded-xl ${tile.bg}`}
                  >
                    <IconComp color={tile.color} size={17} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {tile.label}
                    </Text>
                    <Text numberOfLines={1} className="text-[10px] text-slate-500">
                      {tile.sub}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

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
                          {new Date(session.scheduled_at).toLocaleTimeString(
                            [],
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                            },
                          )}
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

          {featuredTests.length > 0 ? (
            <View className="mb-6">
              <View className="mb-2.5 flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <Award color="#D9232D" size={16} />
                  <Text className="text-base font-extrabold text-brand-ink">
                    Popular & Featured Mock Tests
                  </Text>
                </View>
                <Text className="text-xs font-bold text-brand-crimson">
                  CBT Exam Mode
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
              >
                {featuredTests.map((t) => {
                  const testMeta = extractTestMetadata(t);
                  const catMeta = getTestCategoryMeta(testMeta.category);
                  const parentCourse = courses.find((c) => c.id === t.course_id);
                  const canAttempt =
                    enrolledIds.has(t.course_id) ||
                    Number(parentCourse?.price ?? 0) === 0;
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => {
                        if (canAttempt) {
                          router.push(`/course/test/${t.id}` as Href);
                        } else {
                          router.push(`/course/${t.course_id}`);
                        }
                      }}
                      className="w-72 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-1.5">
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
                        {testMeta.isFeatured ? (
                          <View className="rounded-full bg-brand-saffron px-2 py-0.5">
                            <Text className="text-[9px] font-extrabold uppercase text-brand-ink">
                              ★ POPULAR
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text
                        numberOfLines={2}
                        className="mt-2.5 text-sm font-extrabold text-brand-ink"
                      >
                        {t.title}
                      </Text>
                      <Text
                        numberOfLines={1}
                        className="mt-1 text-[11px] font-semibold text-brand-muted"
                      >
                        {parentCourse?.title ?? 'TechStood Test Series'} •{' '}
                        {t.duration_minutes} mins
                      </Text>

                      {testMeta.subjects.length > 0 ? (
                        <Text
                          numberOfLines={1}
                          className="mt-1 text-[10px] font-bold text-brand-indigo"
                        >
                          Subjects: {testMeta.subjects.join(' • ')}
                        </Text>
                      ) : null}

                      <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-2.5">
                        <Text className="text-[11px] font-bold text-slate-600">
                          +{t.positive_marks} / -{t.negative_marks} Marks
                        </Text>
                        <View className="flex-row items-center gap-1 rounded-lg bg-brand-crimson px-3 py-1.5">
                          <Play color="#FFFFFF" size={11} />
                          <Text className="text-[11px] font-extrabold text-white">
                            {canAttempt ? 'Attempt Now' : 'Enroll Batch'}
                          </Text>
                        </View>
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
                New live and recorded batches will appear here as soon as they
                are published.
              </Text>
            </View>
          ) : (
            <View className="gap-4 md:flex-row md:flex-wrap">
              {filteredStudentCourses.map((course) => {
                const isEnrolled = enrolledIds.has(course.id);
                const isFree = Number(course.price) === 0;
                const totalLessons = lessonCounts[course.id] ?? 0;
                const courseMeta = extractCourseMetadata(course);
                const validityDays = courseMeta.validityDays;
                const cleanDescription = courseMeta.cleanDescription;
                return (
                  <Pressable
                    key={course.id}
                    onPress={() => router.push(`/course/${course.id}`)}
                    className="overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm md:w-[48%] lg:w-[32%]"
                  >
                    <View className="h-40 w-full bg-brand-indigo">
                      {course.thumbnail_url ? (
                        <Image
                          source={{ uri: course.thumbnail_url }}
                          style={{ width: '100%', height: '100%' }}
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
                      {cleanDescription ? (
                        <Text
                          numberOfLines={2}
                          className="mt-1 text-xs leading-5 text-brand-muted"
                        >
                          {cleanDescription}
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
                          {totalLessons}{' '}
                          {totalLessons === 1 ? 'Lesson' : 'Lessons'} •{' '}
                          {formatValidityLabel(validityDays)}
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
              })}
            </View>
          )}

          {/* Dynamic Connect With Us & Professional Footer */}
          <View className="mt-6 rounded-3xl border border-slate-200 bg-white p-5">
            <Text className="text-sm font-extrabold text-brand-ink">
              Connect With {appSettings?.platform_name || 'TechStood'}
            </Text>
            <Text className="mt-1 text-xs text-slate-500">
              {appSettings?.tagline ||
                'Join our official student channels for exam updates, free notes, and support.'}
            </Text>

            <View className="mt-3.5 flex-row flex-wrap gap-2">
              {appSettings?.whatsapp_url ? (
                <Pressable
                  onPress={() =>
                    void openSafeExternalUrl(appSettings.whatsapp_url)
                  }
                  className="flex-row items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2"
                >
                  <MessageCircle color="#16A34A" size={14} />
                  <Text className="text-xs font-extrabold text-emerald-700">
                    WhatsApp
                  </Text>
                </Pressable>
              ) : null}
              {appSettings?.telegram_url ? (
                <Pressable
                  onPress={() =>
                    void openSafeExternalUrl(appSettings.telegram_url)
                  }
                  className="flex-row items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2"
                >
                  <Send color="#0284C7" size={14} />
                  <Text className="text-xs font-extrabold text-sky-700">
                    Telegram
                  </Text>
                </Pressable>
              ) : null}
              {appSettings?.youtube_url ? (
                <Pressable
                  onPress={() =>
                    void openSafeExternalUrl(appSettings.youtube_url)
                  }
                  className="flex-row items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2"
                >
                  <Youtube color="#DC2626" size={14} />
                  <Text className="text-xs font-extrabold text-red-700">
                    YouTube
                  </Text>
                </Pressable>
              ) : null}
              {appSettings?.support_email ? (
                <Pressable
                  onPress={() =>
                    void openSafeExternalUrl(`mailto:${appSettings.support_email}`)
                  }
                  className="flex-row items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2"
                >
                  <Mail color="#334155" size={14} />
                  <Text className="text-xs font-extrabold text-slate-700">
                    Support
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => router.push('/legal?tab=privacy' as Href)}
                className="flex-row items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2"
              >
                <Shield color="#334155" size={14} />
                <Text className="text-xs font-extrabold text-slate-700">
                  Privacy & Terms
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
