import React from 'react';
import { Text, View, type ViewStyle } from 'react-native';

export enum ConnectionState {
  Disconnected = 'disconnected',
  Connecting = 'connecting',
  Connected = 'connected',
  Reconnecting = 'reconnecting',
}

export namespace Track {
  export enum Source {
    Unknown = 'unknown',
    Camera = 'camera',
    Microphone = 'microphone',
    ScreenShare = 'screen_share',
    ScreenShareAudio = 'screen_share_audio',
  }
}

export interface ParticipantPermission {
  canPublish: boolean;
  canSubscribe: boolean;
  canPublishData: boolean;
}

export interface Participant {
  identity: string;
  name?: string;
  metadata?: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMicrophoneEnabled: boolean;
  isCameraEnabled: boolean;
  permissions?: ParticipantPermission;
}

export interface TrackReference {
  participant: Participant;
  source: Track.Source;
  publication: {
    isMuted: boolean;
    track?: unknown;
  };
}

export const registerGlobals = (): void => {
  // No-op mock for Hermes / Expo testing without native WebRTC bundle
};

export const AudioSession = {
  startAudioSession: async (): Promise<void> => undefined,
  stopAudioSession: async (): Promise<void> => undefined,
};

export interface LiveKitRoomProps {
  serverUrl?: string;
  token?: string;
  connect?: boolean;
  audio?: unknown;
  video?: unknown;
  options?: unknown;
  onConnected?: () => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  children?: React.ReactNode;
}

export const LiveKitRoom: React.FC<LiveKitRoomProps> = ({ children }) => {
  return React.createElement(View, { style: { flex: 1 } }, children);
};

export interface VideoTrackProps {
  trackRef: TrackReference | undefined;
  style?: ViewStyle;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
}

export const VideoTrack: React.FC<VideoTrackProps> = ({ style }) => {
  return React.createElement(
    View,
    {
      style: [
        {
          backgroundColor: '#0F172A',
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ],
    },
    React.createElement(
      Text,
      { style: { color: '#94A3B8', fontSize: 12, fontWeight: '700' } },
      'LiveKit Stage Preview (Mock)',
    ),
  );
};

export const useConnectionState = (): ConnectionState =>
  ConnectionState.Connected;

export const useParticipants = (): Participant[] => [];

export const useTracks = (): TrackReference[] => [];

export const isTrackReference = (ref: unknown): ref is TrackReference =>
  Boolean(ref && typeof ref === 'object' && 'publication' in ref);

export const useLocalParticipantPermissions = (): ParticipantPermission => ({
  canPublish: false,
  canSubscribe: true,
  canPublishData: true,
});

export const useLocalParticipant = () => ({
  localParticipant: {
    identity: 'local-mock',
    name: 'Local User',
    isLocal: true,
    isSpeaking: false,
    isMicrophoneEnabled: false,
    isCameraEnabled: false,
    setMicrophoneEnabled: async (_enabled: boolean): Promise<void> => undefined,
    setCameraEnabled: async (_enabled: boolean): Promise<void> => undefined,
  },
  isMicrophoneEnabled: false,
  isCameraEnabled: false,
});

export const useDataChannel = <T extends string>(
  _topic?: T | ((msg: { payload: Uint8Array; topic?: T }) => void),
  _onMessage?: (msg: { payload: Uint8Array; topic?: T }) => void,
) => ({
  isSending: false,
  message: undefined,
  send: async (_payload: Uint8Array, _options?: unknown): Promise<void> =>
    undefined,
});
