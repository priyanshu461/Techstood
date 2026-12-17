import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { VideoView, useVideoPlayer } from 'expo-video';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
} from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import { StealthYouTubePlayer } from '@/components/StealthYouTubePlayer';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { api } from '@/lib/api';
import { getDesktopBridge } from '@/lib/desktopBridge';
import {
  downloadLessonPdf,
  getDownloadedNotes,
  openOrSharePdf,
  type DownloadedNoteItem,
} from '@/lib/notesStorage';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, RecordedLesson, VideoProvider } from '@/types';

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

interface PlaybackResponse {
  lessonId: string;
  title: string;
  subject?: string;
  chapter?: string;
  duration: number;
  videoProvider?: VideoProvider;
  youtubeVideoId?: string | null;
  isFreeDemo?: boolean;
  videoUrl: string;
  pdfNotesUrl: string | null;
}

const formatSeconds = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export default function CoursePlayerScreen() {
  usePreventScreenCapture();

  useEffect(() => {
    const bridge = getDesktopBridge();
    void bridge?.setContentProtection(true);
    return () => {
      void bridge?.setContentProtection(false);
    };
  }, []);

  const router = useRouter();
  const params = useLocalSearchParams<{
    lessonId?: string;
    courseId?: string;
  }>();
  const profile = useAuthStore((s) => s.profile);

  const [activeLessonId, setActiveLessonId] = useState<string>(
    params.lessonId ?? '',
  );
  const [course, setCourse] = useState<Pick<Course, 'id' | 'title'> | null>(
    null,
  );
  const [lessons, setLessons] = useState<RecordedLesson[]>([]);
  const [playback, setPlayback] = useState<PlaybackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Supabase VOD expo-video controls state
  const videoViewRef = useRef<VideoView>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [playerStatus, setPlayerStatus] = useState<string>('loading');
  const [barWidth, setBarWidth] = useState(1);

  // PDF Download state
  const [downloadedMap, setDownloadedMap] = useState<
    Record<string, DownloadedNoteItem>
  >({});
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const isYouTubeMode =
    playback?.videoProvider === 'youtube' && Boolean(playback.youtubeVideoId);

  const player = useVideoPlayer(
    !isYouTubeMode && playback?.videoUrl ? playback.videoUrl : null,
    (p) => {
      p.loop = false;
      p.preservesPitch = true;
      p.timeUpdateEventInterval = 0.5;
    },
  );

  useEffect(() => {
    const subPlaying = player.addListener('playingChange', (ev) => {
      setIsPlaying(ev.isPlaying);
    });
    const subTime = player.addListener('timeUpdate', (ev) => {
      setCurrentTime(ev.currentTime);
      if (player.duration > 0) {
        setDuration(player.duration);
      }
    });
    const subStatus = player.addListener('statusChange', (ev) => {
      setPlayerStatus(ev.status);
      if (ev.status === 'readyToPlay' && player.duration > 0) {
        setDuration(player.duration);
      }
      if (ev.error) {
        setErrorMsg(ev.error.message);
      }
    });
    const subRate = player.addListener('playbackRateChange', (ev) => {
      setPlaybackSpeed(ev.playbackRate);
    });

    return () => {
      subPlaying.remove();
      subTime.remove();
      subStatus.remove();
      subRate.remove();
    };
  }, [player]);

  const refreshDownloaded = useCallback(async () => {
    const list = await getDownloadedNotes();
    const map: Record<string, DownloadedNoteItem> = {};
    for (const item of list) {
      map[item.lessonId] = item;
    }
    setDownloadedMap(map);
  }, []);

  const loadCourseAndLesson = useCallback(
    async (targetLessonId: string) => {
      setLoading(true);
      setErrorMsg(null);

      try {
        let resolvedLessonId = targetLessonId;

        if (params.courseId) {
          const [{ data: courseRow }, { data: lessonRows }] = await Promise.all(
            [
              supabase
                .from('courses')
                .select('id, title')
                .eq('id', params.courseId)
                .maybeSingle<Pick<Course, 'id' | 'title'>>(),
              supabase
                .from('recorded_lessons')
                .select('*')
                .eq('course_id', params.courseId)
                .order('order_index', { ascending: true }),
            ],
          );

          if (courseRow) setCourse(courseRow);
          const list = (lessonRows as RecordedLesson[]) ?? [];
          setLessons(list);

          if (!resolvedLessonId && list[0]) {
            resolvedLessonId = list[0].id;
            setActiveLessonId(list[0].id);
          }
        }

        if (!resolvedLessonId) {
          setErrorMsg('No recorded lesson selected.');
          return;
        }

        const data = await api.get<PlaybackResponse>(
          `/api/videos/lessons/${resolvedLessonId}/playback`,
        );

        setPlayback(data);
        setCurrentTime(0);
        setDuration(data.duration || 0);
        setPlaybackSpeed(1);
        if (data.videoProvider !== 'youtube') {
          player.playbackRate = 1;
        }

        // Mark lecture as watched for the Recorded Classes tab badge
        try {
          const raw = await AsyncStorage.getItem('techstood_watched_lessons_v1');
          const arr: string[] = raw ? JSON.parse(raw) : [];
          if (!arr.includes(data.lessonId)) {
            await AsyncStorage.setItem(
              'techstood_watched_lessons_v1',
              JSON.stringify([...arr, data.lessonId]),
            );
          }
        } catch {
          // non-blocking
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to load recorded lecture.',
        );
      } finally {
        setLoading(false);
      }
    },
    [params.courseId, player],
  );

  useEffect(() => {
    refreshDownloaded();
    loadCourseAndLesson(activeLessonId);
  }, [activeLessonId, loadCourseAndLesson, refreshDownloaded]);

  const handlePlayPause = () => {
    if (isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  };

  const handleSeekBy = (deltaSeconds: number) => {
    player.seekBy(deltaSeconds);
  };

  const handleSetSpeed = (speed: number) => {
    player.playbackRate = speed;
    setPlaybackSpeed(speed);
  };

  const handleProgressBarPress = (locationX: number) => {
    if (duration <= 0 || barWidth <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / barWidth));
    player.currentTime = ratio * duration;
  };

  const handleDownloadOrOpenPdf = async () => {
    if (!playback) return;
    const existing = downloadedMap[playback.lessonId];

    if (existing) {
      await openOrSharePdf(existing.localUri, playback.title);
      return;
    }

    if (!playback.pdfNotesUrl) {
      Alert.alert('No Notes', 'This lecture does not have attached PDF notes.');
      return;
    }

    setDownloadingPdf(true);
    try {
      const saved = await downloadLessonPdf({
        lessonId: playback.lessonId,
        courseId: params.courseId ?? 'general',
        courseTitle: course?.title ?? 'TechStood Batch',
        lessonTitle: playback.title,
        pdfUrl: playback.pdfNotesUrl,
      });

      setDownloadedMap((prev) => ({ ...prev, [saved.lessonId]: saved }));
      Alert.alert('Downloaded!', 'PDF notes saved for offline reading.', [
        { text: 'OK' },
        {
          text: 'Open Now',
          onPress: () => openOrSharePdf(saved.localUri, saved.lessonTitle),
        },
      ]);
    } catch (err) {
      Alert.alert(
        'Download Failed',
        err instanceof Error ? err.message : 'Unable to download PDF notes.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const watermarkText = profile
    ? `${profile.email}${profile.phone ? ` • ${profile.phone}` : ''}`
    : 'PROTECTED CONTENT';

  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeDownloadedPdf = playback
    ? downloadedMap[playback.lessonId]
    : undefined;

  return (
    <ScreenSafeArea className="flex-1 bg-slate-950" edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View className="flex-row items-center justify-between border-b border-slate-800 bg-slate-950 px-3 py-2.5">
        <View className="flex-1 flex-row items-center gap-2.5 pr-2">
          <Pressable
            onPress={() => router.back()}
            className="h-8 w-8 items-center justify-center rounded-xl bg-slate-800"
          >
            <ArrowLeft color="#FFFFFF" size={16} />
          </Pressable>
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className="text-sm font-extrabold text-white"
            >
              {playback?.title ?? 'Recorded Lecture'}
            </Text>
            <Text numberOfLines={1} className="text-[10px] text-slate-400">
              {course?.title ?? 'Protected VOD Stream'}
              {playback?.isFreeDemo ? ' • Free Demo' : ''}
            </Text>
          </View>
        </View>

        <View className="flex-row items-center gap-1 rounded-full bg-emerald-950 px-2.5 py-1">
          <ShieldCheck color="#34D399" size={12} />
          <Text className="text-[10px] font-bold text-emerald-300">
            DRM Guard
          </Text>
        </View>
      </View>

      {/* Player Stage (Stealth Masked YouTube OR Native expo-video) */}
      {loading ? (
        <View className="h-60 w-full items-center justify-center bg-black">
          <ActivityIndicator size="large" color="#D9232D" />
          <Text className="mt-2 text-xs font-semibold text-slate-300">
            Loading protected stream...
          </Text>
        </View>
      ) : errorMsg ? (
        <View className="h-60 w-full items-center justify-center bg-black p-5">
          <Text className="text-center text-xs font-bold text-red-400">
            {errorMsg}
          </Text>
          <Pressable
            onPress={() => loadCourseAndLesson(activeLessonId)}
            className="mt-3 rounded-xl bg-brand-crimson px-4 py-2"
          >
            <Text className="text-xs font-extrabold text-white">Retry</Text>
          </Pressable>
        </View>
      ) : isYouTubeMode && playback?.youtubeVideoId ? (
        <StealthYouTubePlayer
          videoId={playback.youtubeVideoId}
          watermarkLabel={watermarkText}
          height={230}
        />
      ) : (
        <>
          <View className="relative h-60 w-full bg-black">
            <VideoView
              ref={videoViewRef}
              player={player}
              contentFit="contain"
              nativeControls={false}
              allowsFullscreen={true}
              style={{ width: '100%', height: '100%' }}
            />

            <WatermarkOverlay label={watermarkText} />

            {playerStatus === 'loading' ? (
              <View
                pointerEvents="none"
                className="absolute inset-0 items-center justify-center bg-black/35"
              >
                <ActivityIndicator color="#FFFFFF" />
              </View>
            ) : null}
          </View>

          {/* Custom Native Controls Bar for Supabase Storage VOD */}
          <View className="border-b border-slate-800 bg-slate-900 px-4 py-3">
            <Pressable
              onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
              onPress={(e) => handleProgressBarPress(e.nativeEvent.locationX)}
              className="py-2"
            >
              <View className="h-2 w-full overflow-hidden rounded-full bg-slate-700">
                <View
                  style={{ width: `${progressPct}%` }}
                  className="h-full rounded-full bg-brand-crimson"
                />
              </View>
            </Pressable>

            <View className="mt-1 flex-row items-center justify-between">
              <Text className="text-[11px] font-bold text-slate-300">
                {formatSeconds(currentTime)} / {formatSeconds(duration)}
              </Text>

              <View className="flex-row items-center gap-3">
                <Pressable
                  onPress={() => handleSeekBy(-10)}
                  className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
                >
                  <RotateCcw color="#FFFFFF" size={14} />
                  <Text className="text-[11px] font-extrabold text-white">
                    10s
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handlePlayPause}
                  className="h-10 w-10 items-center justify-center rounded-full bg-brand-crimson"
                >
                  {isPlaying ? (
                    <Pause color="#FFFFFF" size={18} />
                  ) : (
                    <Play color="#FFFFFF" size={18} />
                  )}
                </Pressable>

                <Pressable
                  onPress={() => handleSeekBy(10)}
                  className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
                >
                  <Text className="text-[11px] font-extrabold text-white">
                    10s
                  </Text>
                  <RotateCw color="#FFFFFF" size={14} />
                </Pressable>
              </View>

              <Pressable
                onPress={() => videoViewRef.current?.enterFullscreen()}
                className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
              >
                <Maximize2 color="#FFFFFF" size={15} />
              </Pressable>
            </View>

            <View className="mt-3 flex-row items-center justify-between border-t border-slate-800 pt-2.5">
              <Text className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Speed
              </Text>
              <View className="flex-row gap-2">
                {SPEED_OPTIONS.map((speed) => {
                  const active = playbackSpeed === speed;
                  return (
                    <Pressable
                      key={speed}
                      onPress={() => handleSetSpeed(speed)}
                      className={`rounded-lg px-3 py-1 ${
                        active ? 'bg-brand-saffron' : 'bg-slate-800'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          active ? 'text-brand-ink' : 'text-slate-200'
                        }`}
                      >
                        {speed}x
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </>
      )}

      {/* Bottom Content: PDF Notes + Playlist */}
      <ScrollView
        className="flex-1 bg-brand-paper"
        contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      >
        {/* PDF Class Notes Card */}
        <View className="mb-5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
          <View className="flex-1 flex-row items-center gap-3 pr-3">
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-red-50">
              <FileText color="#D9232D" size={20} />
            </View>
            <View className="flex-1">
              <Text className="text-sm font-extrabold text-brand-ink">
                Class PDF Notes
              </Text>
              <Text className="mt-0.5 text-[11px] text-brand-muted">
                {activeDownloadedPdf
                  ? 'Downloaded for offline study'
                  : playback?.pdfNotesUrl
                    ? 'Save PDF locally to read anytime'
                    : 'No PDF attached for this lecture'}
              </Text>
            </View>
          </View>

          {playback?.pdfNotesUrl || activeDownloadedPdf ? (
            <Pressable
              disabled={downloadingPdf}
              onPress={handleDownloadOrOpenPdf}
              className={`flex-row items-center gap-1.5 rounded-xl px-3.5 py-2.5 ${
                activeDownloadedPdf ? 'bg-brand-success' : 'bg-brand-indigo'
              }`}
            >
              {downloadingPdf ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : activeDownloadedPdf ? (
                <>
                  <CheckCircle2 color="#FFFFFF" size={14} />
                  <Text className="text-xs font-extrabold text-white">
                    Open PDF
                  </Text>
                </>
              ) : (
                <>
                  <Download color="#FFFFFF" size={14} />
                  <Text className="text-xs font-extrabold text-white">
                    Download
                  </Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>

        {/* Course Lecture Playlist */}
        {lessons.length > 0 ? (
          <>
            <Text className="mb-2.5 text-sm font-extrabold text-brand-ink">
              Batch Lectures ({lessons.length})
            </Text>
            {lessons.map((item, idx) => {
              const isCurrent = item.id === activeLessonId;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setActiveLessonId(item.id)}
                  className={`mb-2.5 flex-row items-center justify-between rounded-2xl border p-3.5 ${
                    isCurrent
                      ? 'border-brand-crimson bg-red-50/70'
                      : 'border-brand-border bg-white'
                  }`}
                >
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Text className="text-[10px] font-bold uppercase text-brand-muted">
                        Lecture {idx + 1}
                        {item.subject ? ` • ${item.subject}` : ''}
                      </Text>
                      {item.is_free_demo ? (
                        <View className="rounded bg-amber-100 px-1.5 py-0.5">
                          <Text className="text-[9px] font-extrabold text-amber-800">
                            FREE DEMO
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      className={`mt-0.5 text-sm font-extrabold ${
                        isCurrent ? 'text-brand-crimson' : 'text-brand-ink'
                      }`}
                    >
                      {item.title}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-brand-muted">
                      {Math.max(1, Math.round(item.duration / 60))} mins
                      {item.pdf_notes_url ? ' • PDF' : ''}
                    </Text>
                  </View>

                  <View
                    className={`rounded-xl px-3 py-1.5 ${
                      isCurrent ? 'bg-brand-crimson' : 'bg-slate-100'
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-extrabold ${
                        isCurrent ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {isCurrent ? 'Playing' : 'Play'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        ) : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}
