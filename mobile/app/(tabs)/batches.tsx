import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookOpen, PlayCircle, Radio, UserCheck } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course } from '@/types';

export default function MyBatchesScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const [batches, setBatches] = useState<Course[]>([]);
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

      if (isAdmin) {
        const { data } = await supabase
          .from('courses')
          .select(
            'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
          .order('created_at', { ascending: false });
        setBatches((data as unknown as Course[]) ?? []);
      } else if (isTeacher) {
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

        const merged = new Map<string, Course>();
        for (const c of (leadData as Course[]) ?? []) {
          merged.set(c.id, c);
        }
        for (const row of (coData as unknown as Array<{ course: Course | null }>) ??
          []) {
          if (row.course) {
            merged.set(row.course.id, row.course);
          }
        }
        setBatches(Array.from(merged.values()));
      } else {
        const { data } = await supabase
          .from('enrollments')
          .select(
            'course:courses(id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url))',
          )
          .eq('user_id', profile.id)
          .eq('status', 'active')
          .order('enrolled_at', { ascending: false });

        const list =
          (data as unknown as Array<{ course: Course | null }>)
            ?.map((item) => item.course)
            .filter((c): c is Course => Boolean(c)) ?? [];

        setBatches(list);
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
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
        <View>
          <Text className="text-xl font-extrabold text-brand-ink">
            {isAdmin
              ? 'All Platform Batches'
              : isTeacher
                ? 'Assigned Batches'
                : 'My Batches'}
          </Text>
          <Text className="text-xs font-medium text-brand-muted">
            {isAdmin
              ? 'Manage & publish institute batches'
              : isTeacher
                ? 'Batches assigned to you by Admin'
                : 'Active enrolled batches & live classes'}
          </Text>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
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
        {loading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : batches.length === 0 ? (
          <View className="items-center rounded-3xl border border-brand-border bg-white p-8">
            <BookOpen color="#94A3B8" size={36} />
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              {isAdmin
                ? 'No Batches Created Yet'
                : isTeacher
                  ? 'No Batches Assigned Yet'
                  : 'No Enrolled Batches Yet'}
            </Text>
            <Text className="mt-1 text-center text-xs leading-5 text-brand-muted">
              {isAdmin
                ? 'Create a batch and assign a teacher from the Admin Dashboard.'
                : isTeacher
                  ? 'An administrator will assign batches to you. You will receive a notification once assigned.'
                  : 'Browse Featured Batches on Home and enroll to unlock live classes, lectures, and PDFs.'}
            </Text>
            {!isTeacher ? (
              <Pressable
                onPress={() => router.push('/(tabs)')}
                className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
              >
                <Text className="text-xs font-extrabold uppercase text-white">
                  {isAdmin ? 'Open Admin Panel' : 'Explore Batches'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          batches.map((course) => (
            <View
              key={course.id}
              className="mb-3.5 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
            >
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-base font-extrabold text-brand-ink">
                    {course.title}
                  </Text>
                  <Text
                    numberOfLines={2}
                    className="mt-1 text-xs text-brand-muted"
                  >
                    {course.description || 'Complete live + recorded preparation'}
                  </Text>
                  {course.teacher?.full_name ? (
                    <View className="mt-2 flex-row items-center gap-1">
                      <UserCheck color="#64748B" size={13} />
                      <Text className="text-[11px] font-semibold text-slate-600">
                        Faculty: {course.teacher.full_name}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View
                  className={`rounded-full px-2.5 py-1 ${
                    course.is_published ? 'bg-emerald-50' : 'bg-amber-50'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold uppercase ${
                      course.is_published
                        ? 'text-brand-success'
                        : 'text-amber-700'
                    }`}
                  >
                    {course.is_published ? 'Published' : 'Draft'}
                  </Text>
                </View>
              </View>

              <View className="mt-4 flex-row gap-2.5 border-t border-slate-100 pt-3">
                <Pressable
                  onPress={() => router.push(`/course/${course.id}`)}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-indigo py-2.5"
                >
                  <PlayCircle color="#FFFFFF" size={15} />
                  <Text className="text-xs font-extrabold text-white">
                    {isTeacher ? 'Manage Content' : 'Open Batch'}
                  </Text>
                </Pressable>

                {isAdmin ? (
                  <Pressable
                    onPress={() => togglePublish(course)}
                    className="flex-row items-center justify-center gap-1 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5"
                  >
                    <Radio color="#D9232D" size={14} />
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {course.is_published ? 'Unpublish' : 'Publish'}
                    </Text>
                  </Pressable>
                ) : isTeacher ? (
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/studio',
                        params: { tab: 'live', courseId: course.id },
                      })
                    }
                    className="flex-row items-center justify-center gap-1 rounded-xl bg-brand-crimson px-3.5 py-2.5"
                  >
                    <Radio color="#FFFFFF" size={14} />
                    <Text className="text-xs font-extrabold text-white">
                      Studio
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
