import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import {
  Award,
  ClipboardCheck,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { supabase } from '@/lib/supabase';
import {
  TEST_CATEGORY_OPTIONS,
  encodeTestDescriptionWithMeta,
  extractTestMetadata,
  getTestCategoryMeta,
  type TestCategory,
} from '@/lib/testConfig';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, MockTest } from '@/types';

export default function AdminTestManagerScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';

  const [tests, setTests] = useState<MockTest[]>([]);
  const [courses, setCourses] = useState<Array<Pick<Course, 'id' | 'title'>>>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Create New Test Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newCourseId, setNewCourseId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState<TestCategory>('full');
  const [newSubjects, setNewSubjects] = useState('');
  const [newDuration, setNewDuration] = useState('30');
  const [newPosMarks, setNewPosMarks] = useState('4');
  const [newNegMarks, setNewNegMarks] = useState('1');
  const [newFeatured, setNewFeatured] = useState(false);
  const [newIsCert, setNewIsCert] = useState(false);
  const [newPassingPct, setNewPassingPct] = useState('60');

  const loadAll = useCallback(async () => {
    try {
      const [testsRes, coursesRes] = await Promise.all([
        supabase
          .from('mock_tests')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('courses')
          .select('id, title')
          .order('created_at', { ascending: false }),
      ]);
      const nextCourses =
        (coursesRes.data as Array<Pick<Course, 'id' | 'title'>>) ?? [];
      setCourses(nextCourses);
      setTests((testsRes.data as MockTest[]) ?? []);
      if (!newCourseId && nextCourses[0]?.id) {
        setNewCourseId(nextCourses[0].id);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [newCourseId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const courseNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of courses) map[c.id] = c.title;
    return map;
  }, [courses]);

  const stats = useMemo(() => {
    let published = 0;
    let featured = 0;
    let certCount = 0;
    for (const t of tests) {
      if (t.is_published) published++;
      const meta = extractTestMetadata(t);
      if (meta.isFeatured) featured++;
      if (meta.isCertificationTest) certCount++;
    }
    return { total: tests.length, published, featured, certCount };
  }, [tests]);

  const filteredTests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tests.filter((t) => {
      const meta = extractTestMetadata(t);
      if (courseFilter !== 'all' && t.course_id !== courseFilter) return false;
      if (categoryFilter === 'certification' && !meta.isCertificationTest) {
        return false;
      }
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'certification' &&
        meta.category !== categoryFilter
      ) {
        return false;
      }
      if (q) {
        const cName = (courseNameMap[t.course_id] ?? '').toLowerCase();
        if (
          !t.title.toLowerCase().includes(q) &&
          !cName.includes(q) &&
          !meta.subjects.some((s) => s.toLowerCase().includes(q))
        ) {
          return false;
        }
      }
      return true;
    });
  }, [categoryFilter, courseFilter, courseNameMap, searchQuery, tests]);

  const handleTogglePublish = async (test: MockTest) => {
    const next = !test.is_published;
    const { error } = await supabase
      .from('mock_tests')
      .update({ is_published: next })
      .eq('id', test.id);
    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }
    setTests((prev) =>
      prev.map((item) =>
        item.id === test.id ? { ...item, is_published: next } : item,
      ),
    );
  };

  const handleToggleMeta = async (
    test: MockTest,
    field: 'isFeatured' | 'isCertificationTest',
  ) => {
    const meta = extractTestMetadata(test);
    const nextFeatured =
      field === 'isFeatured' ? !meta.isFeatured : meta.isFeatured;
    const nextCert =
      field === 'isCertificationTest'
        ? !meta.isCertificationTest
        : meta.isCertificationTest;
    const nextDesc = encodeTestDescriptionWithMeta({
      cleanDescription: meta.cleanDescription,
      category: meta.category,
      subjects: meta.subjects,
      isFeatured: nextFeatured,
      isCertificationTest: nextCert,
      passingPercent: meta.passingPercent,
    });
    const { error } = await supabase
      .from('mock_tests')
      .update({ description: nextDesc })
      .eq('id', test.id);
    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }
    setTests((prev) =>
      prev.map((item) =>
        item.id === test.id ? { ...item, description: nextDesc } : item,
      ),
    );
  };

  const handleDeleteTest = (test: MockTest) => {
    const doDelete = async () => {
      const { error } = await supabase
        .from('mock_tests')
        .delete()
        .eq('id', test.id);
      if (error) {
        Alert.alert('Delete Failed', error.message);
        return;
      }
      setTests((prev) => prev.filter((item) => item.id !== test.id));
    };
    if (Platform.OS === 'web') {
      void doDelete();
      return;
    }
    Alert.alert('Delete Test?', `Remove "${test.title}" permanently?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void doDelete() },
    ]);
  };

  const handleCreateTest = async () => {
    if (!newCourseId) {
      Alert.alert('Select Batch', 'Please choose a batch for this test.');
      return;
    }
    if (!newTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a mock test title.');
      return;
    }
    setSaving(true);
    try {
      const cleanSubjects = Array.from(
        new Set(
          newSubjects
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      const encodedDesc = encodeTestDescriptionWithMeta({
        cleanDescription: newDesc.trim(),
        category: newCategory,
        subjects: cleanSubjects,
        isFeatured: newFeatured,
        isCertificationTest: newIsCert,
        passingPercent: Math.max(
          1,
          Math.min(100, Math.round(Number(newPassingPct) || 60)),
        ),
      });

      const { data, error } = await supabase
        .from('mock_tests')
        .insert({
          course_id: newCourseId,
          title: newTitle.trim(),
          description: encodedDesc,
          duration_minutes: Math.max(1, Number(newDuration) || 30),
          positive_marks: Math.max(0.5, Number(newPosMarks) || 4),
          negative_marks: Math.max(0, Number(newNegMarks) || 0),
          is_published: true,
          created_by: profile?.id ?? null,
        })
        .select('*')
        .single<MockTest>();

      if (error || !data) {
        Alert.alert('Create Failed', error?.message || 'Unable to save test.');
        return;
      }

      setTests((prev) => [data, ...prev]);
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSubjects('');
      setNewFeatured(false);
      setNewIsCert(false);
      Alert.alert(
        'Test Created',
        'Open Manage Questions in Faculty Studio to add questions.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isStaff) {
    return (
      <ResponsiveShell title="Test Manager">
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-base font-extrabold text-brand-ink">
            Admin / Faculty Access Only
          </Text>
        </View>
      </ResponsiveShell>
    );
  }

  return (
    <ResponsiveShell
      title="Test Manager Hub"
      subtitle="Manage all mock & certification tests across every batch"
      rightSlot={
        <Pressable
          onPress={() => setCreateOpen(true)}
          className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
        >
          <Plus color="#FFFFFF" size={14} />
          <Text className="text-xs font-extrabold text-white">New Test</Text>
        </Pressable>
      }
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAll();
            }}
            tintColor="#D9232D"
          />
        }
      >
        <View className="mx-auto w-full max-w-6xl gap-4">
          {/* KPI Row */}
          <View className="flex-row flex-wrap gap-3">
            {[
              { label: 'Total Tests', value: stats.total, color: '#0F172A' },
              { label: 'Published', value: stats.published, color: '#059669' },
              {
                label: 'Certification',
                value: stats.certCount,
                color: '#B45309',
              },
              { label: 'Featured', value: stats.featured, color: '#D9232D' },
            ].map((kpi) => (
              <View
                key={kpi.label}
                className="min-w-[140px] flex-1 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
              >
                <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                  {kpi.label}
                </Text>
                <Text
                  style={{ color: kpi.color }}
                  className="mt-1 text-2xl font-extrabold"
                >
                  {kpi.value}
                </Text>
              </View>
            ))}
          </View>

          {/* Search & Filters */}
          <View className="rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm">
            <View className="flex-row items-center rounded-xl border border-brand-border bg-slate-50 px-3">
              <Search color="#64748B" size={16} />
              <TextInput
                className="ml-2 flex-1 py-2 text-sm font-medium text-brand-ink"
                placeholder="Search tests by title, subject, or batch..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mt-3"
              contentContainerStyle={{ gap: 6 }}
            >
              {[
                { id: 'all', label: 'All Types' },
                ...TEST_CATEGORY_OPTIONS.map((c) => ({
                  id: c.id,
                  label: c.label,
                })),
                { id: 'certification', label: '★ Certification' },
              ].map((chip) => {
                const active = categoryFilter === chip.id;
                return (
                  <Pressable
                    key={chip.id}
                    onPress={() => setCategoryFilter(chip.id)}
                    className={`rounded-full border px-3 py-1.5 ${
                      active
                        ? 'border-brand-crimson bg-brand-crimson'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-extrabold ${
                        active ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mt-2.5"
              contentContainerStyle={{ gap: 6 }}
            >
              <Pressable
                onPress={() => setCourseFilter('all')}
                className={`rounded-full border px-3 py-1 ${
                  courseFilter === 'all'
                    ? 'border-brand-indigo bg-brand-indigo'
                    : 'border-brand-border bg-white'
                }`}
              >
                <Text
                  className={`text-[11px] font-bold ${
                    courseFilter === 'all' ? 'text-white' : 'text-slate-700'
                  }`}
                >
                  All Batches ({courses.length})
                </Text>
              </Pressable>
              {courses.map((c) => {
                const active = courseFilter === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCourseFilter(c.id)}
                    className={`rounded-full border px-3 py-1 ${
                      active
                        ? 'border-brand-indigo bg-brand-indigo'
                        : 'border-brand-border bg-white'
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-bold ${
                        active ? 'text-white' : 'text-slate-700'
                      }`}
                    >
                      {c.title}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Test Cards / Table List */}
          {loading ? (
            <View className="items-center py-12">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : filteredTests.length === 0 ? (
            <View className="items-center rounded-3xl border border-brand-border bg-white p-10">
              <ClipboardCheck color="#94A3B8" size={34} />
              <Text className="mt-3 text-base font-extrabold text-brand-ink">
                No Tests Match Filters
              </Text>
              <Pressable
                onPress={() => setCreateOpen(true)}
                className="mt-4 rounded-xl bg-brand-crimson px-5 py-2.5"
              >
                <Text className="text-xs font-extrabold text-white">
                  + Create First Test
                </Text>
              </Pressable>
            </View>
          ) : (
            <View className="gap-3">
              {filteredTests.map((t) => {
                const meta = extractTestMetadata(t);
                const catMeta = getTestCategoryMeta(meta.category);
                return (
                  <View
                    key={t.id}
                    className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                  >
                    <View className="flex-row flex-wrap items-start justify-between gap-3">
                      <View className="min-w-[220px] flex-1">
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
                          <View
                            className={`rounded-full px-2 py-0.5 ${
                              t.is_published ? 'bg-emerald-50' : 'bg-slate-100'
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-extrabold ${
                                t.is_published
                                  ? 'text-brand-success'
                                  : 'text-slate-500'
                              }`}
                            >
                              {t.is_published ? 'PUBLISHED' : 'DRAFT'}
                            </Text>
                          </View>
                          {meta.isFeatured ? (
                            <View className="rounded-full bg-brand-saffron px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold text-brand-ink">
                                ★ POPULAR
                              </Text>
                            </View>
                          ) : null}
                          {meta.isCertificationTest ? (
                            <View className="rounded-full bg-amber-100 px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold text-amber-800">
                                CERT • {meta.passingPercent}%+
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text className="mt-2 text-base font-extrabold text-brand-ink">
                          {t.title}
                        </Text>
                        <Text className="mt-0.5 text-xs font-semibold text-brand-muted">
                          Batch: {courseNameMap[t.course_id] ?? 'Unassigned'} •{' '}
                          {t.duration_minutes} mins • +{t.positive_marks} / -
                          {t.negative_marks}
                        </Text>
                      </View>

                      <View className="flex-row flex-wrap items-center gap-1.5">
                        <Pressable
                          onPress={() =>
                            router.push(
                              `/studio?courseId=${t.course_id}&tab=tests` as Href,
                            )
                          }
                          className="flex-row items-center gap-1 rounded-xl bg-brand-indigo px-3 py-2"
                        >
                          <Edit3 color="#FFFFFF" size={13} />
                          <Text className="text-[11px] font-extrabold text-white">
                            Questions
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => void handleTogglePublish(t)}
                          className="h-9 w-9 items-center justify-center rounded-xl border border-brand-border bg-slate-50"
                          accessibilityLabel="Toggle publish"
                        >
                          {t.is_published ? (
                            <Eye color="#059669" size={15} />
                          ) : (
                            <EyeOff color="#64748B" size={15} />
                          )}
                        </Pressable>

                        <Pressable
                          onPress={() => void handleToggleMeta(t, 'isFeatured')}
                          className={`h-9 w-9 items-center justify-center rounded-xl border ${
                            meta.isFeatured
                              ? 'border-amber-300 bg-amber-50'
                              : 'border-brand-border bg-slate-50'
                          }`}
                          accessibilityLabel="Toggle featured"
                        >
                          <Star
                            color={meta.isFeatured ? '#D97706' : '#64748B'}
                            fill={meta.isFeatured ? '#D97706' : 'transparent'}
                            size={15}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() =>
                            void handleToggleMeta(t, 'isCertificationTest')
                          }
                          className={`h-9 w-9 items-center justify-center rounded-xl border ${
                            meta.isCertificationTest
                              ? 'border-amber-400 bg-amber-100'
                              : 'border-brand-border bg-slate-50'
                          }`}
                          accessibilityLabel="Toggle certification test"
                        >
                          <Award
                            color={
                              meta.isCertificationTest ? '#B45309' : '#64748B'
                            }
                            size={15}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => handleDeleteTest(t)}
                          className="h-9 w-9 items-center justify-center rounded-xl bg-red-50"
                          accessibilityLabel="Delete test"
                        >
                          <Trash2 color="#D9232D" size={15} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Create Test Modal */}
      <Modal
        visible={createOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-slate-950/60 p-4">
          <View className="max-h-[90%] w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl">
            <View className="mb-3 flex-row items-center justify-between border-b border-slate-100 pb-3">
              <Text className="text-base font-extrabold text-brand-ink">
                Create Mock / Certification Test
              </Text>
              <Pressable
                onPress={() => setCreateOpen(false)}
                className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
              >
                <X color="#0F172A" size={16} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text className="mb-1 text-[11px] font-bold text-slate-600">
                Select Batch
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, marginBottom: 12 }}
              >
                {courses.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setNewCourseId(c.id)}
                    className={`rounded-full border px-3 py-1.5 ${
                      newCourseId === c.id
                        ? 'border-brand-indigo bg-brand-indigo'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        newCourseId === c.id ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {c.title}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text className="mb-1 text-[11px] font-bold text-slate-600">
                Test Title *
              </Text>
              <TextInput
                value={newTitle}
                onChangeText={setNewTitle}
                placeholder="e.g. Full Polity Mock Test 1"
                className="mb-3 rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-semibold text-brand-ink"
              />

              <Text className="mb-1 text-[11px] font-bold text-slate-600">
                Category
              </Text>
              <View className="mb-3 flex-row flex-wrap gap-1.5">
                {TEST_CATEGORY_OPTIONS.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setNewCategory(c.id)}
                    className={`rounded-xl border px-3 py-1.5 ${
                      newCategory === c.id
                        ? 'border-brand-crimson bg-brand-crimson'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        newCategory === c.id ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text className="mb-1 text-[11px] font-bold text-slate-600">
                Subjects (comma separated)
              </Text>
              <TextInput
                value={newSubjects}
                onChangeText={setNewSubjects}
                placeholder="e.g. HTML, CSS, JavaScript"
                className="mb-3 rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-semibold text-brand-ink"
              />

              <View className="mb-3 flex-row gap-2">
                <View className="flex-1">
                  <Text className="mb-1 text-[11px] font-bold text-slate-600">
                    Duration (min)
                  </Text>
                  <TextInput
                    value={newDuration}
                    onChangeText={setNewDuration}
                    keyboardType="number-pad"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-sm font-bold text-brand-ink"
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[11px] font-bold text-slate-600">
                    +Marks
                  </Text>
                  <TextInput
                    value={newPosMarks}
                    onChangeText={setNewPosMarks}
                    keyboardType="decimal-pad"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-sm font-bold text-brand-ink"
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1 text-[11px] font-bold text-slate-600">
                    -Marks
                  </Text>
                  <TextInput
                    value={newNegMarks}
                    onChangeText={setNewNegMarks}
                    keyboardType="decimal-pad"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-sm font-bold text-brand-ink"
                  />
                </View>
              </View>

              <View className="mb-2 flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <Text className="text-xs font-extrabold text-brand-ink">
                  Featured / Popular Test
                </Text>
                <Switch value={newFeatured} onValueChange={setNewFeatured} />
              </View>

              <View className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-extrabold text-amber-900">
                    Certification Test
                  </Text>
                  <Switch value={newIsCert} onValueChange={setNewIsCert} />
                </View>
                {newIsCert ? (
                  <View className="mt-2 flex-row items-center gap-2">
                    <Text className="text-[11px] font-bold text-amber-900">
                      Passing %:
                    </Text>
                    <TextInput
                      value={newPassingPct}
                      onChangeText={setNewPassingPct}
                      keyboardType="number-pad"
                      className="w-20 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-extrabold"
                    />
                  </View>
                ) : null}
              </View>

              <Pressable
                disabled={saving}
                onPress={() => void handleCreateTest()}
                className="items-center rounded-xl bg-brand-crimson py-3.5"
              >
                <Text className="text-xs font-extrabold uppercase text-white">
                  {saving ? 'Creating...' : 'Create Test'}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ResponsiveShell>
  );
}
