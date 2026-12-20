import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Play,
  Search,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { readFastCache, writeFastCache } from '@/lib/fastCache';
import { supabase } from '@/lib/supabase';
import { readAllTestDrafts, type MockTestDraft } from '@/lib/testDrafts';
import {
  TEST_CATEGORY_OPTIONS,
  extractTestMetadata,
  getTestCategoryMeta,
  type TestCategory,
} from '@/lib/testConfig';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, MockAttempt, MockTest } from '@/types';

const TESTS_CACHE_KEY = 'techstood_tests_tab_v1';

interface CachedTestsPayload {
  tests: MockTest[];
  courses: Record<string, { id: string; title: string; price: number }>;
  enrolledIds: string[];
  attemptsByTest: Record<string, MockAttempt>;
}

const formatDraftLeft = (secs: number) => {
  const safe = Math.max(0, Math.floor(secs));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export default function MockTestsTabScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const role = profile?.role ?? 'student';
  const isStaff = role === 'admin' || role === 'teacher';

  const [tests, setTests] = useState<MockTest[]>([]);
  const [coursesMap, setCoursesMap] = useState<
    Record<string, { id: string; title: string; price: number }>
  >({});
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set());
  const [attemptsByTest, setAttemptsByTest] = useState<
    Record<string, MockAttempt>
  >({});
  const [draftsByTest, setDraftsByTest] = useState<
    Record<string, MockTestDraft>
  >({});
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TestCategory>(
    'all',
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadTestsData = useCallback(async () => {
    const cacheKey = `${TESTS_CACHE_KEY}:${profile?.id || 'anon'}`;
    try {
      const cached = await readFastCache<CachedTestsPayload>(cacheKey);
      if (cached) {
        setTests(cached.tests);
        setCoursesMap(cached.courses);
        setEnrolledIds(new Set(cached.enrolledIds));
        setAttemptsByTest(cached.attemptsByTest);
        setLoading(false);
      }

      const [testsRes, coursesRes, enrollRes, attemptsRes, drafts] =
        await Promise.all([
          supabase
            .from('mock_tests')
            .select('*')
            .eq('is_published', true)
            .order('created_at', { ascending: false })
            .limit(60),
          supabase.from('courses').select('id, title, price'),
          profile?.id
            ? supabase
                .from('enrollments')
                .select('course_id')
                .eq('user_id', profile.id)
                .eq('status', 'active')
            : Promise.resolve({ data: [] as Array<{ course_id: string }> }),
          profile?.id
            ? supabase
                .from('mock_attempts')
                .select('*')
                .eq('user_id', profile.id)
                .order('submitted_at', { ascending: false })
                .limit(100)
            : Promise.resolve({ data: [] as MockAttempt[] }),
          readAllTestDrafts(profile?.id),
        ]);

      const nextTests = (testsRes.data as MockTest[]) ?? [];
      const nextCourses: Record<
        string,
        { id: string; title: string; price: number }
      > = {};
      for (const c of (coursesRes.data as Array<{
        id: string;
        title: string;
        price: number;
      }>) ?? []) {
        nextCourses[c.id] = c;
      }
      const nextEnrolledArr = (
        (enrollRes.data as Array<{ course_id: string }>) ?? []
      ).map((r) => r.course_id);
      const nextAttempts: Record<string, MockAttempt> = {};
      for (const att of (attemptsRes.data as MockAttempt[]) ?? []) {
        if (!nextAttempts[att.test_id]) {
          nextAttempts[att.test_id] = att;
        }
      }

      setTests(nextTests);
      setCoursesMap(nextCourses);
      setEnrolledIds(new Set(nextEnrolledArr));
      setAttemptsByTest(nextAttempts);
      setDraftsByTest(drafts);

      void writeFastCache<CachedTestsPayload>(cacheKey, {
        tests: nextTests,
        courses: nextCourses,
        enrolledIds: nextEnrolledArr,
        attemptsByTest: nextAttempts,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadTestsData();
    }, [loadTestsData]),
  );

  const filteredTests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tests.filter((t) => {
      const meta = extractTestMetadata(t);
      if (categoryFilter !== 'all' && meta.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const courseName = (coursesMap[t.course_id]?.title ?? '').toLowerCase();
        const matchesTitle = t.title.toLowerCase().includes(q);
        const matchesSubjects = meta.subjects.some((s) =>
          s.toLowerCase().includes(q),
        );
        if (!matchesTitle && !courseName.includes(q) && !matchesSubjects) {
          return false;
        }
      }
      return true;
    });

    return [
      ...list.filter((t) => extractTestMetadata(t).isFeatured),
      ...list.filter((t) => !extractTestMetadata(t).isFeatured),
    ];
  }, [categoryFilter, coursesMap, searchQuery, tests]);

  return (
    <ResponsiveShell
      title="Mock Tests & CBT Series"
      subtitle="Topic, Chapter, Sectional & Full Tests with AI Solutions"
    >
      <View className="border-b border-brand-border bg-white px-4 py-3">
        <View className="mx-auto w-full max-w-5xl">
          <View className="flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
            <Search color="#64748B" size={16} />
            <TextInput
              className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
              placeholder="Search mock tests, subjects, or batches..."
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
                { id: 'all', label: `All (${tests.length})` },
                ...TEST_CATEGORY_OPTIONS.map((c) => ({
                  id: c.id,
                  label: c.label,
                })),
              ] as const
            ).map((chip) => {
              const active = categoryFilter === chip.id;
              return (
                <Pressable
                  key={chip.id}
                  onPress={() => setCategoryFilter(chip.id)}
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
              void loadTestsData();
            }}
            tintColor="#D9232D"
          />
        }
      >
        <View className="mx-auto w-full max-w-5xl">
          {/* Suggested Next Test / Resume In-Progress Test Banner */}
          {(() => {
            const activeDraft = Object.values(draftsByTest)
              .filter((d) => d && d.remainingSeconds > 0)
              .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
            if (!activeDraft) return null;
            const draftTest = tests.find((t) => t.id === activeDraft.testId);
            return (
              <View className="mb-4">
                <View className="mb-2 flex-row items-center gap-2">
                  <View className="h-4 w-1 rounded-full bg-brand-indigo" />
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-brand-ink">
                    Suggested Next Test
                  </Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push(
                      `/course/test/${activeDraft.testId}?mode=resume` as Href,
                    )
                  }
                  className="flex-row items-center justify-between rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-sm"
                >
                  <View className="flex-1 pr-3">
                    <Text
                      numberOfLines={2}
                      className="text-sm font-extrabold text-brand-ink"
                    >
                      {activeDraft.title || draftTest?.title || 'Paused Mock Test'}
                    </Text>
                    <Text className="mt-1 text-xs font-semibold text-slate-600">
                      Q {(activeDraft.currentIdx ?? 0) + 1} •{' '}
                      {formatDraftLeft(activeDraft.remainingSeconds)} left
                    </Text>
                  </View>
                  <Text className="text-xs font-extrabold text-brand-indigo">
                    Resume Test
                  </Text>
                </Pressable>
              </View>
            );
          })()}

          {loading ? (
            <View className="items-center py-12">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : filteredTests.length === 0 ? (
            <View className="items-center rounded-3xl border border-brand-border bg-white p-8">
              <ClipboardCheck color="#94A3B8" size={34} />
              <Text className="mt-3 text-base font-extrabold text-brand-ink">
                No Mock Tests Found
              </Text>
              <Text className="mt-1 text-center text-xs text-brand-muted">
                {tests.length === 0
                  ? 'Published mock tests will appear here immediately.'
                  : 'Try switching category filter or clearing your search.'}
              </Text>
            </View>
          ) : (
            <View className="gap-3 md:flex-row md:flex-wrap">
              {filteredTests.map((t) => {
                const meta = extractTestMetadata(t);
                const catMeta = getTestCategoryMeta(meta.category);
                const courseInfo = coursesMap[t.course_id] as
                  | Pick<Course, 'id' | 'title' | 'price'>
                  | undefined;
                const canAttempt =
                  isStaff ||
                  enrolledIds.has(t.course_id) ||
                  Number(courseInfo?.price ?? 0) === 0;
                const attempt = attemptsByTest[t.id];
                const draft = draftsByTest[t.id];
                const hasActiveDraft = Boolean(draft && draft.remainingSeconds > 0);

                return (
                  <Pressable
                    key={t.id}
                    onPress={() => {
                      if (canAttempt) {
                        router.push(
                          (hasActiveDraft
                            ? `/course/test/${t.id}?mode=resume`
                            : `/course/test/${t.id}`) as Href,
                        );
                      } else {
                        router.push(`/course/${t.course_id}` as Href);
                      }
                    }}
                    className="rounded-3xl border border-brand-border bg-white p-4 shadow-sm md:w-[48%]"
                  >
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <View className="flex-row flex-wrap items-center gap-1.5">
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
                        {meta.isFeatured ? (
                          <View className="rounded-full bg-brand-saffron px-2 py-0.5">
                            <Text className="text-[9px] font-extrabold uppercase text-brand-ink">
                              ★ POPULAR
                            </Text>
                          </View>
                        ) : null}
                        {meta.isCertificationTest ? (
                          <View className="rounded-full bg-amber-100 px-2 py-0.5">
                            <Text className="text-[9px] font-extrabold uppercase text-amber-800">
                              CERTIFICATION • {meta.passingPercent}%+
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {attempt ? (
                        <View className="flex-row items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5">
                          <CheckCircle2 color="#059669" size={11} />
                          <Text className="text-[10px] font-extrabold text-brand-success">
                            {attempt.score} ({attempt.accuracy}%)
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Text className="mt-2.5 text-base font-extrabold text-brand-ink">
                      {t.title}
                    </Text>
                    <Text className="mt-0.5 text-xs font-semibold text-brand-muted">
                      {courseInfo?.title ?? 'TechStood Test Series'}
                    </Text>

                    {meta.subjects.length > 0 ? (
                      <View className="mt-2 flex-row flex-wrap gap-1">
                        {meta.subjects.slice(0, 4).map((sub) => (
                          <View
                            key={sub}
                            className="rounded-md bg-indigo-50 px-2 py-0.5"
                          >
                            <Text className="text-[10px] font-bold text-brand-indigo">
                              {sub}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    <View className="mt-3 flex-row flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <View className="flex-row items-center gap-3">
                        <View className="flex-row items-center gap-1">
                          <Clock color="#64748B" size={12} />
                          <Text className="text-[11px] font-bold text-slate-600">
                            {t.duration_minutes}m
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-1">
                          <Award color="#D9232D" size={12} />
                          <Text className="text-[11px] font-bold text-slate-600">
                            +{t.positive_marks} / -{t.negative_marks}
                          </Text>
                        </View>
                      </View>

                      {hasActiveDraft && canAttempt ? (
                        <View className="flex-row items-center gap-1.5">
                          <Pressable
                            onPress={() =>
                              router.push(
                                `/course/test/${t.id}?mode=resume` as Href,
                              )
                            }
                            className="flex-row items-center gap-1 rounded-xl bg-amber-500 px-3 py-2"
                          >
                            <Play color="#FFFFFF" size={11} fill="#FFFFFF" />
                            <Text className="text-[11px] font-extrabold text-white">
                              Resume Test (Q {(draft?.currentIdx ?? 0) + 1} •{' '}
                              {formatDraftLeft(draft?.remainingSeconds ?? 0)})
                            </Text>
                          </Pressable>
                          {attempt ? (
                            <Pressable
                              onPress={() =>
                                router.push(
                                  `/course/test/${t.id}?mode=analysis` as Href,
                                )
                              }
                              className="rounded-xl border border-brand-indigo bg-indigo-50 px-3 py-2"
                            >
                              <Text className="text-[11px] font-extrabold text-brand-indigo">
                                Analysis
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : attempt && canAttempt ? (
                        <View className="flex-row items-center gap-1.5">
                          <Pressable
                            onPress={() =>
                              router.push(
                                `/course/test/${t.id}?mode=reattempt` as Href,
                              )
                            }
                            className="rounded-xl bg-brand-crimson px-3 py-2"
                          >
                            <Text className="text-[11px] font-extrabold text-white">
                              Reattempt
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() =>
                              router.push(
                                `/course/test/${t.id}?mode=analysis` as Href,
                              )
                            }
                            className="rounded-xl border border-brand-indigo bg-indigo-50 px-3 py-2"
                          >
                            <Text className="text-[11px] font-extrabold text-brand-indigo">
                              Analysis
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3.5 py-2">
                          <Play color="#FFFFFF" size={11} fill="#FFFFFF" />
                          <Text className="text-[11px] font-extrabold text-white">
                            {canAttempt ? 'Attempt Now' : 'Unlock Batch'}
                          </Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
