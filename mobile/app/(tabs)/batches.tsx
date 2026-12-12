import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookOpen, PlayCircle, PlusCircle, Radio } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course } from '@/types';

export default function MyBatchesScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const [batches, setBatches] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const isTeacherOrAdmin =
    profile?.role === 'teacher' || profile?.role === 'admin';

  const loadBatches = useCallback(async () => {
    if (!profile?.id) return;
    try {
      if (isTeacherOrAdmin) {
        const query = supabase
          .from('courses')
          .select('*')
          .order('created_at', { ascending: false });

        if (profile.role === 'teacher') {
          query.eq('teacher_id', profile.id);
        }

        const { data } = await query;
        setBatches((data as Course[]) ?? []);
      } else {
        const { data } = await supabase
          .from('enrollments')
          .select('course:courses(*)')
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
  }, [isTeacherOrAdmin, profile?.id, profile?.role]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const togglePublish = async (course: Course) => {
    const { error } = await supabase
      .from('courses')
      .update({ is_published: !course.is_published })
      .eq('id', course.id);

    if (!error) {
      setBatches((prev) =>
        prev.map((c) =>
          c.id === course.id ? { ...c, is_published: !c.is_published } : c,
        ),
      );
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
        <View>
          <Text className="text-xl font-extrabold text-brand-ink">
            {isTeacherOrAdmin ? 'Manage Batches' : 'My Batches'}
          </Text>
          <Text className="text-xs font-medium text-brand-muted">
            {isTeacherOrAdmin
              ? 'Courses you teach or administer'
              : 'Active enrolled courses & live classes'}
          </Text>
        </View>
        {isTeacherOrAdmin ? (
          <Pressable
            onPress={() => router.push('/studio')}
            className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-3 py-2"
          >
            <PlusCircle color="#FFFFFF" size={15} />
            <Text className="text-xs font-extrabold text-white">New Batch</Text>
          </Pressable>
        ) : null}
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
              {isTeacherOrAdmin
                ? 'No Created Batches Yet'
                : 'No Enrolled Batches Yet'}
            </Text>
            <Text className="mt-1 text-center text-xs leading-5 text-brand-muted">
              {isTeacherOrAdmin
                ? 'Open Teacher Studio to create your first course and live session.'
                : 'Browse Featured Batches on Home and enroll to unlock live classes & VOD.'}
            </Text>
            <Pressable
              onPress={() =>
                router.push(isTeacherOrAdmin ? '/studio' : '/(tabs)')
              }
              className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
            >
              <Text className="text-xs font-extrabold uppercase text-white">
                {isTeacherOrAdmin ? 'Open Studio' : 'Explore Batches'}
              </Text>
            </Pressable>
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
                </View>

                <View
                  className={`rounded-full px-2.5 py-1 ${
                    course.is_published ? 'bg-emerald-50' : 'bg-amber-50'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold uppercase ${
                      course.is_published ? 'text-brand-success' : 'text-amber-700'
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
                    Open Classroom & VOD
                  </Text>
                </Pressable>

                {isTeacherOrAdmin ? (
                  <Pressable
                    onPress={() => togglePublish(course)}
                    className="flex-row items-center justify-center gap-1 rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2.5"
                  >
                    <Radio color="#D9232D" size={14} />
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {course.is_published ? 'Unpublish' : 'Publish'}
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
