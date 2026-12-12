import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  createLiveKitRoom,
  generateLiveKitToken,
  updateStageParticipantRole,
} from '../config/livekit.js';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { LiveSession, StageRole } from '../types/index.js';

export const livekitRouter = Router();

const createRoomSchema = z.object({
  sessionId: z.string().uuid(),
});

const tokenRequestSchema = z.object({
  sessionId: z.string().uuid(),
});

const stageRoleSchema = z.object({
  sessionId: z.string().uuid(),
  participantIdentity: z.string().min(1),
  role: z.enum(['viewer', 'speaker']),
});

/**
 * POST /api/livekit/rooms
 * Creates/activates a LiveKit room for a live session and marks it live (Teacher/Admin).
 */
livekitRouter.post(
  '/rooms',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const { sessionId } = parsed.data;
      const { data: session, error: sessionErr } = await supabaseAdmin
        .from('live_sessions')
        .select('id, course_id, title, livekit_room_name, status')
        .eq('id', sessionId)
        .single<LiveSession>();

      if (sessionErr || !session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      const roomName =
        session.livekit_room_name ?? `session-${session.id}`;

      if (env.livekitUrl && env.livekitApiKey && env.livekitApiSecret) {
        await createLiveKitRoom(roomName);
      }

      const { error: updateErr } = await supabaseAdmin
        .from('live_sessions')
        .update({ livekit_room_name: roomName, status: 'live' })
        .eq('id', session.id);

      if (updateErr) {
        throw updateErr;
      }

      res.json({
        sessionId: session.id,
        roomName,
        url: env.livekitUrl,
        status: 'live',
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/livekit/tokens
 * Generates a LiveKit JWT token:
 * - Students: `canPublish: false` (`viewer`)
 * - Teachers/Admins: `canPublish: true` (`teacher`)
 */
livekitRouter.post(
  '/tokens',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = tokenRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { data: session, error: sessionErr } = await supabaseAdmin
        .from('live_sessions')
        .select('id, course_id, title, livekit_room_name, status')
        .eq('id', parsed.data.sessionId)
        .single<LiveSession>();

      if (sessionErr || !session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      const roomName =
        session.livekit_room_name ?? `session-${session.id}`;

      let stageRole: StageRole = 'viewer';

      if (user.role === 'teacher' || user.role === 'admin') {
        stageRole = 'teacher';
      } else {
        const { data: enrollment } = await supabaseAdmin
          .from('enrollments')
          .select('id')
          .eq('user_id', user.id)
          .eq('course_id', session.course_id)
          .eq('status', 'active')
          .maybeSingle();

        if (!enrollment) {
          res.status(403).json({ error: 'Active batch enrollment required' });
          return;
        }
      }

      const token = await generateLiveKitToken({
        roomName,
        identity: user.id,
        name: user.full_name || user.email,
        role: stageRole,
      });

      res.json({
        token,
        url: env.livekitUrl,
        roomName,
        role: stageRole,
        sessionId: session.id,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/livekit/stage-role
 * Promotes (`speaker`: canPublish=true) or demotes (`viewer`: canPublish=false) a student on stage.
 */
livekitRouter.post(
  '/stage-role',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = stageRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const { sessionId, participantIdentity, role } = parsed.data;
      const { data: session } = await supabaseAdmin
        .from('live_sessions')
        .select('livekit_room_name')
        .eq('id', sessionId)
        .single<{ livekit_room_name: string | null }>();

      const roomName = session?.livekit_room_name ?? `session-${sessionId}`;

      await updateStageParticipantRole({
        roomName,
        identity: participantIdentity,
        role,
      });

      res.json({
        success: true,
        roomName,
        participantIdentity,
        role,
        canPublish: role === 'speaker',
      });
    } catch (err) {
      next(err);
    }
  },
);

