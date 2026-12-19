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
import type { Course, LiveSession, StageRole } from '../types/index.js';
import { extractCourseMeta } from '../utils/courseMeta.js';
import { isTeacherAssignedToCourse } from '../utils/courseAccess.js';
import { isEnrollmentActiveAndValid } from '../utils/courseValidity.js';

export const livekitRouter = Router();

const sessionIdSchema = z.object({
  sessionId: z.string().uuid(),
});

const endRoomSchema = z.object({
  sessionId: z.string().uuid(),
  recordingPath: z.string().trim().min(1).max(600).optional(),
  youtubeVideoId: z.string().trim().min(5).max(120).optional(),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
  subjectName: z.string().trim().max(120).optional(),
  chapter: z.string().trim().max(120).optional(),
  publishToRecorded: z.boolean().optional(),
});

const attachRecordingSchema = z.object({
  recordingPath: z.string().trim().min(1).max(600).optional(),
  youtubeVideoId: z.string().trim().min(5).max(120).optional(),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
  subjectName: z.string().trim().max(120).optional(),
  chapter: z.string().trim().max(120).optional(),
});

const extractYoutubeIdSafe = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(
    /(?:v=|youtu\.be\/|\/live\/|\/embed\/)([a-zA-Z0-9_-]{11})/,
  );
  return m?.[1] ?? null;
};

const syncLiveSessionToRecordedLesson = async (params: {
  session: {
    id: string;
    course_id: string;
    title: string;
    stream_provider?: string;
    youtube_video_id?: string | null;
    scheduled_at?: string;
  };
  recordingUrl: string;
  durationSeconds?: number;
  subjectName?: string;
  chapter?: string;
}) => {
  const isYt = params.recordingUrl.startsWith('youtube:');
  const ytId = isYt
    ? params.recordingUrl.slice('youtube:'.length)
    : params.session.youtube_video_id || null;
  const storagePath = isYt ? '' : params.recordingUrl;

  if (!ytId && !storagePath) return;

  const { data: existing } = await supabaseAdmin
    .from('recorded_lessons')
    .select('id')
    .eq('course_id', params.session.course_id)
    .or(
      ytId
        ? `youtube_video_id.eq.${ytId}`
        : `video_storage_path.eq.${storagePath}`,
    )
    .limit(1);

  if (existing && existing.length > 0) return;

  const [{ count }, { data: courseRow }] = await Promise.all([
    supabaseAdmin
      .from('recorded_lessons')
      .select('id', { count: 'exact', head: true })
      .eq('course_id', params.session.course_id),
    supabaseAdmin
      .from('courses')
      .select('description, validity_days, subjects_json')
      .eq('id', params.session.course_id)
      .maybeSingle<{
        description: string | null;
        validity_days?: number | null;
        subjects_json?: unknown;
      }>(),
  ]);

  const sessionMeta = courseRow
    ? extractCourseMeta(courseRow).classAssignments[params.session.id]
    : undefined;
  const resolvedSubject =
    params.subjectName?.trim() ||
    sessionMeta?.subject?.trim() ||
    'Live Replay';

  const chapterDate =
    params.chapter?.trim() ||
    (params.session.scheduled_at
      ? new Date(params.session.scheduled_at).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
        })
      : 'Recent Class');

  await supabaseAdmin.from('recorded_lessons').insert({
    course_id: params.session.course_id,
    title: `${params.session.title} (Live Recording)`,
    subject: resolvedSubject,
    chapter: chapterDate,
    video_provider: isYt ? 'youtube' : 'supabase',
    youtube_video_id: isYt ? ytId : null,
    video_storage_path: storagePath,
    is_free_demo: false,
    duration: Math.max(60, params.durationSeconds || 1800),
    order_index: (count ?? 0) + 1,
  });
};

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
 * Marks a live session as ended, saves any captured recording or YouTube live replay,
 * and auto-publishes it into `recorded_lessons` so students can watch immediately after class.
 */
livekitRouter.post(
  '/rooms/end',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = endRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { data: session } = await supabaseAdmin
        .from('live_sessions')
        .select(
          'id, course_id, title, stream_provider, youtube_video_id, recording_url, scheduled_at',
        )
        .eq('id', parsed.data.sessionId)
        .single<LiveSession>();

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

      let finalRecordingUrl = session.recording_url ?? null;
      const parsedYt = parsed.data.youtubeVideoId
        ? extractYoutubeIdSafe(parsed.data.youtubeVideoId)
        : null;

      if (parsedYt) {
        finalRecordingUrl = `youtube:${parsedYt}`;
      } else if (parsed.data.recordingPath) {
        finalRecordingUrl = parsed.data.recordingPath;
      } else if (
        !finalRecordingUrl &&
        session.stream_provider === 'youtube' &&
        session.youtube_video_id
      ) {
        finalRecordingUrl = `youtube:${session.youtube_video_id}`;
      }

      const { error } = await supabaseAdmin
        .from('live_sessions')
        .update({
          status: 'ended',
          ...(finalRecordingUrl ? { recording_url: finalRecordingUrl } : {}),
        })
        .eq('id', session.id);

      if (error) {
        throw error;
      }

      if (finalRecordingUrl && parsed.data.publishToRecorded !== false) {
        await syncLiveSessionToRecordedLesson({
          session,
          recordingUrl: finalRecordingUrl,
          durationSeconds: parsed.data.durationSeconds,
          subjectName: parsed.data.subjectName,
          chapter: parsed.data.chapter,
        });
      }

      res.json({
        sessionId: session.id,
        status: 'ended',
        recordingUrl: finalRecordingUrl,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/livekit/sessions/:sessionId/recording
 * Allows assigned Teacher/Admin to attach or update a recording (MP4/WebM path or YouTube replay)
 * on an ended live class and automatically list it under Recorded Lectures.
 */
livekitRouter.post(
  '/sessions/:sessionId/recording',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = attachRecordingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { sessionId } = req.params;
      const { data: session } = await supabaseAdmin
        .from('live_sessions')
        .select(
          'id, course_id, title, stream_provider, youtube_video_id, recording_url, scheduled_at',
        )
        .eq('id', sessionId)
        .single<LiveSession>();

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

      const parsedYt = parsed.data.youtubeVideoId
        ? extractYoutubeIdSafe(parsed.data.youtubeVideoId)
        : null;
      const finalRecordingUrl = parsedYt
        ? `youtube:${parsedYt}`
        : parsed.data.recordingPath ?? '';

      if (!finalRecordingUrl) {
        res.status(400).json({
          error: 'Provide a valid recordingPath or YouTube replay URL/ID.',
        });
        return;
      }

      const { error } = await supabaseAdmin
        .from('live_sessions')
        .update({ recording_url: finalRecordingUrl })
        .eq('id', session.id);

      if (error) {
        throw error;
      }

      await syncLiveSessionToRecordedLesson({
        session,
        recordingUrl: finalRecordingUrl,
        durationSeconds: parsed.data.durationSeconds,
      });

      res.json({
        sessionId: session.id,
        recordingUrl: finalRecordingUrl,
        syncedToRecorded: true,
      });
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
        const [{ data: enrollment }, { data: courseRow }] = await Promise.all([
          supabaseAdmin
            .from('enrollments')
            .select('*')
            .eq('user_id', user.id)
            .eq('course_id', session.course_id)
            .eq('status', 'active')
            .maybeSingle<{ status: string; enrolled_at: string; expires_at?: string | null }>(),
          supabaseAdmin
            .from('courses')
            .select('*')
            .eq('id', session.course_id)
            .maybeSingle<Course>(),
        ]);

        if (
          !enrollment ||
          !isEnrollmentActiveAndValid({
            status: enrollment.status,
            enrolled_at: enrollment.enrolled_at,
            expires_at: enrollment.expires_at,
            courseValidityDays: courseRow?.validity_days,
            courseDescription: courseRow?.description,
          })
        ) {
          res.status(403).json({ error: 'Active valid batch enrollment required' });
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
