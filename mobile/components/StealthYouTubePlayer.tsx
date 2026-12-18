import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  Text,
  TurboModuleRegistry,
  View,
  useWindowDimensions,
} from 'react-native';
import type { YoutubeIframeProps, YoutubeIframeRef } from 'react-native-youtube-iframe';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  ShieldAlert,
} from 'lucide-react-native';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

const formatTime = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

type YoutubeComponentType = React.ForwardRefExoticComponent<
  YoutubeIframeProps & React.RefAttributes<YoutubeIframeRef>
>;

/**
 * Safely resolves `react-native-youtube-iframe` only when the native WebView
 * TurboModule is compiled into the binary. Prevents top-level startup crashes
 * (`TurboModuleRegistry.getEnforcing('RNCWebViewModule')`) on older dev APKs.
 */
const resolveYoutubePlayer = (): YoutubeComponentType | null => {
  if (Platform.OS !== 'web') {
    try {
      const hasNativeWebView = Boolean(
        TurboModuleRegistry.get('RNCWebViewModule'),
      );
      if (!hasNativeWebView) {
        return null;
      }
    } catch {
      return null;
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-youtube-iframe') as {
      default?: YoutubeComponentType;
    };
    return mod.default ?? null;
  } catch {
    return null;
  }
};

interface PlayerErrorBoundaryState {
  hasError: boolean;
}

class PlayerErrorBoundary extends Component<
  { children: React.ReactNode },
  PlayerErrorBoundaryState
> {
  state: PlayerErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PlayerErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex-1 items-center justify-center bg-slate-950 p-5">
          <Text className="text-center text-xs font-extrabold text-amber-300">
            WebView Rebuild Required for Masked Stream
          </Text>
          <Text className="mt-1 text-center text-[11px] text-slate-300">
            Rebuild your Android APK (EAS Build or npx expo run:android) to
            enable react-native-webview.
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export interface StealthYouTubePlayerProps {
  videoId: string;
  watermarkLabel: string;
  isLive?: boolean;
  height?: number;
}

/**
 * 100% Masked Stealth YouTube Player:
 * - Zero YouTube branding, controls, title bar, or "Watch on YouTube" links accessible
 * - Full-bleed transparent touch blocker over the WebView so taps never open YouTube
 * - Custom native Play/Pause, +/-10s seek, progress scrubber, speed (1x-2x), and fullscreen modal
 * - Floating anti-piracy WatermarkOverlay layered above the player
 */
export const StealthYouTubePlayer: React.FC<StealthYouTubePlayerProps> = ({
  videoId,
  watermarkLabel,
  isLive = false,
  height = 230,
}) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const inlineRef = useRef<YoutubeIframeRef | null>(null);
  const fullscreenRef = useRef<YoutubeIframeRef | null>(null);
  const webIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isWeb = Platform.OS === 'web';
  const YoutubePlayer = useMemo(
    () => (isWeb ? null : resolveYoutubePlayer()),
    [isWeb],
  );

  const [playing, setPlaying] = useState(true);
  const [ready, setReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [barWidth, setBarWidth] = useState(1);
  const [showCenterIcon, setShowCenterIcon] = useState(false);

  const responsiveHeight = useMemo(() => {
    if (height && height > 260) return height;
    if (screenWidth >= 960) {
      return Math.min(440, Math.round(screenWidth * 0.36));
    }
    return Math.max(220, Math.min(340, Math.round(screenWidth * 0.5625)));
  }, [height, screenWidth]);

  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setReady(true), 2500);
    return () => clearTimeout(t);
  }, [ready, videoId]);

  const activeRef = isFullscreen ? fullscreenRef : inlineRef;

  const postWebCommand = (func: string, args: unknown[] = []) => {
    try {
      webIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        '*',
      );
    } catch {
      // ignore iframe communication errors
    }
  };

  useEffect(() => {
    setReady(false);
    setPlayerError(null);
    setCurrentTime(0);
    setDuration(0);
    setPlaying(true);
  }, [videoId]);

  useEffect(() => {
    if (!isWeb || typeof window === 'undefined') return;
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      try {
        const payload = JSON.parse(event.data) as {
          event?: string;
          info?: { currentTime?: number; duration?: number; playerState?: number };
        };
        if (payload.event === 'onReady') {
          setReady(true);
        } else if (payload.event === 'infoDelivery' && payload.info) {
          if (typeof payload.info.currentTime === 'number') {
            setCurrentTime(payload.info.currentTime);
          }
          if (
            typeof payload.info.duration === 'number' &&
            payload.info.duration > 0
          ) {
            setDuration(payload.info.duration);
          }
          if (payload.info.playerState === 1) {
            setPlaying(true);
            setReady(true);
          } else if (
            payload.info.playerState === 2 ||
            payload.info.playerState === 0
          ) {
            setPlaying(false);
          }
        }
      } catch {
        // ignore unrelated postMessage events
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isWeb]);

  useEffect(() => {
    if (isWeb) {
      postWebCommand('setPlaybackRate', [playbackSpeed]);
    }
  }, [isWeb, playbackSpeed]);

  useEffect(() => {
    if (!ready || !YoutubePlayer) return;
    let mounted = true;

    const interval = setInterval(async () => {
      try {
        const ref = isFullscreen ? fullscreenRef.current : inlineRef.current;
        if (!ref) return;
        const [cur, dur] = await Promise.all([
          ref.getCurrentTime(),
          ref.getDuration(),
        ]);
        if (!mounted) return;
        if (typeof cur === 'number' && !Number.isNaN(cur)) {
          setCurrentTime(cur);
        }
        if (typeof dur === 'number' && dur > 0 && !Number.isNaN(dur)) {
          setDuration(dur);
        }
      } catch {
        // ignore transient bridge errors
      }
    }, 500);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [YoutubePlayer, isFullscreen, ready]);

  if (!isWeb && !YoutubePlayer) {
    return (
      <View
        style={{ height }}
        className="relative w-full items-center justify-center bg-slate-950 px-6"
      >
        <ShieldAlert color="#F59E0B" size={30} />
        <Text className="mt-2.5 text-center text-sm font-extrabold text-white">
          APK Rebuild Required for Masked Stream
        </Text>
        <Text className="mt-1 text-center text-xs leading-4 text-slate-300">
          Your current dev-client APK does not include native WebView yet. Build
          a fresh APK via EAS Build or Android Studio, or upload Direct MP4 /
          LiveKit streams which play without rebuilding.
        </Text>
        <WatermarkOverlay label={watermarkLabel} />
      </View>
    );
  }

  const handleStateChange = (state: string) => {
    if (state === 'playing') {
      setPlaying(true);
      setReady(true);
    } else if (state === 'paused' || state === 'ended') {
      setPlaying(false);
    }
  };

  const handleTogglePlay = () => {
    setPlaying((prev) => {
      const next = !prev;
      if (isWeb) {
        postWebCommand(next ? 'playVideo' : 'pauseVideo');
      }
      return next;
    });
    setShowCenterIcon(true);
    setTimeout(() => setShowCenterIcon(false), 900);
  };

  const handleSeekBy = async (deltaSeconds: number) => {
    try {
      if (isWeb) {
        const target = Math.max(
          0,
          duration > 0
            ? Math.min(duration, currentTime + deltaSeconds)
            : currentTime + deltaSeconds,
        );
        postWebCommand('seekTo', [target, true]);
        setCurrentTime(target);
        return;
      }
      const ref = activeRef.current;
      const cur = (await ref?.getCurrentTime()) ?? currentTime;
      const target = Math.max(
        0,
        duration > 0 ? Math.min(duration, cur + deltaSeconds) : cur + deltaSeconds,
      );
      ref?.seekTo(target, true);
      setCurrentTime(target);
    } catch {
      // ignore
    }
  };

  const handleProgressPress = (locationX: number) => {
    if (isLive || duration <= 0 || barWidth <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / barWidth));
    const target = ratio * duration;
    if (isWeb) {
      postWebCommand('seekTo', [target, true]);
    } else {
      activeRef.current?.seekTo(target, true);
    }
    setCurrentTime(target);
  };

  const handleJumpToLive = () => {
    if (duration > 0) {
      const liveEdge = Math.max(0, duration - 2);
      if (isWeb) {
        postWebCommand('seekTo', [liveEdge, true]);
      } else {
        activeRef.current?.seekTo(liveEdge, true);
      }
    }
    if (isWeb) {
      postWebCommand('playVideo');
    }
    setPlaying(true);
  };

  const renderMaskedStage = (
    stageHeight: number,
    refObj: React.MutableRefObject<YoutubeIframeRef | null>,
    shouldPlay: boolean,
  ) => {
    const cropMargin = 22;
    const iframeHeight = stageHeight + cropMargin * 2;
    const webEmbedUrl = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?enablejsapi=1&controls=0&modestbranding=1&rel=0&iv_load_policy=3&autoplay=1&playsinline=1&fs=0`;

    return (
      <View
        style={{ height: stageHeight }}
        className="relative w-full overflow-hidden bg-black"
      >
        <PlayerErrorBoundary>
          <View style={{ marginTop: -cropMargin, height: iframeHeight }}>
            {isWeb ? (
              React.createElement('iframe', {
                ref: webIframeRef,
                src: webEmbedUrl,
                title: 'Protected Video Stream',
                style: {
                  width: '100%',
                  height: `${iframeHeight}px`,
                  border: '0px',
                  pointerEvents: 'none',
                },
                allow:
                  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
                onLoad: () => {
                  setReady(true);
                  try {
                    webIframeRef.current?.contentWindow?.postMessage(
                      JSON.stringify({ event: 'listening' }),
                      '*',
                    );
                  } catch {
                    // ignore
                  }
                },
              })
            ) : YoutubePlayer ? (
              <YoutubePlayer
                ref={refObj}
                height={iframeHeight}
                videoId={videoId}
                play={shouldPlay}
                playbackRate={playbackSpeed}
                forceAndroidAutoplay={true}
                allowWebViewZoom={false}
                initialPlayerParams={
                  {
                    controls: false,
                    modestbranding: true,
                    rel: false,
                    iv_load_policy: 3,
                    preventFullScreen: true,
                    showClosedCaptions: false,
                    loop: false,
                  } as Record<string, unknown>
                }
                webViewProps={{
                  allowsInlineMediaPlayback: true,
                  mediaPlaybackRequiresUserAction: false,
                  setSupportMultipleWindows: false,
                  overScrollMode: 'never',
                  bounces: false,
                }}
                onReady={() => setReady(true)}
                onChangeState={handleStateChange}
                onError={(err) => setPlayerError(err)}
              />
            ) : null}
          </View>
        </PlayerErrorBoundary>

        {/* Full-bleed transparent touch-interceptor so students can NEVER tap YouTube chrome */}
        <Pressable
          onPress={handleTogglePlay}
          className="absolute inset-0 z-10 items-center justify-center"
        >
          {!ready && !playerError ? (
            <View className="items-center rounded-2xl bg-black/75 px-4 py-3">
              <ActivityIndicator color="#D9232D" />
              <Text className="mt-1.5 text-[11px] font-bold text-slate-200">
                Loading encrypted stream...
              </Text>
            </View>
          ) : playerError ? (
            <View className="items-center rounded-2xl bg-black/85 px-4 py-3">
              <Text className="text-xs font-extrabold text-red-400">
                Stream Unavailable ({playerError})
              </Text>
              <Text className="mt-1 text-[10px] text-slate-300">
                Ensure the video allows embedding (Unlisted / Public).
              </Text>
            </View>
          ) : showCenterIcon || !playing ? (
            <View className="h-12 w-12 items-center justify-center rounded-full bg-black/65">
              {playing ? (
                <Pause color="#FFFFFF" size={22} />
              ) : (
                <Play color="#FFFFFF" size={22} />
              )}
            </View>
          ) : null}
        </Pressable>

        {/* Floating anti-piracy user email/phone watermark above blocker */}
        <View pointerEvents="none" className="absolute inset-0 z-20">
          <WatermarkOverlay label={watermarkLabel} />
        </View>
      </View>
    );
  };

  const renderControlBar = (fullscreenMode: boolean) => {
    const progressPct =
      duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

    return (
      <View className="border-b border-slate-800 bg-slate-900 px-3.5 py-2.5">
        {isLive ? (
          <View className="mb-2 flex-row items-center justify-between">
            <View className="flex-row items-center gap-1.5 rounded-full bg-red-950 px-2.5 py-1">
              <Radio color="#EF4444" size={11} />
              <Text className="text-[10px] font-extrabold uppercase text-red-300">
                Live Broadcast
              </Text>
            </View>
            <Pressable
              onPress={handleJumpToLive}
              className="rounded-lg bg-slate-800 px-2.5 py-1"
            >
              <Text className="text-[10px] font-extrabold text-brand-saffron">
                Sync Live Edge
              </Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
            onPress={(e) => handleProgressPress(e.nativeEvent.locationX)}
            className="py-1.5"
          >
            <View className="h-2 w-full overflow-hidden rounded-full bg-slate-700">
              <View
                style={{ width: `${progressPct}%` }}
                className="h-full rounded-full bg-brand-crimson"
              />
            </View>
          </Pressable>
        )}

        <View className="mt-1 flex-row items-center justify-between">
          <Text className="text-[11px] font-bold text-slate-300">
            {isLive
              ? 'Protected Live'
              : `${formatTime(currentTime)} / ${formatTime(duration)}`}
          </Text>

          <View className="flex-row items-center gap-2.5">
            {!isLive ? (
              <Pressable
                onPress={() => handleSeekBy(-10)}
                className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
              >
                <RotateCcw color="#FFFFFF" size={13} />
                <Text className="text-[11px] font-extrabold text-white">10s</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleTogglePlay}
              className="h-9 w-9 items-center justify-center rounded-full bg-brand-crimson"
            >
              {playing ? (
                <Pause color="#FFFFFF" size={16} />
              ) : (
                <Play color="#FFFFFF" size={16} />
              )}
            </Pressable>

            {!isLive ? (
              <Pressable
                onPress={() => handleSeekBy(10)}
                className="flex-row items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5"
              >
                <Text className="text-[11px] font-extrabold text-white">10s</Text>
                <RotateCw color="#FFFFFF" size={13} />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            onPress={() => setIsFullscreen((prev) => !prev)}
            className="h-8 w-8 items-center justify-center rounded-lg bg-slate-800"
          >
            {fullscreenMode ? (
              <Minimize2 color="#FFFFFF" size={15} />
            ) : (
              <Maximize2 color="#FFFFFF" size={15} />
            )}
          </Pressable>
        </View>

        {!isLive ? (
          <View className="mt-2.5 flex-row items-center justify-between border-t border-slate-800 pt-2">
            <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Speed
            </Text>
            <View className="flex-row gap-1.5">
              {SPEED_OPTIONS.map((speed) => {
                const active = playbackSpeed === speed;
                return (
                  <Pressable
                    key={speed}
                    onPress={() => setPlaybackSpeed(speed)}
                    className={`rounded-lg px-2.5 py-1 ${
                      active ? 'bg-brand-saffron' : 'bg-slate-800'
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-extrabold ${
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
        ) : null}
      </View>
    );
  };

  return (
    <View>
      {!isFullscreen ? (
        renderMaskedStage(responsiveHeight, inlineRef, playing)
      ) : (
        <View
          style={{ height: responsiveHeight }}
          className="items-center justify-center bg-black"
        >
          <Text className="text-xs font-bold text-slate-400">
            Playing in Fullscreen Mode
          </Text>
        </View>
      )}

      {!isFullscreen ? renderControlBar(false) : null}

      <Modal
        visible={isFullscreen}
        animationType="fade"
        supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => setIsFullscreen(false)}
      >
        <View className="flex-1 justify-center bg-black">
          {isFullscreen
            ? renderMaskedStage(
                Math.max(260, Math.min(screenHeight - 130, screenWidth * 0.65)),
                fullscreenRef,
                playing,
              )
            : null}
          {renderControlBar(true)}
        </View>
      </Modal>
    </View>
  );
};
