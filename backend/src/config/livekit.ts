import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { env } from './env.js';
import type { StageRole } from '../types/index.js';

let roomServiceClient: RoomServiceClient | null = null;

const getLiveKitHttpUrl = (): string => {
  const raw = env.livekitUrl.trim();
  if (!raw) {
    throw new Error('LIVEKIT_URL must be configured.');
  }
  return raw
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/+$/, '');
};

export const isLiveKitConfigured = (): boolean =>
  Boolean(
    env.livekitUrl.trim() &&
      env.livekitApiKey.trim() &&
      env.livekitApiSecret.trim(),
  );

export const assertValidLiveKitCredentials = (): void => {
  if (!isLiveKitConfigured()) {
    throw new Error(
      'LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET must be configured on the backend.',
    );
  }
  const secret = env.livekitApiSecret.trim();
  if (secret.includes('\u2022') || secret.includes('*') || secret.length < 16) {
    throw new Error(
      'LIVEKIT_API_SECRET appears masked (contains bullet dots/asterisks) or invalid. Click Reveal/Copy in LiveKit Cloud Dashboard -> Settings -> Keys and update LIVEKIT_API_SECRET.',
    );
  }
};

export const getRoomServiceClient = (): RoomServiceClient => {
  assertValidLiveKitCredentials();
  if (!roomServiceClient) {
    roomServiceClient = new RoomServiceClient(
      getLiveKitHttpUrl(),
      env.livekitApiKey.trim(),
      env.livekitApiSecret.trim(),
    );
  }
  return roomServiceClient;
};

/**
 * Creates (or ensures) a LiveKit room for a classroom session.
 * Gracefully succeeds if the room already exists on LiveKit Cloud.
 */
export const createLiveKitRoom = async (roomName: string) => {
  const client = getRoomServiceClient();
  try {
    return await client.createRoom({
      name: roomName,
      emptyTimeout: 60 * 30,
      maxParticipants: 10000,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('already exists') || msg.includes('exists')) {
      return { name: roomName };
    }
    throw err;
  }
};

/**
 * Generates a LiveKit room JWT with role-scoped permissions:
 * - `viewer`: canPublish: false, canSubscribe: true, canPublishData: true
 * - `speaker`: canPublish: true, canSubscribe: true, canPublishData: true
 * - `teacher`: canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true
 */
export const generateLiveKitToken = async (params: {
  roomName: string;
  identity: string;
  name: string;
  role: StageRole;
}): Promise<string> => {
  assertValidLiveKitCredentials();

  const token = new AccessToken(
    env.livekitApiKey.trim(),
    env.livekitApiSecret.trim(),
    {
      identity: params.identity,
      name: params.name,
      ttl: '4h',
      metadata: JSON.stringify({ role: params.role }),
    },
  );

  const canPublish = params.role === 'teacher' || params.role === 'speaker';

  token.addGrant({
    room: params.roomName,
    roomJoin: true,
    roomAdmin: params.role === 'teacher',
    canPublish,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
  });

  return token.toJwt();
};

/**
 * Promotes or demotes a participant on stage using RoomServiceClient.updateParticipant.
 */
export const updateStageParticipantRole = async (params: {
  roomName: string;
  identity: string;
  role: 'viewer' | 'speaker';
}) => {
  const client = getRoomServiceClient();
  const canPublish = params.role === 'speaker';

  return client.updateParticipant(params.roomName, params.identity, {
    metadata: JSON.stringify({ role: params.role }),
    permission: {
      canPublish,
      canSubscribe: true,
      canPublishData: true,
      canUpdateMetadata: true,
    },
  });
};
