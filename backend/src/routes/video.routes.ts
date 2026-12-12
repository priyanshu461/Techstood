import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { RecordedLesson } from '../types/index.js';

export const videoRouter = Router();

const signedUploadSchema = z.object({
  courseId: z.string().uuid(),
  fileName: z.string().min(1).max(200),
});

/**
 * GET /api/videos/lessons/:lessonId/playback
 * Verifies enrollment and generates a short-lived signed Supabase Storage URL
 * from the private `course-videos` bucket (plus signed PDF notes URL if present).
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

      if (user.role === 'student') {
        const { data: enrollment } = await supabaseAdmin
          .from('enrollments')
          .select('id')
          .eq('user_id', user.id)
          .eq('course_id', lesson.course_id)
          .eq('status', 'active')
          .maybeSingle();

        if (!enrollment) {
          res.status(403).json({ error: 'Enroll in this batch to watch VOD' });
          return;
        }
      }

      let videoUrl = lesson.video_storage_path;
      if (!videoUrl.startsWith('http://') && !videoUrl.startsWith('https://')) {
        const { data: signedVideo, error: signErr } =
          await supabaseAdmin.storage
            .from('course-videos')
            .createSignedUrl(lesson.video_storage_path, 7200);

        if (signErr || !signedVideo) {
          res.status(500).json({
            error: signErr?.message ?? 'Unable to sign video playback URL',
          });
          return;
        }
        videoUrl = signedVideo.signedUrl;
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
        duration: lesson.duration,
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
 * Generates a signed upload URL in Supabase Storage `course-videos` for teachers.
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

