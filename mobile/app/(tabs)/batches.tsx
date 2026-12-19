import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  PlayCircle,
  Radio,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react-native';
import { ContinueWatchingBar } from '@/components/ContinueWatchingBar';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { api } from '@/lib/api';
import {
  extractValidityFromCourse,
  formatValidityLabel,
  getEnrollmentValidityInfo,
} from '@/lib/courseValidity';
import {
  dismissWatchProgress,
  getLatestIncompleteWatch,
  type WatchProgressItem,
} from '@/lib/watchProgress';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, LiveSession } from '@/types';

const WATCHED_KEY = 'techstood_watched_lessons_v1';

interface EnrolledBatchRow {
  course: Course;
  enrolledAt: string;
  expiresAt?: string | null;
}

export default function MyBatchesScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [batches, setBatches] = useState<Course[]>([]);
  const [enrollmentMeta, setEnrollmentMeta] = useState<
    Record<string, { enrolledAt: string; expiresAt?: string | null }>
  >({});
  const [liveCourseIds, setLiveCourseIds] = useState<Set<string>>(new Set());
  const [lessonCounts, setLessonCounts] = useState<Record<string, number>>({});
  const [watchedByCourse, setWatchedByCourse] = useState<
    Record<string, number>
  >({});
  const [searchQuery, setSearchQuery] = useState('');
  const [resumeItem, setResumeItem] = useState<WatchProgressItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const role = profile?.role ?? 'student';
  const isAdmin = role === 'admin';
  const isTeacher = role === 'teacher';

  const loadBatches = useCallback(async () => {
    try {
      if (!profile?.id) {
        setBatches([]);
        return;
      }

      const [countsRes, liveRes, watchedRaw, latestResume] = await Promise.all([
        api
          .get<{ lessonCounts: Record<string, number> }>(
            '/api/videos/course-counts',
          )
          .catch(() => ({ lessonCounts: {} })),
        supabase
          .from('live_sessions')
          .select('course_id')
          .eq('status', 'live'),
        AsyncStorage.getItem(WATCHED_KEY),
        getLatestIncompleteWatch(profile.id),
      ]);
      setResumeItem(latestResume);

      setLessonCounts(countsRes.lessonCounts ?? {});
      setLiveCourseIds(
        new Set(
          ((liveRes.data as Array<Pick<LiveSession, 'course_id'>>) ?? []).map(
            (s) => s.course_id,
          ),
        ),
      );

      let loadedCourses: Course[] = [];

      if (isAdmin) {
        const { data } = await supabase
          .from('courses')
          .select(
            '*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
          .order('created_at', { ascending: false });
        loadedCourses = (data as unknown as Course[]) ?? [];
      } else if (isTeacher) {
        const [{ data: leadData }, { data: coData }] = await Promise.all([
          supabase
            .from('courses')
            .select(
              '*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
            )
            .eq('teacher_id', profile.id)
            .order('created_at', { ascending: false }),
          supabase
            .from('course_teachers')
            .select(
              'course:courses(*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url))',
            )
            .eq('teacher_id', profile.id),
        ]);

        const merged = new Map<string, Course>();
        for (const c of (leadData as unknown as Course[]) ?? []) {
          merged.set(c.id, c);
        }
        for (const row of (coData as unknown as Array<{
          course: Course | null;
        }>) ?? []) {
          if (row.course) {
            merged.set(row.course.id, row.course);
          }
        }
        loadedCourses = Array.from(merged.values());
      } else {
        const { data } = await supabase
          .from('enrollments')
          .select(
            'enrolled_at, expires_at, course:courses(*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url))',
          )
          .eq('user_id', profile.id)
          .eq('status', 'active')
          .order('enrolled_at', { ascending: false });

        // Fallback if expires_at column hasn't been added yet
        let rows = (data as unknown as Array<{
          enrolled_at: string;
          expires_at?: string | null;
          course: Course | null;
        }>) ?? null;

        if (!rows) {
          const fallbackRes = await supabase
            .from('enrollments')
            .select(
              'enrolled_at, course:courses(*, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url))',
            )
            .eq('user_id', profile.id)
            .eq('status', 'active')
            .order('enrolled_at', { ascending: false });
          rows =
            (fallbackRes.data as unknown as Array<{
              enrolled_at: string;
              course: Course | null;
            }>) ?? [];
        }

        const metaMap: Record<
          string,
          { enrolledAt: string; expiresAt?: string | null }
        > = {};
        const validRows: EnrolledBatchRow[] = [];

        for (const r of rows) {
          if (!r.course) continue;
          validRows.push({
            course: r.course,
            enrolledAt: r.enrolled_at,
            expiresAt: r.expires_at ?? null,
          });
          metaMap[r.course.id] = {
            enrolledAt: r.enrolled_at,
            expiresAt: r.expires_at ?? null,
          };
        }

        loadedCourses = validRows.map((v) => v.course);
        setEnrollmentMeta(metaMap);
      }

      setBatches(loadedCourses);

      // Compute per-course watched count using watched lesson IDs
      if (watchedRaw && loadedCourses.length > 0) {
        try {
          const watchedIds = JSON.parse(watchedRaw) as string[];
          if (watchedIds.length > 0) {
            const { data: watchedLessons } = await supabase
              .from('recorded_lessons')
              .select('id, course_id')
              .in('id', watchedIds);
            const map: Record<string, number> = {};
            for (const item of (watchedLessons as Array<{
              id: string;
              course_id: string;
            }>) ?? []) {
              map[item.course_id] = (map[item.course_id] ?? 0) + 1;
            }
            setWatchedByCourse(map);
          }
        } catch {
          // ignore corrupt watched cache
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin, isTeacher, profile?.id]);

  useFocusEffect(
    useCallback(() => {
      loadBatches();
    }, [loadBatches]),
  );

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter((b) => {
      const { cleanDescription } = extractValidityFromCourse(b);
      return (
        b.title.toLowerCase().includes(q) ||
        cleanDescription.toLowerCase().includes(q) ||
        (b.teacher?.full_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [batches, searchQuery]);

  const togglePublish = async (course: Course) => {
    if (!isAdmin) return;
    const { error } = await supabase
      .from('courses')
      .update({ is_published: !course.is_published })
      .eq('id', course.id);

    if (error) {
      Alert.alert('Update Error', error.message);
      return;
    }

    setBatches((prev) =>
      prev.map((c) =>
        c.id === course.id ? { ...c, is_published: !c.is_published } : c,
      ),
    );
  };

  return (
    <ResponsiveShell
      title={
        isAdmin
          ? 'All Platform Batches'
          : isTeacher
            ? 'Assigned Batches'
            : 'My Courses & Batches'
      }
      subtitle={
        isAdmin
          ? 'Manage & publish institute batches'
          : isTeacher
            ? 'Batches assigned to you by Admin'
            : 'Continue live classes, lectures, notes & tests'
      }
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadBatches();
            }}
            tintColor="#D9232D"
          />
        }
      >
        <View className="mx-auto w-full max-w-6xl">
          {/* Student Hero Learning Strip + Search */}
          {batches.length > 0 ? (
            <View className="mb-4 gap-3">
              {!isAdmin && !isTeacher ? (
                <View className="flex-row items-center justify-between rounded-2xl bg-brand-indigo px-4 py-3.5 shadow-sm">
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Sparkles color="#F59E0B" size={14} />
                      <Text className="text-[10px] font-extrabold uppercase tracking-wider text-brand-saffron">
                        Active Study Shelf
                      </Text>
                    </View>
                    <Text className="mt-1 text-base font-extrabold text-white">
                      {batches.length}{' '}
                      {batches.length === 1 ? 'Enrolled Batch' : 'Enrolled Batches'}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <View className="rounded-xl bg-white/10 px-3 py-1.5">
                      <Text className="text-xs font-extrabold text-white">
                        {liveCourseIds.size} Live
                      </Text>
                    </View>
                  </View>
                </View>
              ) : null}

              <View className="flex-row items-center rounded-2xl border border-slate-200 bg-white px-3.5 shadow-sm">
                <Search color="#64748B" size={16} />
                <TextInput
                  className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
                  placeholder="Search your batches or teachers..."
                  placeholderTextColor="#94A3B8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
              </View>
            </View>
          ) : null}

          {!isAdmin && !isTeacher && resumeItem ? (
            <ContinueWatchingBar
              item={resumeItem}
              onDismiss={(key) => {
                setResumeItem(null);
                void dismissWatchProgress(profile?.id, key);
              }}
            />
          ) : null}

          {loading ? (
            <View className="items-center py-14">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : filteredBatches.length === 0 ? (
            <View className="items-center rounded-3xl border border-brand-border bg-white p-8 shadow-sm">
              <BookOpen color="#94A3B8" size={38} />
              <Text className="mt-3 text-base font-extrabold text-brand-ink">
                {searchQuery.trim()
                  ? 'No Matching Batches'
                  : isAdmin
                    ? 'No Batches Created Yet'
                    : isTeacher
                      ? 'No Batches Assigned Yet'
                      : 'No Enrolled Courses Yet'}
              </Text>
              <Text className="mt-1 text-center text-xs leading-5 text-brand-muted">
                {searchQuery.trim()
                  ? 'Try clearing your search filter.'
                  : isAdmin
                    ? 'Create a batch and assign a teacher from the Admin Dashboard.'
                    : isTeacher
                      ? 'An administrator will assign batches to you. You will receive a notification once assigned.'
                      : 'Browse Featured Batches on Home and enroll to unlock live classes, recorded lectures, PDFs, and Testbook-style mock tests.'}
              </Text>
              {!isTeacher && !searchQuery.trim() ? (
                <Pressable
                  onPress={() => router.replace('/' as Href)}
                  className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
                >
                  <Text className="text-xs font-extrabold uppercase text-white">
                    {isAdmin ? 'Open Admin Panel' : 'Explore Courses'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View className="gap-4 md:flex-row md:flex-wrap">
              {filteredBatches.map((course) => {
                const { validityDays, cleanDescription } =
                  extractValidityFromCourse(course);
                const meta = enrollmentMeta[course.id];
                const validity =
                  !isAdmin && !isTeacher
                    ? getEnrollmentValidityInfo({
                        courseValidityDays: validityDays,
                        courseDescription: course.description,
                        enrolledAt: meta?.enrolledAt,
                        expiresAt: meta?.expiresAt,
                      })
                    : null;

                const isLiveNow = liveCourseIds.has(course.id);
                const totalLessons = lessonCounts[course.id] ?? 0;
                const watchedCount = Math.min(
                  totalLessons,
                  watchedByCourse[course.id] ?? 0,
                );
                const progressPct =
                  totalLessons > 0
                    ? Math.round((watchedCount / totalLessons) * 100)
                    : 0;

                return (
                  <View
                    key={course.id}
                    className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:w-[48.5%] lg:w-[32%]"
                  >
                    {/* Visual Header Cover */}
                    <Pressable
                      onPress={() => router.push(`/course/${course.id}` as Href)}
                      className="relative h-36 w-full bg-brand-indigo"
                    >
                      {course.thumbnail_url ? (
                        <Image
                          source={{ uri: course.thumbnail_url }}
                          style={{ width: '100%', height: '100%' }}
                          className="h-full w-full"
                          resizeMode="cover"
                        />
                      ) : (
                        <View className="flex-1 justify-between bg-brand-indigo p-4">
                          <View className="flex-row items-center justify-between">
                            <View className="rounded-full bg-white/15 px-2.5 py-1">
                              <Text className="text-[10px] font-extrabold uppercase text-brand-saffron">
                                {Number(course.price) === 0
                                  ? 'Free Batch'
                                  : 'Premium Batch'}
                              </Text>
                            </View>
                          </View>
                          <Text
                            numberOfLines={2}
                            className="text-lg font-extrabold text-white"
                          >
                            {course.title}
                          </Text>
                        </View>
                      )}

                      {/* Status Badges */}
                      <View className="absolute left-3 top-3 flex-row gap-1.5">
                        {isLiveNow ? (
                          <View className="flex-row items-center gap-1 rounded-full bg-brand-crimson px-2.5 py-1 shadow-sm">
                            <Radio color="#FFFFFF" size={11} />
                            <Text className="text-[10px] font-extrabold uppercase text-white">
                              LIVE NOW
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View className="absolute right-3 top-3">
                        {validity ? (
                          <View
                            className={`flex-row items-center gap-1 rounded-full px-2.5 py-1 ${
                              validity.isExpired
                                ? 'bg-red-600'
                                : 'bg-emerald-600'
                            }`}
                          >
                            <Calendar color="#FFFFFF" size={11} />
                            <Text className="text-[10px] font-extrabold text-white">
                              {validity.badgeText}
                            </Text>
                          </View>
                        ) : (
                          <View
                            className={`rounded-full px-2.5 py-1 ${
                              course.is_published
                                ? 'bg-emerald-600'
                                : 'bg-amber-500'
                            }`}
                          >
                            <Text className="text-[10px] font-extrabold uppercase text-white">
                              {course.is_published ? 'Published' : 'Draft'}
                            </Text>
                          </View>
                        )}
                      </View>
                    </Pressable>

                    {/* Body */}
                    <View className="p-4">
                      <Text
                        numberOfLines={1}
                        className="text-base font-extrabold text-brand-ink"
                      >
                        {course.title}
                      </Text>

                      <Text
                        numberOfLines={2}
                        className="mt-1 text-xs leading-4 text-slate-500"
                      >
                        {cleanDescription ||
                          'Structured Live Classes, Recorded Lectures, PDFs & Test Series'}
                      </Text>

                      <View className="mt-3 flex-row items-center justify-between">
                        <View className="flex-row items-center gap-1.5">
                          <UserCheck color="#475569" size={13} />
                          <Text
                            numberOfLines={1}
                            className="text-xs font-bold text-slate-700"
                          >
                            {course.teacher?.full_name || 'TechStood Faculty'}
                          </Text>
                        </View>
                        <Text className="text-[11px] font-bold text-slate-500">
                          {formatValidityLabel(validityDays)}
                        </Text>
                      </View>

                      {/* Progress Bar for Students */}
                      {!isAdmin && !isTeacher ? (
                        <View className="mt-3 rounded-xl bg-slate-50 p-2.5">
                          <View className="flex-row items-center justify-between">
                            <Text className="text-[10px] font-extrabold uppercase text-slate-500">
                              Course Progress
                            </Text>
                            <Text className="text-[11px] font-extrabold text-brand-indigo">
                              {watchedCount}/{totalLessons} Lectures (
                              {progressPct}%)
                            </Text>
                          </View>
                          <View className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <View
                              style={{ width: `${progressPct}%` }}
                              className="h-full rounded-full bg-brand-success"
                            />
                          </View>
                        </View>
                      ) : null}

                      {/* Quick Action Shortcuts */}
                      <View className="mt-3.5 flex-row gap-2">
                        <Pressable
                          onPress={() =>
                            router.push(`/course/${course.id}` as Href)
                          }
                          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-crimson py-2.5 active:opacity-90"
                        >
                          <PlayCircle color="#FFFFFF" size={15} />
                          <Text className="text-xs font-extrabold text-white">
                            {validity?.isExpired
                              ? 'Renew Access'
                              : isTeacher
                                ? 'Manage Batch'
                                : 'Start Studying'}
                          </Text>
                        </Pressable>

                        {!isAdmin && !isTeacher ? (
                          <>
                            <Pressable
                              onPress={() =>
                                router.push({
                                  pathname: '/course/[courseId]',
                                  params: { courseId: course.id, tab: 'notes' },
                                } as Href)
                              }
                              accessibilityLabel="Open PDF Notes"
                              className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"
                            >
                              <FileText color="#0F172A" size={16} />
                            </Pressable>
                            <Pressable
                              onPress={() =>
                                router.push({
                                  pathname: '/course/[courseId]',
                                  params: { courseId: course.id, tab: 'tests' },
                                } as Href)
                              }
                              accessibilityLabel="Open Mock Tests"
                              className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"
                            >
                              <ClipboardCheck color="#0F172A" size={16} />
                            </Pressable>
                          </>
                        ) : isAdmin ? (
                          <Pressable
                            onPress={() => togglePublish(course)}
                            className="flex-row items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                          >
                            <CheckCircle2
                              color={course.is_published ? '#059669' : '#B45309'}
                              size={14}
                            />
                            <Text className="text-xs font-extrabold text-brand-ink">
                              {course.is_published ? 'Live' : 'Draft'}
                            </Text>
                          </Pressable>
                        ) : (
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/studio',
                                params: { tab: 'live', courseId: course.id },
                              } as Href)
                            }
                            className="flex-row items-center justify-center gap-1 rounded-xl bg-brand-indigo px-3 py-2.5"
                          >
                            <Radio color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              Studio
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
