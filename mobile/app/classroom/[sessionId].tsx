import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  PermissionsAndroid,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  AudioSession,
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useParticipants,
} from '@livekit/react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { ConnectionState, type Participant } from 'livekit-client';
import {
  ArrowLeft,
  BarChart2,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  ShieldAlert,
  Users,
  Video,
  VideoOff,
} from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import { StealthYouTubePlayer } from '@/components/StealthYouTubePlayer';
import { LivePollCard } from '@/components/classroom/LivePollCard';
import {
  RaiseHandSheet,
  type RaisedHandStudent,
  type StageSpeakerItem,
} from '@/components/classroom/RaiseHandSheet';
import { StageGrid } from '@/components/classroom/StageGrid';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { api } from '@/lib/api';
import { getDesktopBridge } from '@/lib/desktopBridge';
import {
  WebStageRecorder,
  downloadRecordedBlobLocally,
} from '@/lib/stageRecorder';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { LiveSession, StageRole, StreamProvider } from '@/types';

let globalsRegistered = false;
const ensureLiveKitGlobals = (): boolean => {
  if (globalsRegistered) return true;
  try {
    registerGlobals();
    globalsRegistered = true;
    return true;
  } catch {
    return false;
  }
};

const requestMediaPermissionsAndroid = async (): Promise<void> => {
  if (Platform.OS !== 'android') return;
  const cameraPerm = PermissionsAndroid.PERMISSIONS.CAMERA;
  const audioPerm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  const perms = [cameraPerm, audioPerm].filter(
    (p): p is NonNullable<typeof p> => Boolean(p),
  );
  if (perms.length > 0) {
    await PermissionsAndroid.requestMultiple(perms);
  }
};

const encodeUtf8 = (text: string): Uint8Array => {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    bytes.push(text.charCodeAt(i) & 0xff);
  }
  return new Uint8Array(bytes);
};

const decodeUtf8 = (payload: Uint8Array): string => {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(payload);
  }
  return String.fromCharCode(...Array.from(payload));
};

interface ChatMessage {
  id: string;
  senderIdentity: string;
  senderName: string;
  senderRole: StageRole;
  text: string;
  sentAt: number;
}

interface RaiseHandPacket {
  type: 'raise_hand';
  action: 'raise' | 'lower';
  identity: string;
  name: string;
  raisedAt: number;
}

interface ClassroomSessionResponse {
  streamProvider?: StreamProvider;
  youtubeVideoId?: string | null;
  token: string;
  url: string;
  roomName: string;
  role: StageRole;
  sessionId: string;
}

type BottomTab = 'chat' | 'polls';

export default function ClassroomScreen() {
  usePreventScreenCapture();

  useEffect(() => {
    const bridge = getDesktopBridge();
    void bridge?.setContentProtection(true);
    return () => {
      void bridge?.setContentProtection(false);
    };
  }, []);

  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [session, setSession] = useState<LiveSession | null>(null);
  const [tokenData, setTokenData] = useState<ClassroomSessionResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [webrtcReady] = useState(() => ensureLiveKitGlobals());
  const roomConnectedRef = useRef(false);

  // Automatic Teacher & Student Attendance heartbeat (every 30s) and leave timestamp
  useEffect(() => {
    if (!session?.id || !session?.course_id || !profile?.id) return;

    const joinedAtMs = Date.now();

    const recordPresence = async (status: 'present' | 'left') => {
      const elapsedSeconds = Math.max(
        1,
        Math.round((Date.now() - joinedAtMs) / 1000),
      );
      try {
        await supabase.from('session_attendance').upsert(
          {
            session_id: session.id,
            course_id: session.course_id,
            user_id: profile.id,
            role: profile.role,
            last_seen_at: new Date().toISOString(),
            left_at: status === 'left' ? new Date().toISOString() : null,
            duration_seconds: elapsedSeconds,
            status,
          },
          { onConflict: 'session_id,user_id' },
        );
      } catch {
        // non-blocking
      }
    };

    recordPresence('present');
    const timer = setInterval(() => {
      recordPresence('present');
    }, 30000);

    return () => {
      clearInterval(timer);
      recordPresence('left');
    };
  }, [profile?.id, profile?.role, session?.course_id, session?.id]);

  const isYouTubeStream =
    tokenData?.streamProvider === 'youtube' ||
    session?.stream_provider === 'youtube';

  useEffect(() => {
    if (!webrtcReady || isYouTubeStream) return;
    AudioSession.startAudioSession().catch(() => undefined);
    return () => {
      AudioSession.stopAudioSession().catch(() => undefined);
    };
  }, [isYouTubeStream, webrtcReady]);

  const loadClassroom = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setErrorMsg(null);
    roomConnectedRef.current = false;
    try {
      const { data: sessionRow, error: sessionErr } = await supabase
        .from('live_sessions')
        .select('*')
        .eq('id', sessionId)
        .single<LiveSession>();

      if (sessionErr || !sessionRow) {
        setErrorMsg('Live session not found.');
        return;
      }
      setSession(sessionRow);

      const lkToken = await api.post<ClassroomSessionResponse>(
        '/api/livekit/tokens',
        { sessionId },
      );

      const provider = lkToken.streamProvider ?? sessionRow.stream_provider ?? 'livekit';
      if (provider === 'youtube') {
        if (!lkToken.youtubeVideoId && !sessionRow.youtube_video_id) {
          setErrorMsg('Unlisted YouTube Live Video ID is missing for this class.');
          return;
        }
        setTokenData({
          ...lkToken,
          streamProvider: 'youtube',
          youtubeVideoId:
            lkToken.youtubeVideoId ?? sessionRow.youtube_video_id ?? null,
        });
        return;
      }

      if (!lkToken.url || !lkToken.token) {
        setErrorMsg(
          'LiveKit credentials are missing on the backend (.env LIVEKIT_URL / API keys).',
        );
        return;
      }

      if (lkToken.role === 'teacher' || profile?.role === 'admin') {
        await requestMediaPermissionsAndroid();
      }

      setTokenData({ ...lkToken, streamProvider: 'livekit' });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to join live classroom.',
      );
    } finally {
      setLoading(false);
    }
  }, [profile?.role, sessionId]);

  useEffect(() => {
    loadClassroom();
  }, [loadClassroom]);

  if (loading) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-slate-950 p-6">
        <ActivityIndicator size="large" color="#D9232D" />
        <Text className="mt-3 text-sm font-bold text-white">
          Connecting to Secure Classroom...
        </Text>
      </ScreenSafeArea>
    );
  }

  if (errorMsg || !tokenData || !session || !profile) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-slate-950 p-6">
        <ShieldAlert color="#F59E0B" size={36} />
        <Text className="mt-3 text-center text-lg font-extrabold text-white">
          Unable to Connect
        </Text>
        <Text className="mt-2 text-center text-xs leading-5 text-slate-300">
          {errorMsg ?? 'Missing room token or user session.'}
        </Text>
        <View className="mt-5 flex-row gap-3">
          <Pressable
            onPress={() => router.back()}
            className="rounded-xl bg-slate-800 px-5 py-3"
          >
            <Text className="text-xs font-extrabold text-white">Go Back</Text>
          </Pressable>
          <Pressable
            onPress={loadClassroom}
            className="rounded-xl bg-brand-crimson px-5 py-3"
          >
            <Text className="text-xs font-extrabold text-white">Retry</Text>
          </Pressable>
        </View>
      </ScreenSafeArea>
    );
  }

  const watermarkLabel = `${profile.email}${profile.phone ? ` • ${profile.phone}` : ''}`;

  // STEALTH YOUTUBE LIVE MODE + REALTIME CHAT + POLLS
  if (tokenData.streamProvider === 'youtube' && tokenData.youtubeVideoId) {
    return (
      <StealthYouTubeLiveClassroom
        session={session}
        youtubeVideoId={tokenData.youtubeVideoId}
        isTeacher={tokenData.role === 'teacher'}
        userId={profile.id}
        userName={profile.full_name || profile.email}
        watermarkLabel={watermarkLabel}
      />
    );
  }

  if (!webrtcReady) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-slate-950 p-6">
        <ShieldAlert color="#F59E0B" size={36} />
        <Text className="mt-3 text-center text-lg font-extrabold text-white">
          Native WebRTC Dev Client Required
        </Text>
        <Text className="mt-2 text-center text-xs leading-5 text-slate-300">
          LiveKit WebRTC requires an Expo Development Build (npx expo
          run:android / run:ios).
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-5 rounded-xl bg-slate-800 px-5 py-3"
        >
          <Text className="text-xs font-extrabold text-white">Go Back</Text>
        </Pressable>
      </ScreenSafeArea>
    );
  }

  const isTeacherHost =
    tokenData.role === 'teacher' ||
    profile.role === 'teacher' ||
    profile.role === 'admin';

  return (
    <LiveKitRoom
      serverUrl={tokenData.url}
      token={tokenData.token}
      connect={true}
      audio={isTeacherHost}
      video={isTeacherHost}
      options={{ adaptiveStream: true, dynacast: true }}
      onConnected={() => {
        roomConnectedRef.current = true;
      }}
      onError={(err) => {
        setErrorMsg(
          err?.message
            ? `LiveKit Error: ${err.message}`
            : 'Unable to connect to LiveKit media server.',
        );
      }}
      onDisconnected={() => {
        if (!roomConnectedRef.current) {
          setErrorMsg(
            'LiveKit room disconnected before connecting. Verify LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on Render.',
          );
          return;
        }
        router.back();
      }}
    >
      <ClassroomRoomContent
        session={session}
        initialRole={tokenData.role}
        userId={profile.id}
        userName={profile.full_name || profile.email}
        watermarkLabel={watermarkLabel}
      />
    </LiveKitRoom>
  );
}

// ============================================================================
// STEALTH YOUTUBE LIVE CLASSROOM (Masked Video + Realtime Chat + Live Polls)
// ============================================================================

interface StealthYouTubeLiveClassroomProps {
  session: LiveSession;
  youtubeVideoId: string;
  isTeacher: boolean;
  userId: string;
  userName: string;
  watermarkLabel: string;
}

const StealthYouTubeLiveClassroom: React.FC<StealthYouTubeLiveClassroomProps> = ({
  session,
  youtubeVideoId,
  isTeacher,
  userId,
  userName,
  watermarkLabel,
}) => {
  const router = useRouter();
  const [bottomTab, setBottomTab] = useState<BottomTab>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => {
    const channel = supabase.channel(`yt-classroom-chat-${session.id}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on('broadcast', { event: 'chat' }, (payload) => {
        const msg = payload.payload as ChatMessage;
        if (msg?.id && msg?.text) {
          setMessages((prev) => [...prev.slice(-150), msg]);
        }
      })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [session.id]);

  const handleSendChat = async () => {
    const trimmed = chatInput.trim();
    if (!trimmed) return;

    const msgObj: ChatMessage = {
      id: `${userId}-${Date.now()}`,
      senderIdentity: userId,
      senderName: userName,
      senderRole: isTeacher ? 'teacher' : 'viewer',
      text: trimmed,
      sentAt: Date.now(),
    };

    setChatInput('');
    setMessages((prev) => [...prev.slice(-150), msgObj]);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'chat',
      payload: msgObj,
    });
  };

  const handleEndOrLeave = () => {
    if (isTeacher) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const endNow = window.confirm(
          'End this Live Session for all students?\n\nClick OK to END the session now, or Cancel to leave without ending.',
        );
        if (endNow) {
          void api
            .post('/api/livekit/rooms/end', { sessionId: session.id })
            .finally(() => router.back());
          return;
        }
        router.back();
        return;
      }
      Alert.alert(
        'End Live Class?',
        'Choose whether to leave temporarily or mark this live session as ended.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Just Leave', onPress: () => router.back() },
          {
            text: 'End Session',
            style: 'destructive',
            onPress: async () => {
              await api.post('/api/livekit/rooms/end', {
                sessionId: session.id,
              });
              router.back();
            },
          },
        ],
      );
      return;
    }
    router.back();
  };

  return (
    <ScreenSafeArea className="flex-1 bg-slate-950" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="flex-row items-center justify-between border-b border-slate-800 bg-slate-950 px-3 py-2.5">
        <View className="flex-1 flex-row items-center gap-2.5 pr-2">
          <Pressable
            onPress={handleEndOrLeave}
            className="h-8 w-8 items-center justify-center rounded-xl bg-slate-800"
          >
            <ArrowLeft color="#FFFFFF" size={16} />
          </Pressable>
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className="text-sm font-extrabold text-white"
            >
              {session.title}
            </Text>
            <View className="flex-row items-center gap-1.5">
              <Radio color="#EF4444" size={11} />
              <Text className="text-[10px] font-extrabold uppercase text-red-400">
                LIVE CLASSROOM
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={handleEndOrLeave}
          className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-1.5"
        >
          <PhoneOff color="#FFFFFF" size={13} />
          <Text className="text-[11px] font-extrabold text-white">
            {isTeacher ? 'End' : 'Leave'}
          </Text>
        </Pressable>
      </View>

      {/* Masked Stealth YouTube Live Player */}
      <StealthYouTubePlayer
        videoId={youtubeVideoId}
        watermarkLabel={watermarkLabel}
        isLive={true}
        height={225}
      />

      {/* Native Interactive Bottom Panel: Live Chat + Live Polls */}
      <KeyboardAvoidingView
        className="flex-1 bg-brand-paper"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View className="flex-row border-b border-brand-border bg-white px-3 pt-2">
          <Pressable
            onPress={() => setBottomTab('chat')}
            className={`flex-1 flex-row items-center justify-center gap-1.5 border-b-2 pb-2.5 ${
              bottomTab === 'chat'
                ? 'border-brand-crimson'
                : 'border-transparent'
            }`}
          >
            <MessageSquare
              color={bottomTab === 'chat' ? '#D9232D' : '#64748B'}
              size={15}
            />
            <Text
              className={`text-xs font-extrabold ${
                bottomTab === 'chat'
                  ? 'text-brand-crimson'
                  : 'text-brand-muted'
              }`}
            >
              Live Chat ({messages.length})
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setBottomTab('polls')}
            className={`flex-1 flex-row items-center justify-center gap-1.5 border-b-2 pb-2.5 ${
              bottomTab === 'polls'
                ? 'border-brand-crimson'
                : 'border-transparent'
            }`}
          >
            <BarChart2
              color={bottomTab === 'polls' ? '#D9232D' : '#64748B'}
              size={15}
            />
            <Text
              className={`text-xs font-extrabold ${
                bottomTab === 'polls'
                  ? 'text-brand-crimson'
                  : 'text-brand-muted'
              }`}
            >
              Live Polls
            </Text>
          </Pressable>
        </View>

        {bottomTab === 'chat' ? (
          <View className="flex-1">
            <FlatList
              data={messages}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 12, flexGrow: 1 }}
              ListEmptyComponent={
                <View className="flex-1 items-center justify-center py-8">
                  <MessageSquare color="#94A3B8" size={26} />
                  <Text className="mt-2 text-xs font-bold text-brand-muted">
                    Ask doubts or interact with your live class!
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <View className="mb-2 rounded-2xl border border-brand-border bg-white px-3.5 py-2.5">
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {item.senderName}
                    </Text>
                    {item.senderRole === 'teacher' ? (
                      <View className="rounded bg-brand-crimson px-1.5 py-0.5">
                        <Text className="text-[9px] font-extrabold text-white">
                          TEACHER
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="mt-1 text-xs leading-4 text-slate-700">
                    {item.text}
                  </Text>
                </View>
              )}
            />

            <View className="flex-row items-center gap-2 border-t border-brand-border bg-white px-3 py-2.5">
              <TextInput
                className="flex-1 rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                placeholder="Type your doubt or message..."
                placeholderTextColor="#94A3B8"
                value={chatInput}
                onChangeText={setChatInput}
                onSubmitEditing={handleSendChat}
                returnKeyType="send"
              />
              <Pressable
                onPress={handleSendChat}
                className="h-10 w-10 items-center justify-center rounded-2xl bg-brand-crimson"
              >
                <Send color="#FFFFFF" size={16} />
              </Pressable>
            </View>
          </View>
        ) : (
          <LivePollCard
            sessionId={session.id}
            userId={userId}
            isTeacher={isTeacher}
          />
        )}
      </KeyboardAvoidingView>
    </ScreenSafeArea>
  );
};

// ============================================================================
// LIVEKIT TWO-WAY STAGE + AUDIENCE CLASSROOM
// ============================================================================

interface ClassroomRoomContentProps {
  session: LiveSession;
  initialRole: StageRole;
  userId: string;
  userName: string;
  watermarkLabel: string;
}

const getParticipantStageRole = (participant: Participant): StageRole => {
  try {
    if (participant.metadata) {
      const parsed = JSON.parse(participant.metadata) as { role?: StageRole };
      if (
        parsed.role === 'teacher' ||
        parsed.role === 'speaker' ||
        parsed.role === 'viewer'
      ) {
        return parsed.role;
      }
    }
  } catch {
    // ignore invalid metadata
  }
  return participant.permissions?.canPublish ? 'speaker' : 'viewer';
};

const ClassroomRoomContent: React.FC<ClassroomRoomContentProps> = ({
  session,
  initialRole,
  userId,
  userName,
  watermarkLabel,
}) => {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;

  const connectionState = useConnectionState();
  const participants = useParticipants();
  const permissions = useLocalParticipantPermissions();
  const {
    localParticipant,
    isMicrophoneEnabled,
    isCameraEnabled,
  } = useLocalParticipant();

  const isTeacher = initialRole === 'teacher';
  const canPublish = Boolean(permissions?.canPublish);
  const prevCanPublishRef = useRef<boolean>(canPublish);

  const [bottomTab, setBottomTab] = useState<BottomTab>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [raisedHands, setRaisedHands] = useState<RaisedHandStudent[]>([]);
  const [showHandsSheet, setShowHandsSheet] = useState(false);
  const [busyIdentity, setBusyIdentity] = useState<string | null>(null);
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const [isRecordingStage, setIsRecordingStage] = useState(false);
  const [endingAndUploading, setEndingAndUploading] = useState(false);
  const stageRecorderRef = useRef<WebStageRecorder | null>(null);

  useEffect(() => {
    if (!isTeacher) return;
    if (connectionState !== ConnectionState.Connected) return;

    if (!stageRecorderRef.current) {
      stageRecorderRef.current = new WebStageRecorder();
    }
    const recorder = stageRecorderRef.current;
    if (!recorder.isSupported() || recorder.isRecording()) return;

    const timer = setTimeout(() => {
      if (recorder.startFromParticipant(localParticipant)) {
        setIsRecordingStage(true);
      }
    }, 1800);

    return () => clearTimeout(timer);
  }, [
    connectionState,
    isCameraEnabled,
    isMicrophoneEnabled,
    isTeacher,
    localParticipant,
  ]);

  useEffect(() => {
    if (isTeacher) return;

    const prev = prevCanPublishRef.current;
    if (!prev && canPublish) {
      setHandRaised(false);
      setStageNotice('Teacher brought you ON STAGE! Tap Mic or Camera to speak.');
      requestMediaPermissionsAndroid()
        .then(() => localParticipant.setMicrophoneEnabled(true))
        .catch(() => undefined);
    } else if (prev && !canPublish) {
      setStageNotice('You were moved back to Audience mode.');
      localParticipant.setCameraEnabled(false).catch(() => undefined);
      localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
    }
    prevCanPublishRef.current = canPublish;
  }, [canPublish, isTeacher, localParticipant]);

  const { send: sendChatData } = useDataChannel('classroom-chat', (msg) => {
    try {
      const parsed = JSON.parse(decodeUtf8(msg.payload)) as ChatMessage;
      setMessages((prev) => [...prev.slice(-150), parsed]);
    } catch {
      // ignore malformed chat packet
    }
  });

  const { send: sendHandData } = useDataChannel('raise-hand', (msg) => {
    try {
      const packet = JSON.parse(decodeUtf8(msg.payload)) as RaiseHandPacket;
      if (packet.type !== 'raise_hand') return;

      setRaisedHands((prev) => {
        if (packet.action === 'lower') {
          return prev.filter((item) => item.identity !== packet.identity);
        }
        if (prev.some((item) => item.identity === packet.identity)) {
          return prev;
        }
        return [
          ...prev,
          {
            identity: packet.identity,
            name: packet.name,
            raisedAt: packet.raisedAt,
          },
        ];
      });
    } catch {
      // ignore malformed packet
    }
  });

  const activeSpeakers = useMemo<StageSpeakerItem[]>(() => {
    return participants
      .filter((p) => {
        const pRole = getParticipantStageRole(p);
        return (
          pRole === 'speaker' ||
          (pRole !== 'teacher' && p.permissions?.canPublish)
        );
      })
      .map((p) => ({
        identity: p.identity,
        name: p.name || p.identity,
      }));
  }, [participants]);

  // Keep teacher's raised-hand queue synced with active room participants (drop departed/promoted users)
  useEffect(() => {
    const presentIds = new Set(participants.map((p) => p.identity));
    const speakerIds = new Set(activeSpeakers.map((s) => s.identity));
    setRaisedHands((prev) =>
      prev.filter((item) => presentIds.has(item.identity) && !speakerIds.has(item.identity)),
    );
  }, [activeSpeakers, participants]);

  // Re-broadcast raised hand state periodically while raised so late-joining teachers still see it
  useEffect(() => {
    if (isTeacher || !handRaised || canPublish) return;
    const interval = setInterval(() => {
      const packet: RaiseHandPacket = {
        type: 'raise_hand',
        action: 'raise',
        identity: userId,
        name: userName,
        raisedAt: Date.now(),
      };
      void sendHandData(encodeUtf8(JSON.stringify(packet)), { reliable: true });
    }, 5000);
    return () => clearInterval(interval);
  }, [canPublish, handRaised, isTeacher, sendHandData, userId, userName]);

  const handleToggleMic = async () => {
    if (!canPublish && !isTeacher) return;
    await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
  };

  const handleToggleCamera = async () => {
    if (!canPublish && !isTeacher) return;
    await localParticipant.setCameraEnabled(!isCameraEnabled);
  };

  const handleToggleRaiseHand = async () => {
    const nextRaised = !handRaised;
    const packet: RaiseHandPacket = {
      type: 'raise_hand',
      action: nextRaised ? 'raise' : 'lower',
      identity: userId,
      name: userName,
      raisedAt: Date.now(),
    };
    await sendHandData(encodeUtf8(JSON.stringify(packet)), { reliable: true });
    setHandRaised(nextRaised);
  };

  const handlePromoteStudent = async (student: RaisedHandStudent) => {
    setBusyIdentity(student.identity);
    try {
      await api.post('/api/livekit/stage-role', {
        sessionId: session.id,
        participantIdentity: student.identity,
        role: 'speaker',
      });
      setRaisedHands((prev) =>
        prev.filter((item) => item.identity !== student.identity),
      );
    } catch (err) {
      Alert.alert(
        'Promotion Failed',
        err instanceof Error ? err.message : 'Unable to promote student.',
      );
    } finally {
      setBusyIdentity(null);
    }
  };

  const handleDemoteSpeaker = async (identity: string, name: string) => {
    setBusyIdentity(identity);
    try {
      await api.post('/api/livekit/stage-role', {
        sessionId: session.id,
        participantIdentity: identity,
        role: 'viewer',
      });
      setStageNotice(`Removed ${name} from stage.`);
    } catch (err) {
      Alert.alert(
        'Action Failed',
        err instanceof Error ? err.message : 'Unable to demote speaker.',
      );
    } finally {
      setBusyIdentity(null);
    }
  };

  const handleSendChat = async () => {
    const trimmed = chatInput.trim();
    if (!trimmed) return;

    const msgObj: ChatMessage = {
      id: `${userId}-${Date.now()}`,
      senderIdentity: userId,
      senderName: userName,
      senderRole: isTeacher ? 'teacher' : canPublish ? 'speaker' : 'viewer',
      text: trimmed,
      sentAt: Date.now(),
    };

    setChatInput('');
    setMessages((prev) => [...prev.slice(-150), msgObj]);
    await sendChatData(encodeUtf8(JSON.stringify(msgObj)), { reliable: true });
  };

  const finalizeTeacherSessionEnd = async () => {
    setEndingAndUploading(true);
    try {
      let recordingPath: string | undefined;
      let durationSeconds: number | undefined;

      const captured = await stageRecorderRef.current?.stop();
      setIsRecordingStage(false);
      let savedLocally = false;

      if (captured) {
        const safeSlug = (session.title || 'class')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .slice(0, 40);
        const fileName = `techstood_${safeSlug}_${session.id.slice(0, 8)}.webm`;

        // 1. Always save a local copy to the teacher's device FIRST
        savedLocally = downloadRecordedBlobLocally(captured.blob, fileName);

        // 2. Upload straight into Supabase Storage so students can watch under the subject
        try {
          const uploadMeta = await api.post<{
            storagePath: string;
            signedUrl: string;
          }>('/api/videos/upload-url', {
            courseId: session.course_id,
            fileName,
          });

          const putRes = await fetch(uploadMeta.signedUrl, {
            method: 'PUT',
            headers: { 'Content-Type': captured.mimeType || 'video/webm' },
            body: captured.blob,
          });

          if (putRes.ok) {
            recordingPath = uploadMeta.storagePath;
            durationSeconds = captured.durationSeconds;
          } else if (savedLocally) {
            Alert.alert(
              'Saved Locally on Device',
              `Upload returned HTTP ${putRes.status}. A copy (${fileName}) was saved to your device so you can upload it anytime in Faculty Studio -> Recorded Classes.`,
            );
          }
        } catch {
          if (savedLocally) {
            Alert.alert(
              'Saved Locally on Device',
              `Network interrupted during upload. Your recording (${fileName}) is saved on this device — upload it anytime in Faculty Studio -> Recorded Classes.`,
            );
          }
        }
      }

      await api.post('/api/livekit/rooms/end', {
        sessionId: session.id,
        ...(recordingPath ? { recordingPath } : {}),
        ...(durationSeconds ? { durationSeconds } : {}),
        ...(session.subject_name ? { subjectName: session.subject_name } : {}),
        publishToRecorded: true,
      });
    } finally {
      setEndingAndUploading(false);
    }
  };

  const handleEndOrLeave = async () => {
    if (endingAndUploading) return;
    if (isTeacher) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const endNow = window.confirm(
          isRecordingStage
            ? 'End this Live Class and publish its recording so students can watch it immediately?\n\nClick OK to END & Save Replay, or Cancel to stay.'
            : 'End this Live Class for all students?\n\nClick OK to END the live room now, or Cancel to leave without ending.',
        );
        if (endNow) {
          await finalizeTeacherSessionEnd();
          router.back();
        }
        return;
      }
      Alert.alert(
        'End Live Class?',
        'Choose whether to leave temporarily or mark this live session as ended.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Just Leave',
            onPress: () => router.back(),
          },
          {
            text: 'End Session',
            style: 'destructive',
            onPress: async () => {
              await finalizeTeacherSessionEnd();
              router.back();
            },
          },
        ],
      );
      return;
    }
    router.back();
  };

  const isConnected = connectionState === ConnectionState.Connected;

  return (
    <ScreenSafeArea className="flex-1 bg-slate-950" edges={['top', 'bottom']}>
      {/* Top Header Strip */}
      <View className="flex-row items-center justify-between border-b border-slate-800 bg-slate-950 px-3 py-2.5">
        <View className="flex-1 flex-row items-center gap-2.5 pr-2">
          <Pressable
            onPress={handleEndOrLeave}
            className="h-8 w-8 items-center justify-center rounded-xl bg-slate-800"
          >
            <ArrowLeft color="#FFFFFF" size={16} />
          </Pressable>
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className="text-sm font-extrabold text-white"
            >
              {session.title}
            </Text>
            <View className="flex-row items-center gap-2">
              <View className="flex-row items-center gap-1">
                <Radio
                  color={isConnected ? '#EF4444' : '#F59E0B'}
                  size={11}
                />
                <Text className="text-[10px] font-extrabold uppercase text-slate-300">
                  {isConnected ? 'LIVE' : connectionState}
                </Text>
              </View>
              <View className="flex-row items-center gap-1">
                <Users color="#94A3B8" size={11} />
                <Text className="text-[10px] font-bold text-slate-400">
                  {participants.length} watching
                </Text>
              </View>
              {isRecordingStage ? (
                <View className="flex-row items-center gap-1 rounded-full bg-red-950 px-2 py-0.5">
                  <View className="h-1.5 w-1.5 rounded-full bg-red-400" />
                  <Text className="text-[9px] font-extrabold uppercase text-red-300">
                    REC
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <Pressable
          disabled={endingAndUploading}
          onPress={handleEndOrLeave}
          className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-1.5"
        >
          {endingAndUploading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <PhoneOff color="#FFFFFF" size={13} />
          )}
          <Text className="text-[11px] font-extrabold text-white">
            {endingAndUploading ? 'Saving...' : isTeacher ? 'End' : 'Leave'}
          </Text>
        </Pressable>
      </View>

      {/* Main Split Body */}
      <View className={`flex-1 ${isLandscape ? 'flex-row' : 'flex-col'}`}>
        <View
          className={
            isLandscape ? 'w-[58%] border-r border-slate-800' : 'w-full'
          }
        >
          <View
            className={`relative w-full bg-slate-950 ${
              isLandscape ? 'flex-1' : 'h-64'
            }`}
          >
            <StageGrid
              isTeacherView={isTeacher}
              onDemoteSpeaker={handleDemoteSpeaker}
            />
            <WatermarkOverlay label={watermarkLabel} />
          </View>

          {stageNotice ? (
            <Pressable
              onPress={() => setStageNotice(null)}
              className="flex-row items-center justify-between bg-brand-saffron px-3 py-1.5"
            >
              <Text className="flex-1 text-xs font-extrabold text-brand-ink">
                {stageNotice}
              </Text>
              <Text className="text-[10px] font-bold text-brand-ink">
                Dismiss
              </Text>
            </Pressable>
          ) : null}

          <View className="flex-row items-center justify-between border-y border-slate-800 bg-slate-900 px-3 py-2.5">
            {isTeacher || canPublish ? (
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={handleToggleMic}
                  className={`flex-row items-center gap-1.5 rounded-xl px-3.5 py-2 ${
                    isMicrophoneEnabled ? 'bg-slate-700' : 'bg-brand-crimson'
                  }`}
                >
                  {isMicrophoneEnabled ? (
                    <Mic color="#FFFFFF" size={15} />
                  ) : (
                    <MicOff color="#FFFFFF" size={15} />
                  )}
                  <Text className="text-xs font-bold text-white">
                    {isMicrophoneEnabled ? 'Mic On' : 'Muted'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleToggleCamera}
                  className={`flex-row items-center gap-1.5 rounded-xl px-3.5 py-2 ${
                    isCameraEnabled ? 'bg-slate-700' : 'bg-brand-crimson'
                  }`}
                >
                  {isCameraEnabled ? (
                    <Video color="#FFFFFF" size={15} />
                  ) : (
                    <VideoOff color="#FFFFFF" size={15} />
                  )}
                  <Text className="text-xs font-bold text-white">
                    {isCameraEnabled ? 'Cam On' : 'Cam Off'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View className="rounded-xl bg-slate-800 px-3 py-2">
                <Text className="text-[11px] font-bold text-slate-300">
                  Audience Mode • Low Latency
                </Text>
              </View>
            )}

            {isTeacher ? (
              <Pressable
                onPress={() => setShowHandsSheet(true)}
                className="flex-row items-center gap-1.5 rounded-xl bg-brand-saffron px-3.5 py-2"
              >
                <Hand color="#0F172A" size={15} />
                <Text className="text-xs font-extrabold text-brand-ink">
                  Hands ({raisedHands.length})
                </Text>
              </Pressable>
            ) : !canPublish ? (
              <Pressable
                onPress={handleToggleRaiseHand}
                className={`flex-row items-center gap-1.5 rounded-xl px-4 py-2 ${
                  handRaised ? 'bg-brand-saffron' : 'bg-slate-700'
                }`}
              >
                <Hand
                  color={handRaised ? '#0F172A' : '#FFFFFF'}
                  size={15}
                />
                <Text
                  className={`text-xs font-extrabold ${
                    handRaised ? 'text-brand-ink' : 'text-white'
                  }`}
                >
                  {handRaised ? 'Hand Raised ✓' : 'Raise Hand'}
                </Text>
              </Pressable>
            ) : (
              <View className="rounded-xl bg-emerald-600/90 px-3 py-2">
                <Text className="text-[11px] font-extrabold text-white">
                  ON STAGE
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Bottom / Side Tabbed Panel: Live Chat + Live Polls */}
        <KeyboardAvoidingView
          className="flex-1 bg-brand-paper"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View className="flex-row border-b border-brand-border bg-white px-3 pt-2">
            <Pressable
              onPress={() => setBottomTab('chat')}
              className={`flex-1 flex-row items-center justify-center gap-1.5 border-b-2 pb-2.5 ${
                bottomTab === 'chat'
                  ? 'border-brand-crimson'
                  : 'border-transparent'
              }`}
            >
              <MessageSquare
                color={bottomTab === 'chat' ? '#D9232D' : '#64748B'}
                size={15}
              />
              <Text
                className={`text-xs font-extrabold ${
                  bottomTab === 'chat'
                    ? 'text-brand-crimson'
                    : 'text-brand-muted'
                }`}
              >
                Live Chat ({messages.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setBottomTab('polls')}
              className={`flex-1 flex-row items-center justify-center gap-1.5 border-b-2 pb-2.5 ${
                bottomTab === 'polls'
                  ? 'border-brand-crimson'
                  : 'border-transparent'
              }`}
            >
              <BarChart2
                color={bottomTab === 'polls' ? '#D9232D' : '#64748B'}
                size={15}
              />
              <Text
                className={`text-xs font-extrabold ${
                  bottomTab === 'polls'
                    ? 'text-brand-crimson'
                    : 'text-brand-muted'
                }`}
              >
                Live Polls
              </Text>
            </Pressable>
          </View>

          {bottomTab === 'chat' ? (
            <View className="flex-1">
              <FlatList
                data={messages}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{ padding: 12, flexGrow: 1 }}
                ListEmptyComponent={
                  <View className="flex-1 items-center justify-center py-8">
                    <MessageSquare color="#94A3B8" size={26} />
                    <Text className="mt-2 text-xs font-bold text-brand-muted">
                      Ask doubts or say hello to your class!
                    </Text>
                  </View>
                }
                renderItem={({ item }) => {
                  const isTeacherMsg = item.senderRole === 'teacher';
                  return (
                    <View className="mb-2 rounded-2xl border border-brand-border bg-white px-3.5 py-2.5">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-xs font-extrabold text-brand-ink">
                          {item.senderName}
                        </Text>
                        {isTeacherMsg ? (
                          <View className="rounded bg-brand-crimson px-1.5 py-0.5">
                            <Text className="text-[9px] font-extrabold text-white">
                              TEACHER
                            </Text>
                          </View>
                        ) : item.senderRole === 'speaker' ? (
                          <View className="rounded bg-brand-saffronSoft px-1.5 py-0.5">
                            <Text className="text-[9px] font-extrabold text-amber-800">
                              SPEAKER
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="mt-1 text-xs leading-4 text-slate-700">
                        {item.text}
                      </Text>
                    </View>
                  );
                }}
              />

              <View className="flex-row items-center gap-2 border-t border-brand-border bg-white px-3 py-2.5">
                <TextInput
                  className="flex-1 rounded-2xl border border-brand-border bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-brand-ink"
                  placeholder="Type your doubt or message..."
                  placeholderTextColor="#94A3B8"
                  value={chatInput}
                  onChangeText={setChatInput}
                  onSubmitEditing={handleSendChat}
                  returnKeyType="send"
                />
                <Pressable
                  onPress={handleSendChat}
                  className="h-10 w-10 items-center justify-center rounded-2xl bg-brand-crimson"
                >
                  <Send color="#FFFFFF" size={16} />
                </Pressable>
              </View>
            </View>
          ) : (
            <LivePollCard
              sessionId={session.id}
              userId={userId}
              isTeacher={isTeacher}
            />
          )}
        </KeyboardAvoidingView>
      </View>

      {isTeacher ? (
        <RaiseHandSheet
          visible={showHandsSheet}
          onClose={() => setShowHandsSheet(false)}
          raisedHands={raisedHands}
          activeSpeakers={activeSpeakers}
          busyIdentity={busyIdentity}
          onPromote={handlePromoteStudent}
          onDemote={handleDemoteSpeaker}
          onDismiss={(identity) =>
            setRaisedHands((prev) =>
              prev.filter((item) => item.identity !== identity),
            )
          }
        />
      ) : null}
    </ScreenSafeArea>
  );
};
