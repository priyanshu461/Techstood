import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BookOpen,
  CheckCircle2,
  Flame,
  PlusCircle,
  Radio,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, LiveSession } from '@/types';

type FilterChip = 'all' | 'live' | 'free' | 'enrolled';

export default function HomeScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [courses, setCourses] = useState<Course[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterChip>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadMarketplace = useCallback(async () => {
    try {
      const [coursesRes, sessionsRes, enrollmentsRes] = await Promise.all([
        supabase
          .from('courses')
          .select(
            'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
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
      ]);

      if (coursesRes.data) {
        setCourses(coursesRes.data as unknown as Course[]);
      }
      if (sessionsRes.data) {
        setLiveSessions(sessionsRes.data as unknown as LiveSession[]);
      }
      if (enrollmentsRes.data) {
        setEnrolledIds(
          new Set(enrollmentsRes.data.map((row) => row.course_id)),
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  const liveNowSessions = useMemo(
    () => liveSessions.filter((s) => s.status === 'live'),
    [liveSessions],
  );

  const filteredCourses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return courses.filter((course) => {
      if (
        !course.is_published &&
        profile?.role === 'student' &&
        !enrolledIds.has(course.id)
      ) {
        return false;
      }

      if (query) {
        const matchesTitle = course.title.toLowerCase().includes(query);
        const matchesDesc = (course.description ?? '')
          .toLowerCase()
          .includes(query);
        if (!matchesTitle && !matchesDesc) return false;
      }

      if (activeFilter === 'free') return Number(course.price) === 0;
      if (activeFilter === 'enrolled') return enrolledIds.has(course.id);
      if (activeFilter === 'live') {
        return liveNowSessions.some((s) => s.course_id === course.id);
      }
      return true;
    });
  }, [
    activeFilter,
    courses,
    enrolledIds,
    liveNowSessions,
    profile?.role,
    searchQuery,
  ]);

  const isTeacherOrAdmin =
    profile?.role === 'teacher' || profile?.role === 'admin';

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      {/* Bhaskar + Careerwill Editorial Masthead */}
      <View className="border-b border-brand-border bg-white px-4 py-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-brand-crimson">
              <Flame color="#FFFFFF" size={20} />
            </View>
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
            {isTeacherOrAdmin ? (
              <Pressable
                onPress={() => router.push('/studio')}
                className="flex-row items-center gap-1 rounded-full bg-brand-indigo px-3 py-1.5"
              >
                <PlusCircle color="#FFFFFF" size={14} />
                <Text className="text-xs font-extrabold text-white">Studio</Text>
              </Pressable>
            ) : null}

            <View className="flex-row items-center gap-1 rounded-full bg-red-50 px-2.5 py-1.5">
              <Radio color="#D9232D" size={13} />
              <Text className="text-[11px] font-extrabold text-brand-crimson">
                {liveNowSessions.length} LIVE
              </Text>
            </View>
          </View>
        </View>

        {/* Search Input */}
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

        {/* Category Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-3"
          contentContainerStyle={{ gap: 8 }}
        >
          {(
            [
              { id: 'all', label: 'All Batches' },
              { id: 'live', label: 'Live Now' },
              { id: 'enrolled', label: 'My Batches' },
              { id: 'free', label: 'Free Demo' },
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
              loadMarketplace();
            }}
            tintColor="#D9232D"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Teacher / Admin Quick Banner */}
        {isTeacherOrAdmin ? (
          <Pressable
            onPress={() => router.push('/studio')}
            className="mb-4 flex-row items-center justify-between rounded-2xl border border-amber-300 bg-brand-saffronSoft p-4"
          >
            <View className="flex-1 pr-3">
              <Text className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                {profile?.role?.toUpperCase()} MODE ACTIVE
              </Text>
              <Text className="mt-0.5 text-base font-extrabold text-brand-ink">
                Open Teacher Studio
              </Text>
              <Text className="mt-0.5 text-xs text-slate-700">
                Create batches, schedule LiveKit rooms & upload VOD lectures.
              </Text>
            </View>
            <View className="rounded-xl bg-brand-indigo px-3.5 py-2.5">
              <Text className="text-xs font-extrabold text-white">Manage</Text>
            </View>
          </Pressable>
        ) : null}

        {/* Live & Upcoming Ticker Section */}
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
                const canEnter =
                  isTeacherOrAdmin || enrolledIds.has(session.course_id);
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
                        {canEnter ? 'Join Classroom →' : 'Enroll to Join →'}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Featured Batches Section */}
        <View className="mb-3 flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5">
            <Sparkles color="#D9232D" size={16} />
            <Text className="text-base font-extrabold text-brand-ink">
              Featured Batches
            </Text>
          </View>
          <Text className="text-xs font-bold text-brand-muted">
            {filteredCourses.length} batches
          </Text>
        </View>

        {loading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : filteredCourses.length === 0 ? (
          <View className="items-center rounded-2xl border border-brand-border bg-white p-6">
            <BookOpen color="#94A3B8" size={32} />
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              No Batches Found
            </Text>
            <Text className="mt-1 text-center text-xs text-brand-muted">
              {isTeacherOrAdmin
                ? 'Tap "Open Teacher Studio" above to publish your first batch!'
                : 'Published batches will appear here once teachers add them.'}
            </Text>
          </View>
        ) : (
          filteredCourses.map((course) => {
            const isEnrolled = enrolledIds.has(course.id);
            const isFree = Number(course.price) === 0;
            return (
              <Pressable
                key={course.id}
                onPress={() => router.push(`/course/${course.id}`)}
                className="mb-4 overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm"
              >
                {/* Cover Banner */}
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
                          TARGET BATCH 2026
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

                  {/* Top-Right Status Badge */}
                  <View className="absolute right-3 top-3 flex-row gap-1.5">
                    {!course.is_published ? (
                      <View className="rounded-full bg-slate-900/80 px-2.5 py-1">
                        <Text className="text-[10px] font-extrabold uppercase text-amber-300">
                          DRAFT
                        </Text>
                      </View>
                    ) : null}
                    {isEnrolled ? (
                      <View className="flex-row items-center gap-1 rounded-full bg-brand-success px-2.5 py-1">
                        <CheckCircle2 color="#FFFFFF" size={12} />
                        <Text className="text-[10px] font-extrabold uppercase text-white">
                          ENROLLED
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Card Body */}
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

                  <View className="mt-3 flex-row items-center gap-1.5">
                    <UserCheck color="#64748B" size={14} />
                    <Text className="text-xs font-semibold text-slate-700">
                      Faculty: {course.teacher?.full_name || 'TechStood Educator'}
                    </Text>
                  </View>

                  <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-3">
                    <View>
                      <Text className="text-[10px] font-bold uppercase text-brand-muted">
                        Batch Fee
                      </Text>
                      <Text className="text-xl font-extrabold text-brand-ink">
                        {isFree ? 'FREE' : `₹${Number(course.price).toLocaleString('en-IN')}`}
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
