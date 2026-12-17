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
import {
  ArrowLeft,
  BookOpen,
  Download,
  FileText,
  Gift,
  Play,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { api } from '@/lib/api';
import { downloadLessonPdf } from '@/lib/notesStorage';
import { supabase } from '@/lib/supabase';
import type { Course, RecordedLesson } from '@/types';

interface DemoLessonRow extends RecordedLesson {
  course?: Pick<Course, 'id' | 'title' | 'is_published'> | null;
}

export default function FreeMaterialScreen() {
  const router = useRouter();
  const [freeCourses, setFreeCourses] = useState<Course[]>([]);
  const [demoLessons, setDemoLessons] = useState<DemoLessonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [coursesRes, demosRes] = await Promise.all([
        supabase
          .from('courses')
          .select(
            'id, title, description, thumbnail_url, price, teacher_id, is_published, created_at, teacher:profiles!courses_teacher_id_fkey(id, full_name, avatar_url)',
          )
          .eq('is_published', true)
          .eq('price', 0)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('recorded_lessons')
          .select(
            'id, course_id, title, subject, chapter, video_storage_path, video_provider, youtube_video_id, is_free_demo, duration, pdf_notes_url, order_index, created_at, course:courses(id, title, is_published)',
          )
          .eq('is_free_demo', true)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      setFreeCourses((coursesRes.data as unknown as Course[]) ?? []);
      setDemoLessons(
        ((demosRes.data as unknown as DemoLessonRow[]) ?? []).filter(
          (item) => item.course?.is_published !== false,
        ),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  const handleOpenDemoPdf = async (lesson: DemoLessonRow) => {
    if (!lesson.pdf_notes_url) return;
    setDownloadingId(lesson.id);
    try {
      const playback = await api.get<{ pdfNotesUrl: string | null }>(
        `/api/videos/lessons/${lesson.id}/playback`,
      );
      if (!playback.pdfNotesUrl) {
        Alert.alert('Unavailable', 'PDF link could not be generated.');
        return;
      }
      await downloadLessonPdf({
        lessonId: lesson.id,
        courseId: lesson.course_id,
        courseTitle: lesson.course?.title ?? 'Free Material',
        lessonTitle: lesson.title,
        pdfUrl: playback.pdfNotesUrl,
      });
      Alert.alert(
        'Note Saved',
        'Available under Offline Downloads and opened for viewing.',
      );
    } catch (error) {
      Alert.alert(
        'Download Failed',
        error instanceof Error ? error.message : 'Unable to fetch study PDF.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <ResponsiveShell
      title="Free Study Material"
      subtitle="Open-access demo lectures, free batches & starter PDFs"
      rightSlot={
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
      }
    >
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData();
            }}
          />
        }
      >
        <View className="mx-auto w-full max-w-5xl">
          <View className="rounded-3xl bg-brand-ink p-5">
            <View className="flex-row items-center gap-2">
              <Gift color="#F59E0B" size={18} />
              <Text className="text-xs font-extrabold uppercase tracking-wider text-brand-saffron">
                Open Learning Hub
              </Text>
            </View>
            <Text className="mt-2 text-lg font-extrabold text-white">
              Watch Free Demo Classes & Download PDFs
            </Text>
            <Text className="mt-1 text-xs leading-5 text-slate-300">
              Preview faculty teaching quality before enrolling in full batches.
              All demo lectures and PDFs below are unlocked for every student.
            </Text>
          </View>

          {loading ? (
            <View className="items-center py-12">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : (
            <>
              {/* Free Batches */}
              <Text className="mt-6 text-sm font-extrabold text-brand-ink">
                100% Free Batches ({freeCourses.length})
              </Text>
              {freeCourses.length === 0 ? (
                <View className="mt-2.5 rounded-2xl border border-slate-200 bg-white p-4">
                  <Text className="text-xs text-slate-500">
                    No standalone free batches published yet. Check free demo
                    lectures below.
                  </Text>
                </View>
              ) : (
                <View className="mt-2.5 gap-3 md:flex-row md:flex-wrap">
                  {freeCourses.map((course) => (
                    <Pressable
                      key={course.id}
                      onPress={() => router.push(`/course/${course.id}`)}
                      className="rounded-2xl border border-slate-200 bg-white p-4 md:w-[48%]"
                    >
                      <View className="flex-row items-center justify-between">
                        <View className="rounded-md bg-emerald-50 px-2 py-0.5">
                          <Text className="text-[10px] font-extrabold uppercase text-emerald-700">
                            Free Batch
                          </Text>
                        </View>
                        <BookOpen color="#D9232D" size={16} />
                      </View>
                      <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                        {course.title}
                      </Text>
                      {course.description ? (
                        <Text
                          numberOfLines={2}
                          className="mt-1 text-xs text-slate-500"
                        >
                          {course.description}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              )}

              {/* Free Demo Lectures & PDFs */}
              <Text className="mt-6 text-sm font-extrabold text-brand-ink">
                Free Demo Lectures & Notes ({demoLessons.length})
              </Text>
              {demoLessons.length === 0 ? (
                <View className="mt-2.5 rounded-2xl border border-slate-200 bg-white p-5">
                  <Text className="text-xs font-semibold text-slate-500">
                    No free demo lectures have been tagged yet. Faculty can mark
                    any lecture as Free Demo in Faculty Studio.
                  </Text>
                </View>
              ) : (
                <View className="mt-2.5 gap-3">
                  {demoLessons.map((lesson) => (
                    <View
                      key={lesson.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4"
                    >
                      <View className="flex-row items-start justify-between gap-3">
                        <View className="flex-1">
                          <View className="flex-row flex-wrap items-center gap-1.5">
                            <View className="rounded bg-emerald-50 px-2 py-0.5">
                              <Text className="text-[10px] font-extrabold text-emerald-700">
                                FREE DEMO
                              </Text>
                            </View>
                            <Text className="text-[11px] font-bold text-slate-500">
                              {lesson.course?.title ?? 'Course'} •{' '}
                              {lesson.subject || 'General'}
                            </Text>
                          </View>
                          <Text className="mt-1.5 text-sm font-extrabold text-brand-ink">
                            {lesson.title}
                          </Text>
                        </View>
                      </View>

                      <View className="mt-3 flex-row flex-wrap gap-2">
                        {lesson.video_storage_path || lesson.youtube_video_id ? (
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/course/player',
                                params: {
                                  courseId: lesson.course_id,
                                  lessonId: lesson.id,
                                },
                              })
                            }
                            className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-3.5 py-2"
                          >
                            <Play color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              Watch Free Video
                            </Text>
                          </Pressable>
                        ) : null}

                        {lesson.pdf_notes_url ? (
                          <Pressable
                            onPress={() => handleOpenDemoPdf(lesson)}
                            disabled={downloadingId === lesson.id}
                            className="flex-row items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2"
                          >
                            {downloadingId === lesson.id ? (
                              <ActivityIndicator size="small" color="#0F172A" />
                            ) : (
                              <>
                                <FileText color="#0F172A" size={14} />
                                <Download color="#0F172A" size={13} />
                              </>
                            )}
                            <Text className="text-xs font-extrabold text-brand-ink">
                              Download PDF Note
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
