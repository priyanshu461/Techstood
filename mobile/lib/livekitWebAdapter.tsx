import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type DataPublishOptions,
  type LocalParticipant,
  type Participant,
  type RemoteTrack,
  type RoomOptions,
  type TrackPublication,
} from 'livekit-client';

export interface TrackReference {
  participant: Participant;
  source: Track.Source;
  publication: TrackPublication;
}

interface RoomContextValue {
  room: Room | null;
  connectionState: ConnectionState;
  version: number;
}

const LiveKitWebContext = createContext<RoomContextValue>({
  room: null,
  connectionState: ConnectionState.Disconnected,
  version: 0,
});

export const registerGlobals = (): void => {
  // Chromium / Electron natively exposes WebRTC globals
};

export const AudioSession = {
  startAudioSession: async (): Promise<void> => undefined,
  stopAudioSession: async (): Promise<void> => undefined,
};

export interface LiveKitRoomProps {
  serverUrl?: string;
  token?: string;
  connect?: boolean;
  audio?: boolean;
  video?: boolean;
  options?: RoomOptions;
  onConnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  children?: React.ReactNode;
}

export const LiveKitRoom: React.FC<LiveKitRoomProps> = ({
  serverUrl,
  token,
  connect = true,
  audio = false,
  video = false,
  options,
  onConnected,
  onDisconnected,
  onError,
  children,
}) => {
  const [room, setRoom] = useState<Room | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected,
  );
  const [version, setVersion] = useState(0);
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const attachedAudioRef = useRef<Map<string, HTMLMediaElement>>(new Map());

  const callbacksRef = useRef({ onConnected, onDisconnected, onError });
  callbacksRef.current = { onConnected, onDisconnected, onError };

  const bump = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!connect || !serverUrl || !token) {
      return;
    }

    let cancelled = false;
    const roomInstance = new Room({
      adaptiveStream: true,
      dynacast: true,
      ...options,
    });
    setRoom(roomInstance);

    const attachAudioTrack = (track: RemoteTrack, pubSid: string) => {
      if (track.kind !== Track.Kind.Audio || typeof document === 'undefined') {
        return;
      }
      if (attachedAudioRef.current.has(pubSid)) return;
      const el = track.attach();
      el.autoplay = true;
      el.style.display = 'none';
      audioContainerRef.current?.appendChild(el);
      attachedAudioRef.current.set(pubSid, el);
      void el.play().catch(() => undefined);
    };

    const detachAudioTrack = (track: RemoteTrack, pubSid: string) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = attachedAudioRef.current.get(pubSid);
      if (el) {
        track.detach(el);
        el.remove();
        attachedAudioRef.current.delete(pubSid);
      }
    };

    const handleConnectionStateChanged = (state: ConnectionState) => {
      if (cancelled) return;
      setConnectionState(state);
      bump();
    };

    const handleConnected = async () => {
      if (cancelled) return;
      setConnectionState(ConnectionState.Connected);
      bump();
      callbacksRef.current.onConnected?.();

      if (audio) {
        try {
          await roomInstance.localParticipant.setMicrophoneEnabled(true);
        } catch {
          // Graceful fallback if mic permission/hardware is unavailable on PC
        }
      }
      if (video) {
        try {
          await roomInstance.localParticipant.setCameraEnabled(true);
        } catch {
          // Graceful fallback if webcam permission/hardware is unavailable on PC
        }
      }
      bump();
    };

    const handleDisconnected = () => {
      if (cancelled) return;
      setConnectionState(ConnectionState.Disconnected);
      bump();
      callbacksRef.current.onDisconnected?.();
    };

    roomInstance
      .on(RoomEvent.ConnectionStateChanged, handleConnectionStateChanged)
      .on(RoomEvent.Connected, () => {
        void handleConnected();
      })
      .on(RoomEvent.Disconnected, handleDisconnected)
      .on(RoomEvent.ParticipantConnected, bump)
      .on(RoomEvent.ParticipantDisconnected, bump)
      .on(RoomEvent.TrackPublished, bump)
      .on(RoomEvent.TrackUnpublished, bump)
      .on(RoomEvent.TrackSubscribed, (track, pub) => {
        attachAudioTrack(track, pub.trackSid);
        bump();
      })
      .on(RoomEvent.TrackUnsubscribed, (track, pub) => {
        detachAudioTrack(track, pub.trackSid);
        bump();
      })
      .on(RoomEvent.TrackMuted, bump)
      .on(RoomEvent.TrackUnmuted, bump)
      .on(RoomEvent.LocalTrackPublished, bump)
      .on(RoomEvent.LocalTrackUnpublished, bump)
      .on(RoomEvent.ParticipantPermissionsChanged, bump)
      .on(RoomEvent.ParticipantMetadataChanged, bump)
      .on(RoomEvent.ActiveSpeakersChanged, bump);

    setConnectionState(ConnectionState.Connecting);
    roomInstance.connect(serverUrl, token).catch((err: unknown) => {
      if (cancelled) return;
      const normalized =
        err instanceof Error ? err : new Error('LiveKit connection failed');
      setConnectionState(ConnectionState.Disconnected);
      callbacksRef.current.onError?.(normalized);
    });

    const attachedAudioMap = attachedAudioRef.current;
    return () => {
      cancelled = true;
      for (const el of attachedAudioMap.values()) {
        el.remove();
      }
      attachedAudioMap.clear();
      void roomInstance.disconnect();
      setRoom(null);
      setConnectionState(ConnectionState.Disconnected);
    };
  }, [audio, bump, connect, options, serverUrl, token, video]);

  const ctxValue = useMemo(
    () => ({ room, connectionState, version }),
    [connectionState, room, version],
  );

  return (
    <LiveKitWebContext.Provider value={ctxValue}>
      <View style={{ flex: 1 }}>
        {Platform.OS === 'web' ? (
          <div ref={audioContainerRef} style={{ display: 'none' }} />
        ) : null}
        {children}
      </View>
    </LiveKitWebContext.Provider>
  );
};

export interface VideoTrackProps {
  trackRef: TrackReference | undefined;
  style?: ViewStyle;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
}

export const VideoTrack: React.FC<VideoTrackProps> = ({
  trackRef,
  style,
  objectFit = 'cover',
  mirror = false,
}) => {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const track = trackRef?.publication?.track;
  const isMuted = trackRef?.publication?.isMuted;
  const isLocal = Boolean(trackRef?.participant?.isLocal);

  useEffect(() => {
    const el = videoElRef.current;
    if (!el || !track || isMuted) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [isMuted, track]);

  return (
    <View
      style={[
        {
          overflow: 'hidden',
          backgroundColor: '#0F172A',
          width: '100%',
          height: '100%',
        },
        style,
      ]}
    >
      <video
        ref={videoElRef}
        autoPlay
        playsInline
        muted={isLocal}
        style={{
          width: '100%',
          height: '100%',
          objectFit,
          transform: mirror ? 'scaleX(-1)' : undefined,
          display: 'block',
        }}
      />
    </View>
  );
};

export const useConnectionState = (): ConnectionState => {
  const { connectionState } = useContext(LiveKitWebContext);
  return connectionState;
};

export const useParticipants = (): Participant[] => {
  const { room, version } = useContext(LiveKitWebContext);
  return useMemo(() => {
    void version;
    if (!room) return [];
    return [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
  }, [room, version]);
};

export const useTracks = (
  sources: Track.Source[] = [Track.Source.Camera, Track.Source.ScreenShare],
  options?: { onlySubscribed?: boolean },
): TrackReference[] => {
  const { room, version } = useContext(LiveKitWebContext);
  const onlySubscribed = Boolean(options?.onlySubscribed);

  return useMemo(() => {
    void version;
    if (!room) return [];
    const participants: Participant[] = [
      room.localParticipant,
      ...Array.from(room.remoteParticipants.values()),
    ];
    const refs: TrackReference[] = [];
    for (const participant of participants) {
      for (const pub of participant.trackPublications.values()) {
        if (!sources.includes(pub.source)) continue;
        if (onlySubscribed && !participant.isLocal && !pub.isSubscribed) {
          continue;
        }
        refs.push({
          participant,
          source: pub.source,
          publication: pub,
        });
      }
    }
    return refs;
  }, [onlySubscribed, room, sources, version]);
};

export const isTrackReference = (ref: unknown): ref is TrackReference =>
  Boolean(ref && typeof ref === 'object' && 'publication' in ref);

export const useLocalParticipantPermissions = (): Participant['permissions'] => {
  const { room, version } = useContext(LiveKitWebContext);
  void version;
  return room?.localParticipant?.permissions;
};

export const useLocalParticipant = () => {
  const { room, version } = useContext(LiveKitWebContext);
  void version;
  const fallbackLocalParticipant = useMemo(
    () =>
      ({
        identity: '',
        name: '',
        isLocal: true,
        isSpeaking: false,
        isMicrophoneEnabled: false,
        isCameraEnabled: false,
        setMicrophoneEnabled: async () => undefined,
        setCameraEnabled: async () => undefined,
        publishData: async () => undefined,
      }) as unknown as LocalParticipant,
    [],
  );

  const localParticipant = room?.localParticipant ?? fallbackLocalParticipant;
  return {
    localParticipant,
    isMicrophoneEnabled: Boolean(localParticipant.isMicrophoneEnabled),
    isCameraEnabled: Boolean(localParticipant.isCameraEnabled),
  };
};

export const useDataChannel = <T extends string>(
  topic?: T | ((msg: { payload: Uint8Array; topic?: T }) => void),
  onMessage?: (msg: { payload: Uint8Array; topic?: T }) => void,
) => {
  const { room } = useContext(LiveKitWebContext);
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState<
    { payload: Uint8Array; topic?: T } | undefined
  >(undefined);

  const resolvedTopic = typeof topic === 'string' ? topic : undefined;
  const callbackRef = useRef(
    typeof topic === 'function' ? topic : onMessage,
  );
  callbackRef.current = typeof topic === 'function' ? topic : onMessage;

  useEffect(() => {
    if (!room) return;
    const handler = (
      payload: Uint8Array,
      _participant: unknown,
      _kind: unknown,
      msgTopic?: string,
    ) => {
      if (resolvedTopic && msgTopic !== resolvedTopic) return;
      const packet = { payload, topic: msgTopic as T | undefined };
      setMessage(packet);
      callbackRef.current?.(packet);
    };

    room.on(RoomEvent.DataReceived, handler);
    return () => {
      room.off(RoomEvent.DataReceived, handler);
    };
  }, [resolvedTopic, room]);

  const send = useCallback(
    async (payload: Uint8Array, options?: DataPublishOptions) => {
      if (!room) return;
      setIsSending(true);
      try {
        await room.localParticipant.publishData(payload, {
          reliable: options?.reliable ?? true,
          topic: options?.topic ?? resolvedTopic,
        });
      } finally {
        setIsSending(false);
      }
    },
    [resolvedTopic, room],
  );

  return { isSending, message, send };
};
