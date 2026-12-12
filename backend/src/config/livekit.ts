import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { env } from './env.js';
import type { StageRole } from '../types/index.js';

let roomServiceClient: RoomServiceClient | null = null;

const getLiveKitHttpUrl = (): string => {
  if (!env.livekitUrl) {
    throw new Error('LIVEKIT_URL must be configured.');
  }
  return env.livekitUrl
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://');
};

export const getRoomServiceClient = (): RoomServiceClient => {
  if (!env.livekitApiKey || !env.livekitApiSecret) {
    throw new Error('LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured.');
  }
  if (!roomServiceClient) {
    roomServiceClient = new RoomServiceClient(
      getLiveKitHttpUrl(),
      env.livekitApiKey,
      env.livekitApiSecret,
    );
  }
  return roomServiceClient;
};

/**
 * Creates (or ensures) a LiveKit room for a classroom session.
 */
export const createLiveKitRoom = async (roomName: string) => {
  const client = getRoomServiceClient();
  return client.createRoom({
    name: roomName,
    emptyTimeout: 60 * 30,
    maxParticipants: 10000,
  });
};

/**
 * Generates a LiveKit room JWT with role-scoped permissions:
 * - `viewer`: canPublish: false, canSubscribe: true, canPublishData: true (for chat/raise hand)
 * - `speaker`: canPublish: true, canSubscribe: true, canPublishData: true
 * - `teacher`: canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true
 */
export const generateLiveKitToken = async (params: {
  roomName: string;
  identity: string;
  name: string;
  role: StageRole;
}): Promise<string> => {
  if (!env.livekitApiKey || !env.livekitApiSecret) {
    throw new Error('LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured.');
  }

  const token = new AccessToken(env.livekitApiKey, env.livekitApiSecret, {
    identity: params.identity,
    name: params.name,
    ttl: '4h',
    metadata: JSON.stringify({ role: params.role }),
  });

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

