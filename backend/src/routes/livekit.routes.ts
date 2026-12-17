import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  assertValidLiveKitCredentials,
  createLiveKitRoom,
  generateLiveKitToken,
  isLiveKitConfigured,
  updateStageParticipantRole,
} from '../config/livekit.js';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { LiveSession, StageRole } from '../types/index.js';
import { isTeacherAssignedToCourse } from '../utils/courseAccess.js';

export const livekitRouter = Router();

const sessionIdSchema = z.object({
  sessionId: z.string().uuid(),
});

const stageRoleSchema = z.object({
  sessionId: z.string().uuid(),
  participantIdentity: z.string().min(1),
  role: z.enum(['viewer', 'speaker']),
});

const recordAttendanceCheckIn = async (params: {
  sessionId: string;
  courseId: string;
  userId: string;
  role: string;
}) => {
  try {
    await supabaseAdmin.from('session_attendance').upsert(
      {
        session_id: params.sessionId,
        course_id: params.courseId,
        user_id: params.userId,
        role: params.role,
        last_seen_at: new Date().toISOString(),
        status: 'present',
      },
      { onConflict: 'session_id,user_id' },
    );
  } catch {
    // Non-blocking if attendance table migration has not been applied yet
  }
};

/**
 * POST /api/livekit/rooms
 * Creates/activates a LiveKit room (or marks a Stealth YouTube Live session as live)
 * and records faculty check-in.
 */
livekitRouter.post(
  '/rooms',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = sessionIdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { sessionId } = parsed.data;
      const { data: session, error: sessionErr } = await supabaseAdmin
        .from('live_sessions')
        .select(
          'id, course_id, title, livekit_room_name, stream_provider, youtube_video_id, status',
        )
        .eq('id', sessionId)
        .single<LiveSession>();

      if (sessionErr || !session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          session.course_id,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'Forbidden: you are not assigned as faculty for this batch',
          });
          return;
        }
      }

      const streamProvider = session.stream_provider ?? 'livekit';
      if (streamProvider === 'youtube') {
        if (!session.youtube_video_id) {
          res.status(400).json({
            error: 'Missing YouTube Video ID for this live stream',
          });
          return;
        }

        const { error: ytUpdateErr } = await supabaseAdmin
          .from('live_sessions')
          .update({ status: 'live' })
          .eq('id', session.id);

        if (ytUpdateErr) {
          throw ytUpdateErr;
        }

        await recordAttendanceCheckIn({
          sessionId: session.id,
          courseId: session.course_id,
          userId: user.id,
          role: user.role,
        });

        res.json({
          sessionId: session.id,
          streamProvider: 'youtube',
          youtubeVideoId: session.youtube_video_id,
          roomName: '',
          url: '',
          status: 'live',
        });
        return;
      }

      const roomName = session.livekit_room_name || `session-${session.id}`;

      assertValidLiveKitCredentials();
      try {
        await createLiveKitRoom(roomName);
      } catch (lkErr) {
        const msg =
          lkErr instanceof Error ? lkErr.message : 'LiveKit createRoom failed';
        res.status(502).json({
          error: `LiveKit Cloud connection failed (${msg}). Verify LIVEKIT_URL, LIVEKIT_API_KEY, and revealed LIVEKIT_API_SECRET.`,
        });
        return;
      }

      const { error: updateErr } = await supabaseAdmin
        .from('live_sessions')
        .update({ livekit_room_name: roomName, status: 'live' })
        .eq('id', session.id);

      if (updateErr) {
        throw updateErr;
      }

      await recordAttendanceCheckIn({
        sessionId: session.id,
        courseId: session.course_id,
        userId: user.id,
        role: user.role,
      });

      res.json({
        sessionId: session.id,
        streamProvider: 'livekit',
        youtubeVideoId: null,
        roomName,
        url: env.livekitUrl.trim(),
        status: 'live',
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/livekit/rooms/end
 * Marks a live session as ended (Assigned Teacher / Admin).
 */
livekitRouter.post(
  '/rooms/end',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = sessionIdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { data: session } = await supabaseAdmin
        .from('live_sessions')
        .select('id, course_id')
        .eq('id', parsed.data.sessionId)
        .single<{ id: string; course_id: string }>();

      if (!session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          session.course_id,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'Forbidden: you are not assigned to this batch',
          });
          return;
        }
      }

      const { error } = await supabaseAdmin
        .from('live_sessions')
        .update({ status: 'ended' })
        .eq('id', session.id);

      if (error) {
        throw error;
      }

      res.json({ sessionId: session.id, status: 'ended' });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/livekit/tokens
 * Verifies batch enrollment / faculty access, records check-in attendance,
 * and returns either LiveKit credentials or Stealth YouTube stream metadata.
 */
livekitRouter.post(
  '/tokens',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = sessionIdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { data: session, error: sessionErr } = await supabaseAdmin
        .from('live_sessions')
        .select(
          'id, course_id, title, livekit_room_name, stream_provider, youtube_video_id, status',
        )
        .eq('id', parsed.data.sessionId)
        .single<LiveSession>();

      if (sessionErr || !session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      if (session.status === 'ended') {
        res.status(400).json({ error: 'This live class has already ended.' });
        return;
      }

      let stageRole: StageRole = 'viewer';

      if (user.role === 'admin') {
        stageRole = 'teacher';
      } else if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          session.course_id,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'You are not assigned as faculty for this batch',
          });
          return;
        }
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

      const streamProvider = session.stream_provider ?? 'livekit';

      await recordAttendanceCheckIn({
        sessionId: session.id,
        courseId: session.course_id,
        userId: user.id,
        role: user.role,
      });

      if (streamProvider === 'youtube') {
        if (!session.youtube_video_id) {
          res.status(400).json({
            error: 'Missing YouTube Video ID on this session.',
          });
          return;
        }

        res.json({
          streamProvider: 'youtube',
          youtubeVideoId: session.youtube_video_id,
          token: '',
          url: '',
          roomName: '',
          role: stageRole,
          sessionId: session.id,
          courseId: session.course_id,
        });
        return;
      }

      const roomName = session.livekit_room_name || `session-${session.id}`;
      if (!session.livekit_room_name) {
        await supabaseAdmin
          .from('live_sessions')
          .update({ livekit_room_name: roomName })
          .eq('id', session.id);
      }

      assertValidLiveKitCredentials();
      const token = await generateLiveKitToken({
        roomName,
        identity: user.id,
        name: user.full_name || user.email,
        role: stageRole,
      });

      res.json({
        streamProvider: 'livekit',
        youtubeVideoId: null,
        token,
        url: env.livekitUrl.trim(),
        roomName,
        role: stageRole,
        sessionId: session.id,
        courseId: session.course_id,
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

      const user = req.user!;
      const { sessionId, participantIdentity, role } = parsed.data;
      const { data: session } = await supabaseAdmin
        .from('live_sessions')
        .select('course_id, livekit_room_name')
        .eq('id', sessionId)
        .single<{ course_id: string; livekit_room_name: string | null }>();

      if (!session) {
        res.status(404).json({ error: 'Live session not found' });
        return;
      }

      if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          session.course_id,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'Forbidden: you are not assigned to this batch',
          });
          return;
        }
      }

      const roomName = session.livekit_room_name ?? `session-${sessionId}`;

      if (isLiveKitConfigured()) {
        await updateStageParticipantRole({
          roomName,
          identity: participantIdentity,
          role,
        });
      }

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
