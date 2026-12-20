import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { VideoView, useVideoPlayer } from 'expo-video';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  MessageCircleQuestion,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import { StealthYouTubePlayer } from '@/components/StealthYouTubePlayer';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { api } from '@/lib/api';
import { getDesktopBridge } from '@/lib/desktopBridge';
import { saveInAppSnap } from '@/lib/inAppSnaps';
import {
  downloadLessonVideoOffline,
  getOfflineVideoUriForLesson,
} from '@/lib/videoDownloads';
import {
  downloadLessonPdf,
  getDownloadedNotes,
  openOrSharePdf,
  type DownloadedNoteItem,
} from '@/lib/notesStorage';
import { awardRewardPoints } from '@/lib/rewardsClient';
import { supabase } from '@/lib/supabase';
import {
  getSavedWatchPosition,
  saveWatchProgress,
} from '@/lib/watchProgress';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, RecordedLesson, VideoProvider } from '@/types';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

interface PlaybackResponse {
  lessonId: string;
  sessionId?: string;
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
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

interface WebVodPlayerProps {
  videoUrl: string;
  watermarkText: string;
  stageHeight: number;
  initialSeekSeconds?: number;
  onProgress?: (posSeconds: number, durSeconds: number) => void;
  onCaptureSnap?: (dataUrl: string | undefined, timestampSeconds: number) => void;
  onPlaybackError: (msg: string) => void;
}

const WebVodPlayer: React.FC<WebVodPlayerProps> = ({
  videoUrl,
  watermarkText,
  stageHeight,
  initialSeekSeconds = 0,
  onProgress,
  onCaptureSnap,
  onPlaybackError,
}) => {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const barRef = useRef<View | null>(null);
  const didInitialSeekRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [barWidth, setBarWidth] = useState(1);

  useEffect(() => {
    setBuffering(true);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    didInitialSeekRef.current = false;
    const el = videoElRef.current;
    if (!el || !videoUrl) return;
    el.pause();
    el.src = videoUrl;
    el.load();
    void el
      .play()
      .then(() => {
        setPlaying(true);
        setBuffering(false);
      })
      .catch(() => {
        setBuffering(false);
      });

    // CRITICAL: Release previous video element cleanly so two classes never play audio together
    return () => {
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // ignore
      }
    };
  }, [videoUrl]);

  useEffect(() => {
    const el = videoElRef.current;
    if (el) el.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const el = videoElRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setPlaying(true)).catch(() => undefined);
    } else {
      el.pause();
      setPlaying(false);
    }
  }, []);

  const seekBy = useCallback((delta: number) => {
    const el = videoElRef.current;
    if (!el) return;
    const maxDur = el.duration && !Number.isNaN(el.duration) ? el.duration : 999999;
    el.currentTime = Math.max(0, Math.min(maxDur, el.currentTime + delta));
    setCurrentTime(el.currentTime);
  }, []);

  const toggleMute = useCallback(() => {
    const el = videoElRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    const target = stageContainerRef.current ?? videoElRef.current;
    if (target?.requestFullscreen) {
      void target.requestFullscreen().catch(() => undefined);
    }
  }, []);

  // Keyboard shortcuts (Careerwill / YouTube theatre ergonomics)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.code === 'Space' || e.key === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || e.key === 'j') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key === 'l') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekBy, toggleFullscreen, toggleMute, togglePlay]);

  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={stageContainerRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#020617',
        width: '100%',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: isFullscreen ? 'calc(100vh - 108px)' : `${stageHeight}px`,
          backgroundColor: '#000000',
          overflow: 'hidden',
        }}
      >
        <video
          ref={videoElRef}
          crossOrigin="anonymous"
          playsInline
          preload="auto"
          disablePictureInPicture
          controlsList="nodownload noplaybackrate noremoteplayback"
          onContextMenu={(e) => e.preventDefault()}
          onClick={togglePlay}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => {
            setBuffering(false);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onCanPlay={() => setBuffering(false)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (typeof d === 'number' && !Number.isNaN(d) && d > 0) {
              setDuration(d);
              if (
                !didInitialSeekRef.current &&
                initialSeekSeconds >= 10 &&
                initialSeekSeconds < d * 0.92
              ) {
                didInitialSeekRef.current = true;
                e.currentTarget.currentTime = initialSeekSeconds;
                setCurrentTime(initialSeekSeconds);
              }
            }
          }}
          onTimeUpdate={(e) => {
            const cur = e.currentTarget.currentTime;
            setCurrentTime(cur);
            const d = e.currentTarget.duration;
            if (typeof d === 'number' && !Number.isNaN(d) && d > 0) {
              setDuration(d);
              onProgress?.(cur, d);
            }
          }}
          onError={() => {
            setBuffering(false);
            onPlaybackError(
              'Video stream could not be decoded or signed URL expired. Tap Retry to refresh stream.',
            );
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            cursor: 'pointer',
          }}
        />

        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
          }}
        >
          <WatermarkOverlay label={watermarkText} />
        </View>

        {buffering ? (
          <View
            pointerEvents="none"
            className="absolute inset-0 items-center justify-center bg-black/45"
          >
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : !playing ? (
          <Pressable
            onPress={togglePlay}
            className="absolute inset-0 items-center justify-center bg-black/25"
          >
            <View className="h-14 w-14 items-center justify-center rounded-full bg-brand-crimson/90 shadow-lg">
              <Play color="#FFFFFF" size={24} />
            </View>
          </Pressable>
        ) : null}
      </div>

      {/* Careerwill-Style Interactive Control Strip */}
      <View className="border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <Pressable
          ref={barRef}
          onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (duration <= 0 || barWidth <= 0 || !videoElRef.current) return;
            const ratio = Math.max(
              0,
              Math.min(1, e.nativeEvent.locationX / barWidth),
            );
            videoElRef.current.currentTime = ratio * duration;
            setCurrentTime(ratio * duration);
          }}
          className="py-2"
        >
          <View className="h-2 w-full overflow-hidden rounded-full bg-slate-700">
            <View
              style={{ width: `${progressPct}%` }}
              className="h-full rounded-full bg-brand-crimson"
            />
          </View>
        </Pressable>

        <View className="mt-1 flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-[11px] font-bold text-slate-300">
            {formatSeconds(currentTime)} / {formatSeconds(duration)}
          </Text>

          <View className="flex-row items-center gap-2.5">
            <Pressable
              onPress={() => seekBy(-10)}
              className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
            >
              <RotateCcw color="#FFFFFF" size={13} />
              <Text className="text-[11px] font-extrabold text-white">10s</Text>
            </Pressable>

            <Pressable
              onPress={togglePlay}
              className="h-9 w-9 items-center justify-center rounded-full bg-brand-crimson"
            >
              {playing ? (
                <Pause color="#FFFFFF" size={17} />
              ) : (
                <Play color="#FFFFFF" size={17} />
              )}
            </Pressable>

            <Pressable
              onPress={() => seekBy(10)}
              className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
            >
              <Text className="text-[11px] font-extrabold text-white">10s</Text>
              <RotateCw color="#FFFFFF" size={13} />
            </Pressable>
          </View>

          <View className="flex-row items-center gap-2">
            {onCaptureSnap ? (
              <Pressable
                onPress={() => {
                  const el = videoElRef.current;
                  const ts = Math.floor(el?.currentTime ?? currentTime);
                  let dataUrl: string | undefined;
                  try {
                    if (el && el.videoWidth > 0 && el.videoHeight > 0) {
                      const canvas = document.createElement('canvas');
                      const maxW = 960;
                      const scale = Math.min(1, maxW / el.videoWidth);
                      canvas.width = Math.round(el.videoWidth * scale);
                      canvas.height = Math.round(el.videoHeight * scale);
                      const ctx = canvas.getContext('2d');
                      if (ctx) {
                        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
                        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
                        ctx.fillRect(12, canvas.height - 34, 320, 24);
                        ctx.fillStyle = '#FFFFFF';
                        ctx.font = 'bold 12px sans-serif';
                        ctx.fillText(
                          `TechStood • ${watermarkText.slice(0, 28)}`,
                          18,
                          canvas.height - 17,
                        );
                        dataUrl = canvas.toDataURL('image/jpeg', 0.78);
                      }
                    }
                  } catch {
                    dataUrl = undefined;
                  }
                  onCaptureSnap(dataUrl, ts);
                }}
                accessibilityLabel="Save in-app video snapshot"
                className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
              >
                <Camera color="#FBBF24" size={15} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={toggleMute}
              className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
            >
              {muted ? (
                <VolumeX color="#F87171" size={15} />
              ) : (
                <Volume2 color="#FFFFFF" size={15} />
              )}
            </Pressable>
            <Pressable
              onPress={toggleFullscreen}
              className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
            >
              {isFullscreen ? (
                <Minimize2 color="#FFFFFF" size={15} />
              ) : (
                <Maximize2 color="#FFFFFF" size={15} />
              )}
            </Pressable>
          </View>
        </View>

        <View className="mt-2.5 flex-row flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
          <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Playback Speed
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {SPEED_OPTIONS.map((opt) => {
              const active = speed === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setSpeed(opt);
                    if (videoElRef.current) {
                      videoElRef.current.playbackRate = opt;
                    }
                  }}
                  className={`rounded-lg px-2.5 py-1 ${
                    active ? 'bg-brand-saffron' : 'bg-slate-800'
                  }`}
                >
                  <Text
                    className={`text-[11px] font-extrabold ${
                      active ? 'text-brand-ink' : 'text-slate-200'
                    }`}
                  >
                    {opt}x
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </div>
  );
};

export default function CoursePlayerScreen() {
  usePreventScreenCapture();

  useEffect(() => {
    const bridge = getDesktopBridge();
    void bridge?.setContentProtection(true);
  }, []);

  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWideTheatre = width >= 960;
  const params = useLocalSearchParams<{
    lessonId?: string;
    sessionId?: string;
    courseId?: string;
    resumeAt?: string;
  }>();
  const profile = useAuthStore((s) => s.profile);
  const [resumeSeconds, setResumeSeconds] = useState<number>(
    Math.max(0, Math.floor(Number(params.resumeAt || 0) || 0)),
  );
  const [showResumedBanner, setShowResumedBanner] = useState(false);
  const lastSavedProgressAtRef = useRef<number>(0);
  const didNativeSeekRef = useRef(false);
  const awardedClassIdsRef = useRef<Set<string>>(new Set());
  const [snapToast, setSnapToast] = useState<string | null>(null);

  const [activeLessonId, setActiveLessonId] = useState<string>(
    params.lessonId ?? '',
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(
    params.sessionId ?? '',
  );
  const [course, setCourse] = useState<Pick<Course, 'id' | 'title'> | null>(
    null,
  );
  const [lessons, setLessons] = useState<RecordedLesson[]>([]);
  const [playback, setPlayback] = useState<PlaybackResponse | null>(null);
  const [videoSaving, setVideoSaving] = useState(false);
  const [videoSavedOffline, setVideoSavedOffline] = useState(false);

  useEffect(() => {
    const lid = activeLessonId || playback?.lessonId;
    if (!lid || Platform.OS === 'web') {
      setVideoSavedOffline(false);
      return;
    }
    void getOfflineVideoUriForLesson(lid).then((uri) =>
      setVideoSavedOffline(Boolean(uri)),
    );
  }, [activeLessonId, playback?.lessonId]);

  const handleDownloadVideoOffline = useCallback(async () => {
    if (!playback || !params.courseId || !playback.videoUrl) return;
    if (Platform.OS === 'web') {
      Alert.alert(
        'Android App Feature',
        'Private encrypted offline video downloads are available inside the TechStood Android app.',
      );
      return;
    }
    if (playback.videoProvider === 'youtube' || playback.youtubeVideoId) {
      Alert.alert(
        'Protected Stream',
        'This class is streamed via YouTube and cannot be saved offline directly.',
      );
      return;
    }
    setVideoSaving(true);
    try {
      await downloadLessonVideoOffline({
        lessonId: activeLessonId || playback.lessonId || playback.sessionId || `vid_${Date.now()}`,
        courseId: params.courseId,
        courseTitle: course?.title ?? 'TechStood Batch',
        lessonTitle: playback.title,
        videoUrl: playback.videoUrl,
      });
      setVideoSavedOffline(true);
      setSnapToast('Video saved privately inside Downloads');
      setTimeout(() => setSnapToast(null), 2800);
    } catch (err) {
      Alert.alert(
        'Download Failed',
        err instanceof Error ? err.message : 'Unable to save video offline.',
      );
    } finally {
      setVideoSaving(false);
    }
  }, [activeLessonId, course?.title, params.courseId, playback]);

  const handleSaveInAppSnap = useCallback(
    async (imageDataUrl: string | undefined, timestampSeconds: number) => {
      if (!playback || !params.courseId) return;
      let resolvedImage = imageDataUrl;
      if (!resolvedImage && playback.youtubeVideoId) {
        resolvedImage = `https://img.youtube.com/vi/${playback.youtubeVideoId}/hqdefault.jpg`;
      }
      await saveInAppSnap(profile?.id, {
        courseId: params.courseId,
        courseTitle: course?.title ?? 'TechStood Batch',
        lessonId: activeLessonId || playback.lessonId || undefined,
        sessionId: activeSessionId || playback.sessionId || undefined,
        title: playback.title,
        timestampSeconds,
        imageDataUrl: resolvedImage,
      });
      setSnapToast(
        resolvedImage
          ? `Screenshot saved inside Downloads (${formatSeconds(timestampSeconds)})`
          : `Timestamp snap saved inside Downloads (${formatSeconds(timestampSeconds)})`,
      );
      setTimeout(() => setSnapToast(null), 2800);
    },
    [
      activeLessonId,
      activeSessionId,
      course?.title,
      params.courseId,
      playback,
      profile?.id,
    ],
  );
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Native Android/iOS expo-video controls state
  const videoViewRef = useRef<VideoView>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [playerStatus, setPlayerStatus] = useState<string>('loading');
  const [barWidth, setBarWidth] = useState(1);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);

  const [downloadedMap, setDownloadedMap] = useState<
    Record<string, DownloadedNoteItem>
  >({});
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const isWeb = Platform.OS === 'web';
  const isYouTubeMode =
    playback?.videoProvider === 'youtube' && Boolean(playback.youtubeVideoId);

  const player = useVideoPlayer(null, (p) => {
    p.loop = false;
    p.preservesPitch = true;
    p.timeUpdateEventInterval = 0.5;
  });

  const reportProgress = useCallback(
    (posSeconds: number, durSeconds: number, force = false) => {
      if (!playback || !params.courseId) return;
      const now = Date.now();
      if (!force && now - lastSavedProgressAtRef.current < 5000) return;
      if (posSeconds < 10 && !force) return;
      lastSavedProgressAtRef.current = now;
      void saveWatchProgress(profile?.id, {
        lessonId: activeLessonId || playback.lessonId || undefined,
        sessionId: activeSessionId || playback.sessionId || undefined,
        courseId: params.courseId,
        courseTitle: course?.title,
        title: playback.title,
        subject: playback.subject,
        positionSeconds: posSeconds,
        durationSeconds: durSeconds || playback.duration || 0,
      });

      const targetDur = durSeconds || playback.duration || 0;
      const refId = activeLessonId || playback.lessonId || activeSessionId;
      if (
        refId &&
        targetDur > 0 &&
        posSeconds / targetDur >= 0.9 &&
        !awardedClassIdsRef.current.has(refId)
      ) {
        awardedClassIdsRef.current.add(refId);
        void awardRewardPoints(
          'class_complete',
          refId,
          `Completed: ${playback.title}`,
        ).then((res) => {
          if (res?.awarded) {
            setSnapToast(`+${res.pointsAdded} Reward Points earned! 🎉`);
            setTimeout(() => setSnapToast(null), 3200);
          }
        });
      }
    },
    [
      activeLessonId,
      activeSessionId,
      course?.title,
      params.courseId,
      playback,
      profile?.id,
    ],
  );

  useEffect(() => {
    if (isWeb) return;
    const subPlaying = player.addListener('playingChange', (ev) => {
      setIsPlaying(ev.isPlaying);
      if (!ev.isPlaying && player.currentTime >= 10) {
        reportProgress(player.currentTime, player.duration, true);
      }
    });
    const subTime = player.addListener('timeUpdate', (ev) => {
      setCurrentTime(ev.currentTime);
      if (player.duration > 0) {
        setDuration(player.duration);
        reportProgress(ev.currentTime, player.duration);
      }
    });
    const subStatus = player.addListener('statusChange', (ev) => {
      setPlayerStatus(ev.status);
      if (ev.status === 'readyToPlay' && player.duration > 0) {
        setDuration(player.duration);
        if (
          !didNativeSeekRef.current &&
          resumeSeconds >= 10 &&
          resumeSeconds < player.duration * 0.92
        ) {
          didNativeSeekRef.current = true;
          player.currentTime = resumeSeconds;
          setShowResumedBanner(true);
        }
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
      try {
        player.pause();
      } catch {
        // ignore
      }
    };
  }, [isWeb, player, reportProgress, resumeSeconds]);

  useEffect(() => {
    let active = true;
    didNativeSeekRef.current = false;
    setShowResumedBanner(false);
    const paramPos = Math.max(0, Math.floor(Number(params.resumeAt || 0) || 0));
    if (paramPos >= 10) {
      setResumeSeconds(paramPos);
      setShowResumedBanner(true);
      return () => {
        active = false;
      };
    }
    void getSavedWatchPosition(profile?.id, {
      lessonId: activeLessonId || undefined,
      sessionId: activeSessionId || undefined,
    }).then((saved) => {
      if (!active || !saved) return;
      if (!saved.completed && saved.positionSeconds >= 10 && saved.percent < 92) {
        setResumeSeconds(saved.positionSeconds);
        setShowResumedBanner(true);
      } else {
        setResumeSeconds(0);
      }
    });
    return () => {
      active = false;
    };
  }, [activeLessonId, activeSessionId, params.resumeAt, profile?.id]);

  // Also track approximate elapsed watch time for Stealth YouTube embeds so students get Resume bar
  useEffect(() => {
    if (!isYouTubeMode || !playback || loading) return;
    let elapsed = resumeSeconds;
    const estDur = Math.max(60, Number(playback.duration || 1800));
    const timer = setInterval(() => {
      elapsed += 10;
      if (elapsed <= estDur) {
        reportProgress(elapsed, estDur, true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [isYouTubeMode, loading, playback, reportProgress, resumeSeconds]);

  const refreshDownloaded = useCallback(async () => {
    const list = await getDownloadedNotes();
    const map: Record<string, DownloadedNoteItem> = {};
    for (const item of list) {
      map[item.lessonId] = item;
    }
    setDownloadedMap(map);
  }, []);

  const loadPlaybackContent = useCallback(
    async (targetLessonId: string, targetSessionId: string) => {
      setLoading(true);
      setErrorMsg(null);
      setPlayback(null);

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

          if (!resolvedLessonId && !targetSessionId && list[0]) {
            resolvedLessonId = list[0].id;
            setActiveLessonId(list[0].id);
          }
        }

        let data: PlaybackResponse;
        if (targetSessionId) {
          data = await api.get<PlaybackResponse>(
            `/api/videos/sessions/${targetSessionId}/playback`,
          );
        } else if (resolvedLessonId) {
          data = await api.get<PlaybackResponse>(
            `/api/videos/lessons/${resolvedLessonId}/playback`,
          );
        } else {
          setErrorMsg('No recorded lecture selected.');
          return;
        }

        setPlayback(data);
        setCurrentTime(0);
        setDuration(data.duration || 0);
        setPlaybackSpeed(1);

        if (!isWeb && data.videoProvider !== 'youtube' && data.videoUrl) {
          setPlayerStatus('loading');
          try {
            player.replace(data.videoUrl);
            player.playbackRate = 1;
            player.play();
          } catch (loadErr) {
            setErrorMsg(
              loadErr instanceof Error
                ? loadErr.message
                : 'Could not initialize native video playback.',
            );
          }
        }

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
    [isWeb, params.courseId, player],
  );

  useEffect(() => {
    refreshDownloaded();
    void loadPlaybackContent(activeLessonId, activeSessionId);
  }, [activeLessonId, activeSessionId, loadPlaybackContent, refreshDownloaded]);

  const currentLessonIndex = useMemo(
    () => lessons.findIndex((l) => l.id === activeLessonId),
    [activeLessonId, lessons],
  );

  const selectLesson = (lessonId: string) => {
    try {
      if (!isWeb) player.pause();
    } catch {
      // ignore
    }
    setActiveSessionId('');
    setActiveLessonId(lessonId);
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

  const nativeProgressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeDownloadedPdf = playback
    ? downloadedMap[playback.lessonId]
    : undefined;
  const stageHeight = isWideTheatre
    ? Math.min(460, Math.round(width * 0.36))
    : Math.max(220, Math.min(340, Math.round(width * 0.5625)));

  const playlistContent =
    lessons.length > 0 ? (
      <View>
        <Text className="mb-2.5 text-sm font-extrabold text-brand-ink">
          Batch Lectures ({lessons.length})
        </Text>
        {lessons.map((item, idx) => {
          const isCurrent = item.id === activeLessonId && !activeSessionId;
          return (
            <Pressable
              key={item.id}
              onPress={() => selectLesson(item.id)}
              className={`mb-2.5 flex-row items-center justify-between rounded-2xl border p-3.5 ${
                isCurrent
                  ? 'border-brand-crimson bg-red-50/75'
                  : 'border-brand-border bg-white'
              }`}
            >
              <View className="flex-1 pr-3">
                <View className="flex-row flex-wrap items-center gap-1.5">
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
                  {item.pdf_notes_url ? ' • PDF Included' : ''}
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
      </View>
    ) : null;

  const prevLesson =
    currentLessonIndex > 0 ? lessons[currentLessonIndex - 1] : undefined;
  const nextLesson =
    currentLessonIndex >= 0 && currentLessonIndex < lessons.length - 1
      ? lessons[currentLessonIndex + 1]
      : undefined;

  const detailsAndActions = (
    <View>
      {/* Lecture Navigation & Doubt Bar */}
      <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm">
        <View className="flex-row items-center gap-2">
          {snapToast ? (
            <View className="rounded-xl bg-emerald-600 px-3 py-2">
              <Text className="text-[11px] font-extrabold text-white">
                {snapToast}
              </Text>
            </View>
          ) : null}
          {showResumedBanner && resumeSeconds >= 10 ? (
            <Pressable
              onPress={() => {
                setShowResumedBanner(false);
                setResumeSeconds(0);
                if (!isWeb) player.currentTime = 0;
              }}
              className="rounded-xl bg-amber-100 px-3 py-2"
            >
              <Text className="text-[11px] font-extrabold text-amber-900">
                Resumed {formatSeconds(resumeSeconds)} • Start Over
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            disabled={!prevLesson}
            onPress={() => {
              if (prevLesson) selectLesson(prevLesson.id);
            }}
            className={`flex-row items-center gap-1 rounded-xl px-3 py-2 ${
              !prevLesson ? 'bg-slate-100 opacity-50' : 'bg-slate-100'
            }`}
          >
            <ChevronLeft color="#0F172A" size={14} />
            <Text className="text-xs font-extrabold text-brand-ink">
              Previous
            </Text>
          </Pressable>
          <Pressable
            disabled={!nextLesson}
            onPress={() => {
              if (nextLesson) selectLesson(nextLesson.id);
            }}
            className={`flex-row items-center gap-1 rounded-xl px-3 py-2 ${
              !nextLesson ? 'bg-slate-100 opacity-50' : 'bg-brand-crimson'
            }`}
          >
            <Text
              className={`text-xs font-extrabold ${
                !nextLesson ? 'text-brand-ink' : 'text-white'
              }`}
            >
              Next Lecture
            </Text>
            <ChevronRight
              color={!nextLesson ? '#0F172A' : '#FFFFFF'}
              size={14}
            />
          </Pressable>
        </View>

        {params.courseId ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/course/[courseId]',
                params: { courseId: params.courseId, tab: 'doubts' },
              } as Href)
            }
            className="flex-row items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-2"
          >
            <MessageCircleQuestion color="#4F46E5" size={14} />
            <Text className="text-xs font-extrabold text-indigo-700">
              Ask Doubt
            </Text>
          </Pressable>
        ) : null}
      </View>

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
    </View>
  );

  const playerStage = loading ? (
    <View
      style={{ height: stageHeight }}
      className="w-full items-center justify-center bg-black"
    >
      <ActivityIndicator size="large" color="#D9232D" />
      <Text className="mt-2 text-xs font-semibold text-slate-300">
        Loading protected stream...
      </Text>
    </View>
  ) : errorMsg ? (
    <View
      style={{ height: stageHeight }}
      className="w-full items-center justify-center bg-black p-5"
    >
      <Text className="text-center text-xs font-bold text-red-400">
        {errorMsg}
      </Text>
      <Pressable
        onPress={() => void loadPlaybackContent(activeLessonId, activeSessionId)}
        className="mt-3 rounded-xl bg-brand-crimson px-4 py-2"
      >
        <Text className="text-xs font-extrabold text-white">Retry Stream</Text>
      </Pressable>
    </View>
  ) : isYouTubeMode && playback?.youtubeVideoId ? (
    <StealthYouTubePlayer
      videoId={playback.youtubeVideoId}
      watermarkLabel={watermarkText}
      height={stageHeight}
    />
  ) : isWeb && playback?.videoUrl ? (
    <WebVodPlayer
      videoUrl={playback.videoUrl}
      watermarkText={watermarkText}
      stageHeight={stageHeight}
      initialSeekSeconds={resumeSeconds}
      onProgress={(pos, dur) => reportProgress(pos, dur)}
      onCaptureSnap={(dataUrl, ts) => void handleSaveInAppSnap(dataUrl, ts)}
      onPlaybackError={setErrorMsg}
    />
  ) : (
    <>
      <View
        style={{ height: stageHeight }}
        className="relative w-full bg-black"
      >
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

      {/* Native Controls Bar */}
      <View className="border-b border-slate-800 bg-slate-900 px-4 py-3">
        <Pressable
          onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (duration <= 0 || barWidth <= 0) return;
            const ratio = Math.max(
              0,
              Math.min(1, e.nativeEvent.locationX / barWidth),
            );
            player.currentTime = ratio * duration;
          }}
          className="py-2"
        >
          <View className="h-2 w-full overflow-hidden rounded-full bg-slate-700">
            <View
              style={{ width: `${nativeProgressPct}%` }}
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
              onPress={() => player.seekBy(-10)}
              className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
            >
              <RotateCcw color="#FFFFFF" size={14} />
              <Text className="text-[11px] font-extrabold text-white">10s</Text>
            </Pressable>

            <Pressable
              onPress={() => (isPlaying ? player.pause() : player.play())}
              className="h-10 w-10 items-center justify-center rounded-full bg-brand-crimson"
            >
              {isPlaying ? (
                <Pause color="#FFFFFF" size={18} />
              ) : (
                <Play color="#FFFFFF" size={18} />
              )}
            </Pressable>

            <Pressable
              onPress={() => player.seekBy(10)}
              className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
            >
              <Text className="text-[11px] font-extrabold text-white">10s</Text>
              <RotateCw color="#FFFFFF" size={14} />
            </Pressable>
          </View>

          <View className="flex-row items-center gap-2">
            {Platform.OS !== 'web' ? (
              <Pressable
                disabled={videoSaving || videoSavedOffline}
                onPress={() => void handleDownloadVideoOffline()}
                accessibilityLabel="Save video offline in-app"
                className={`flex-row items-center gap-1 rounded-lg px-2 py-1.5 ${
                  videoSavedOffline ? 'bg-emerald-900/70' : 'bg-slate-800'
                }`}
              >
                <Download
                  color={videoSavedOffline ? '#34D399' : '#FFFFFF'}
                  size={13}
                />
                <Text className="text-[10px] font-extrabold text-white">
                  {videoSaving
                    ? 'Saving...'
                    : videoSavedOffline
                      ? 'Saved'
                      : 'Offline'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                void (async () => {
                  const ts = Math.floor(currentTime);
                  let frameUri: string | undefined;
                  try {
                    const anyPlayer = player as unknown as {
                      generateThumbnailsAsync?: (
                        times: number[],
                      ) => Promise<Array<{ uri?: string }>>;
                    };
                    if (typeof anyPlayer.generateThumbnailsAsync === 'function') {
                      const thumbs = await anyPlayer.generateThumbnailsAsync([ts]);
                      frameUri = thumbs?.[0]?.uri;
                    }
                  } catch {
                    frameUri = undefined;
                  }
                  await handleSaveInAppSnap(frameUri, ts);
                })();
              }}
              accessibilityLabel="Save in-app video snapshot"
              className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
            >
              <Camera color="#FBBF24" size={15} />
            </Pressable>
            <Pressable
              onPress={() => setNativeFullscreen(true)}
              className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
            >
              <Maximize2 color="#FFFFFF" size={15} />
            </Pressable>
          </View>
        </View>

        {/* Fullscreen Landscape Modal with Full Custom Controls (10s Back / Play-Pause / 10s Forward / Snap / Exit) */}
        <Modal
          visible={nativeFullscreen}
          animationType="fade"
          supportedOrientations={[
            'landscape',
            'landscape-left',
            'landscape-right',
            'portrait',
          ]}
          onRequestClose={() => setNativeFullscreen(false)}
        >
          <View className="flex-1 bg-black">
            <VideoView
              player={player}
              contentFit="contain"
              nativeControls={false}
              allowsFullscreen={false}
              style={{ flex: 1, width: '100%' }}
            />
            <WatermarkOverlay label={watermarkText} />
            <View className="absolute bottom-0 left-0 right-0 bg-black/75 px-5 pb-6 pt-3">
              <Pressable
                onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
                onPress={(e) => {
                  if (duration <= 0 || barWidth <= 0) return;
                  const ratio = Math.max(
                    0,
                    Math.min(1, e.nativeEvent.locationX / barWidth),
                  );
                  player.currentTime = ratio * duration;
                }}
                className="py-2"
              >
                <View className="h-2 w-full overflow-hidden rounded-full bg-white/30">
                  <View
                    style={{ width: `${nativeProgressPct}%` }}
                    className="h-full rounded-full bg-brand-crimson"
                  />
                </View>
              </Pressable>

              <View className="mt-1 flex-row items-center justify-between">
                <Text className="text-xs font-bold text-white">
                  {formatSeconds(currentTime)} / {formatSeconds(duration)}
                </Text>

                <View className="flex-row items-center gap-3">
                  <Pressable
                    onPress={() => player.seekBy(-10)}
                    className="flex-row items-center gap-1 rounded-xl bg-white/20 px-3 py-2"
                  >
                    <RotateCcw color="#FFFFFF" size={16} />
                    <Text className="text-xs font-extrabold text-white">10s</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => (isPlaying ? player.pause() : player.play())}
                    className="h-11 w-11 items-center justify-center rounded-full bg-brand-crimson"
                  >
                    {isPlaying ? (
                      <Pause color="#FFFFFF" size={20} />
                    ) : (
                      <Play color="#FFFFFF" size={20} />
                    )}
                  </Pressable>
                  <Pressable
                    onPress={() => player.seekBy(10)}
                    className="flex-row items-center gap-1 rounded-xl bg-white/20 px-3 py-2"
                  >
                    <Text className="text-xs font-extrabold text-white">10s</Text>
                    <RotateCw color="#FFFFFF" size={16} />
                  </Pressable>
                </View>

                <View className="flex-row items-center gap-2">
                  <Pressable
                    onPress={() =>
                      void handleSaveInAppSnap(
                        undefined,
                        Math.floor(currentTime),
                      )
                    }
                    className="h-9 w-9 items-center justify-center rounded-xl bg-white/20"
                  >
                    <Camera color="#FBBF24" size={16} />
                  </Pressable>
                  <Pressable
                    onPress={() => setNativeFullscreen(false)}
                    className="h-9 w-9 items-center justify-center rounded-xl bg-white/20"
                  >
                    <Minimize2 color="#FFFFFF" size={16} />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </Modal>

        <View className="mt-3 flex-row flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
          <Text className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Speed
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {SPEED_OPTIONS.map((speed) => {
              const active = playbackSpeed === speed;
              return (
                <Pressable
                  key={speed}
                  onPress={() => {
                    player.playbackRate = speed;
                    setPlaybackSpeed(speed);
                  }}
                  className={`rounded-lg px-2.5 py-1 ${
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
  );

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
              {playback?.subject ? ` • ${playback.subject}` : ''}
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

      {isWideTheatre ? (
        <View className="flex-1 flex-row bg-brand-paper">
          <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 40 }}>
            {playerStage}
            <View className="p-4">{detailsAndActions}</View>
          </ScrollView>
          {lessons.length > 0 ? (
            <View className="w-96 border-l border-slate-200 bg-slate-50">
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                {playlistContent}
              </ScrollView>
            </View>
          ) : null}
        </View>
      ) : (
        <>
          {playerStage}
          <ScrollView
            className="flex-1 bg-brand-paper"
            contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
          >
            {detailsAndActions}
            {playlistContent}
          </ScrollView>
        </>
      )}
    </ScreenSafeArea>
  );
}
