import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { RecordedLesson } from '../types/index.js';
import { isTeacherAssignedToCourse } from '../utils/courseAccess.js';

export const videoRouter = Router();

const signedUploadSchema = z.object({
  courseId: z.string().uuid(),
  fileName: z.string().min(1).max(200),
});

/**
 * GET /api/videos/course-counts
 * Returns real recorded lesson counts per course so marketplace cards show accurate counts
 * without exposing video_storage_path or pdf_notes_url.
 */
videoRouter.get(
  '/course-counts',
  requireAuth,
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { data, error } = await supabaseAdmin
        .from('recorded_lessons')
        .select('course_id');

      if (error) {
        throw error;
      }

      const lessonCounts: Record<string, number> = {};
      for (const row of data ?? []) {
        const cid = (row as { course_id: string }).course_id;
        lessonCounts[cid] = (lessonCounts[cid] ?? 0) + 1;
      }

      res.json({ lessonCounts });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/videos/lessons/:lessonId/playback
 * Verifies enrollment, assigned faculty, OR `is_free_demo = true` (on published courses),
 * returning either a Stealth YouTube video ID or a signed Supabase Storage URL (plus PDF URL).
 */
videoRouter.get(
  '/lessons/:lessonId/playback',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const lessonId = req.params.lessonId;
      const user = req.user!;

      const { data: lesson, error: lessonErr } = await supabaseAdmin
        .from('recorded_lessons')
        .select('*')
        .eq('id', lessonId)
        .single<RecordedLesson>();

      if (lessonErr || !lesson) {
        res.status(404).json({ error: 'Lesson not found' });
        return;
      }

      if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          lesson.course_id,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'Forbidden: you are not assigned as faculty for this batch',
          });
          return;
        }
      } else if (user.role === 'student') {
        if (lesson.is_free_demo) {
          const { data: course } = await supabaseAdmin
            .from('courses')
            .select('is_published')
            .eq('id', lesson.course_id)
            .maybeSingle<{ is_published: boolean }>();

          if (!course?.is_published) {
            res.status(403).json({ error: 'Batch is not currently published' });
            return;
          }
        } else {
          const { data: enrollment } = await supabaseAdmin
            .from('enrollments')
            .select('id')
            .eq('user_id', user.id)
            .eq('course_id', lesson.course_id)
            .eq('status', 'active')
            .maybeSingle();

          if (!enrollment) {
            res.status(403).json({ error: 'Enroll in this batch to access content' });
            return;
          }
        }
      }

      const videoProvider = lesson.video_provider ?? 'supabase';
      let videoUrl = '';

      if (videoProvider === 'youtube') {
        if (!lesson.youtube_video_id) {
          res.status(400).json({
            error: 'YouTube video ID missing for this lecture.',
          });
          return;
        }
      } else {
        videoUrl = lesson.video_storage_path || '';
        if (
          videoUrl &&
          !videoUrl.startsWith('http://') &&
          !videoUrl.startsWith('https://')
        ) {
          const { data: signedVideo, error: signErr } =
            await supabaseAdmin.storage
              .from('course-videos')
              .createSignedUrl(videoUrl, 7200);

          if (signErr || !signedVideo) {
            res.status(500).json({
              error: signErr?.message ?? 'Unable to sign video playback URL',
            });
            return;
          }
          videoUrl = signedVideo.signedUrl;
        }
      }

      let pdfNotesUrl = lesson.pdf_notes_url;
      if (
        pdfNotesUrl &&
        !pdfNotesUrl.startsWith('http://') &&
        !pdfNotesUrl.startsWith('https://')
      ) {
        const { data: signedPdf } = await supabaseAdmin.storage
          .from('course-notes')
          .createSignedUrl(pdfNotesUrl, 7200);
        if (signedPdf?.signedUrl) {
          pdfNotesUrl = signedPdf.signedUrl;
        }
      }

      res.json({
        lessonId: lesson.id,
        title: lesson.title,
        subject: lesson.subject,
        chapter: lesson.chapter,
        duration: lesson.duration,
        videoProvider,
        youtubeVideoId: lesson.youtube_video_id ?? null,
        isFreeDemo: Boolean(lesson.is_free_demo),
        videoUrl,
        pdfNotesUrl,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/videos/upload-url
 * Generates a signed upload URL in Supabase Storage `course-videos` for assigned faculty/admin.
 */
videoRouter.post(
  '/upload-url',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = signedUploadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      if (user.role === 'teacher') {
        const assigned = await isTeacherAssignedToCourse(
          user.id,
          parsed.data.courseId,
        );
        if (!assigned) {
          res.status(403).json({
            error: 'Forbidden: you are not assigned as faculty for this batch',
          });
          return;
        }
      }

      const safeName = parsed.data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${parsed.data.courseId}/${Date.now()}_${safeName}`;

      const { data, error } = await supabaseAdmin.storage
        .from('course-videos')
        .createSignedUploadUrl(storagePath);

      if (error || !data) {
        res.status(500).json({
          error: error?.message ?? 'Failed to create signed upload URL',
        });
        return;
      }

      res.status(201).json({
        storagePath,
        signedUrl: data.signedUrl,
        token: data.token,
      });
    } catch (err) {
      next(err);
    }
  },
);
