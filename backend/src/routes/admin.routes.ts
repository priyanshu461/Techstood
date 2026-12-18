import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  encodeCourseMetaDescription,
  extractCourseMeta,
  type ClassAssignmentMeta,
  type CourseSubjectItem,
} from '../utils/courseMeta.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

const uuidParamSchema = z.string().uuid();

const courseSubjectSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  topics: z.array(z.string().trim().min(1).max(120)).max(80).default([]),
  teacherId: z.string().uuid().nullable().optional(),
  teacherName: z.string().trim().max(120).nullable().optional(),
});

const updateSubjectsSchema = z.object({
  subjects: z.array(courseSubjectSchema).max(60),
});

const createLiveClassSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  subjectName: z.string().trim().max(120).default(''),
  assignedTeacherId: z.string().uuid().nullable().optional(),
  streamProvider: z.enum(['livekit', 'youtube']).default('livekit'),
  youtubeVideoId: z.string().trim().max(120).nullable().optional(),
  scheduledAt: z.string().optional(),
  status: z.enum(['scheduled', 'live']).default('scheduled'),
});

const updateLiveClassSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  subjectName: z.string().trim().max(120).optional(),
  assignedTeacherId: z.string().uuid().nullable().optional(),
  status: z.enum(['scheduled', 'live', 'ended']).optional(),
});

const extractYoutubeId = (raw?: string | null): string | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(
    /(?:v=|youtu\.be\/|\/live\/|\/embed\/)([a-zA-Z0-9_-]{11})/,
  );
  return m?.[1] ?? null;
};

const syncCourseMetaInDb = async (params: {
  courseId: string;
  updater: (current: {
    cleanDescription: string;
    validityDays: number;
    subjects: CourseSubjectItem[];
    classAssignments: Record<string, ClassAssignmentMeta>;
  }) => {
    cleanDescription?: string;
    validityDays?: number;
    subjects?: CourseSubjectItem[];
    classAssignments?: Record<string, ClassAssignmentMeta>;
  };
}) => {
  const { data: courseRow } = await supabaseAdmin
    .from('courses')
    .select('id, description, validity_days')
    .eq('id', params.courseId)
    .maybeSingle<{
      id: string;
      description: string | null;
      validity_days?: number | null;
    }>();

  if (!courseRow) return null;
  const current = extractCourseMeta(courseRow);
  const next = params.updater(current);
  const nextDesc = encodeCourseMetaDescription({
    cleanDescription: next.cleanDescription ?? current.cleanDescription,
    validityDays: next.validityDays ?? current.validityDays,
    subjects: next.subjects ?? current.subjects,
    classAssignments: next.classAssignments ?? current.classAssignments,
  });

  const payload: Record<string, unknown> = { description: nextDesc };
  if (next.subjects) {
    payload.subjects_json = next.subjects;
  }

  const { error } = await supabaseAdmin
    .from('courses')
    .update(payload)
    .eq('id', params.courseId);

  if (error) {
    // Fallback when `subjects_json` migration column is not added yet
    await supabaseAdmin
      .from('courses')
      .update({ description: nextDesc })
      .eq('id', params.courseId);
  }
  return next;
};

const ensureCoTeacherLink = async (params: {
  courseId: string;
  teacherId?: string | null;
  subjectName?: string | null;
}) => {
  if (!params.teacherId) return;
  const { data: course } = await supabaseAdmin
    .from('courses')
    .select('teacher_id')
    .eq('id', params.courseId)
    .maybeSingle<{ teacher_id: string }>();
  if (course?.teacher_id === params.teacherId) return;

  const { data: existing } = await supabaseAdmin
    .from('course_teachers')
    .select('id, subject_name')
    .eq('course_id', params.courseId)
    .eq('teacher_id', params.teacherId)
    .maybeSingle<{ id: string; subject_name: string }>();

  const nextSubject = (params.subjectName || '').trim() || 'Subject Faculty';
  if (existing) {
    if (nextSubject && existing.subject_name !== nextSubject) {
      await supabaseAdmin
        .from('course_teachers')
        .update({ subject_name: nextSubject })
        .eq('id', existing.id);
    }
    return;
  }

  await supabaseAdmin.from('course_teachers').insert({
    course_id: params.courseId,
    teacher_id: params.teacherId,
    subject_name: nextSubject,
  });
};

/**
 * DELETE /api/admin/users/:userId
 * Safely removes a user from profiles and Supabase Auth while protecting the active admin
 * and preserving courses by reassigning ownership to the acting admin.
 */
adminRouter.delete(
  '/users/:userId',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.userId);
      if (!parsedId.success) {
        res.status(400).json({ error: 'Invalid user ID' });
        return;
      }

      const targetId = parsedId.data;
      if (targetId === req.user!.id) {
        res.status(400).json({
          error: 'You cannot delete your own active administrator account.',
        });
        return;
      }

      const { data: targetProfile } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email, role')
        .eq('id', targetId)
        .maybeSingle<{
          id: string;
          full_name: string;
          email: string;
          role: string;
        }>();

      if (!targetProfile) {
        res.status(404).json({ error: 'User profile not found' });
        return;
      }

      // Preserve institute batches by transferring primary ownership to the acting admin
      await supabaseAdmin
        .from('courses')
        .update({ teacher_id: req.user!.id })
        .eq('teacher_id', targetId);

      // Clean dependent records safely
      await Promise.all([
        supabaseAdmin
          .from('course_teachers')
          .delete()
          .eq('teacher_id', targetId),
        supabaseAdmin.from('enrollments').delete().eq('user_id', targetId),
        supabaseAdmin.from('notifications').delete().eq('user_id', targetId),
        supabaseAdmin.from('course_doubts').delete().eq('user_id', targetId),
        supabaseAdmin.from('mock_attempts').delete().eq('user_id', targetId),
      ]);

      // Remove profile row & Supabase Auth user
      const { error: profileErr } = await supabaseAdmin
        .from('profiles')
        .delete()
        .eq('id', targetId);

      if (profileErr) {
        res.status(400).json({ error: profileErr.message });
        return;
      }

      const { error: authErr } =
        await supabaseAdmin.auth.admin.deleteUser(targetId);
      if (authErr && !/not found/i.test(authErr.message)) {
        res.status(400).json({ error: authErr.message });
        return;
      }

      res.json({ deleted: true, userId: targetId, email: targetProfile.email });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PUT /api/admin/courses/:courseId/subjects
 * Persists dynamic batch subjects/topics & syncs subject-wise faculty links.
 */
adminRouter.put(
  '/courses/:courseId/subjects',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.courseId);
      if (!parsedId.success) {
        res.status(400).json({ error: 'Invalid course ID' });
        return;
      }

      const parsedBody = updateSubjectsSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({ error: parsedBody.error.flatten() });
        return;
      }

      const updated = await syncCourseMetaInDb({
        courseId: parsedId.data,
        updater: () => ({ subjects: parsedBody.data.subjects }),
      });

      if (!updated) {
        res.status(404).json({ error: 'Batch not found' });
        return;
      }

      for (const sub of parsedBody.data.subjects) {
        if (sub.teacherId) {
          await ensureCoTeacherLink({
            courseId: parsedId.data,
            teacherId: sub.teacherId,
            subjectName: sub.name,
          });
        }
      }

      res.json({ courseId: parsedId.data, subjects: updated.subjects });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/admin/classes
 * Unified live + recorded class inventory with subject & assigned teacher hydration.
 */
adminRouter.get(
  '/classes',
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [
        { data: sessions },
        { data: lessons },
        { data: courses },
        { data: faculty },
      ] = await Promise.all([
        supabaseAdmin
          .from('live_sessions')
          .select('*')
          .order('scheduled_at', { ascending: false })
          .limit(120),
        supabaseAdmin
          .from('recorded_lessons')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(120),
        supabaseAdmin.from('courses').select('*'),
        supabaseAdmin
          .from('profiles')
          .select('id, full_name, email, role')
          .in('role', ['teacher', 'admin'])
          .order('full_name', { ascending: true }),
      ]);

      const facultyMap = new Map<
        string,
        { id: string; full_name: string; email: string; role: string }
      >();
      for (const f of faculty ?? []) {
        facultyMap.set(f.id, f);
      }

      const courseMap = new Map<
        string,
        {
          id: string;
          title: string;
          teacher_id: string;
          meta: ReturnType<typeof extractCourseMeta>;
        }
      >();
      for (const c of courses ?? []) {
        courseMap.set(c.id, {
          id: c.id,
          title: c.title,
          teacher_id: c.teacher_id,
          meta: extractCourseMeta(c),
        });
      }

      const hydratedSessions = (sessions ?? []).map(
        (s: {
          id: string;
          course_id: string;
          title: string;
          stream_provider?: string;
          youtube_video_id?: string | null;
          scheduled_at: string;
          status: string;
          recording_url?: string | null;
          subject_name?: string | null;
          assigned_teacher_id?: string | null;
        }) => {
          const courseInfo = courseMap.get(s.course_id);
          const fallbackMeta = courseInfo?.meta.classAssignments[s.id];
          const teacherId =
            s.assigned_teacher_id ||
            fallbackMeta?.teacherId ||
            courseInfo?.teacher_id ||
            null;
          const teacherName =
            (teacherId ? facultyMap.get(teacherId)?.full_name : null) ||
            fallbackMeta?.teacherName ||
            'Batch Faculty';
          const subjectName =
            (s.subject_name || fallbackMeta?.subject || '').trim() ||
            'General';
          return {
            ...s,
            courseTitle: courseInfo?.title ?? 'Batch',
            subjectName,
            assignedTeacherId: teacherId,
            assignedTeacherName: teacherName,
          };
        },
      );

      const hydratedLessons = (lessons ?? []).map(
        (l: {
          id: string;
          course_id: string;
          title: string;
          subject?: string | null;
          chapter?: string | null;
          video_provider?: string | null;
          duration: number;
          created_at: string;
        }) => ({
          ...l,
          courseTitle: courseMap.get(l.course_id)?.title ?? 'Batch',
        }),
      );

      res.json({
        liveSessions: hydratedSessions,
        recordedLessons: hydratedLessons,
        faculty: faculty ?? [],
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/admin/classes/live
 * Admin schedules or starts a live class assigned to a specific subject & teacher.
 */
adminRouter.post(
  '/classes/live',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createLiveClassSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const ytId =
        d.streamProvider === 'youtube'
          ? extractYoutubeId(d.youtubeVideoId)
          : null;
      if (d.streamProvider === 'youtube' && !ytId) {
        res.status(400).json({
          error: 'Valid YouTube Live URL or 11-character video ID is required',
        });
        return;
      }

      const scheduledAt = d.scheduledAt
        ? new Date(d.scheduledAt).toISOString()
        : new Date().toISOString();

      let teacherName: string | null = null;
      if (d.assignedTeacherId) {
        const { data: prof } = await supabaseAdmin
          .from('profiles')
          .select('full_name')
          .eq('id', d.assignedTeacherId)
          .maybeSingle<{ full_name: string }>();
        teacherName = prof?.full_name ?? null;
      }

      const baseInsert: Record<string, unknown> = {
        course_id: d.courseId,
        title: d.title,
        stream_provider: d.streamProvider,
        youtube_video_id: ytId,
        scheduled_at: scheduledAt,
        status: d.status,
      };

      const fullInsert: Record<string, unknown> = {
        ...baseInsert,
        subject_name: d.subjectName,
        assigned_teacher_id: d.assignedTeacherId ?? null,
      };

      let insertRes = await supabaseAdmin
        .from('live_sessions')
        .insert(fullInsert)
        .select('*')
        .single<{ id: string; course_id: string }>();

      if (insertRes.error) {
        // Retry cleanly if migration columns aren't applied yet
        insertRes = await supabaseAdmin
          .from('live_sessions')
          .insert(baseInsert)
          .select('*')
          .single<{ id: string; course_id: string }>();
      }

      if (insertRes.error || !insertRes.data) {
        res.status(400).json({
          error: insertRes.error?.message ?? 'Unable to create live class',
        });
        return;
      }

      const session = insertRes.data;
      await syncCourseMetaInDb({
        courseId: d.courseId,
        updater: (current) => ({
          classAssignments: {
            ...current.classAssignments,
            [session.id]: {
              subject: d.subjectName || 'General',
              teacherId: d.assignedTeacherId ?? null,
              teacherName,
            },
          },
        }),
      });

      if (d.assignedTeacherId) {
        await ensureCoTeacherLink({
          courseId: d.courseId,
          teacherId: d.assignedTeacherId,
          subjectName: d.subjectName || 'Live Faculty',
        });
      }

      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PATCH /api/admin/classes/live/:sessionId
 * Admin updates title, subject, status, or reassigns the faculty member on any live class.
 */
adminRouter.patch(
  '/classes/live/:sessionId',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.sessionId);
      if (!parsedId.success) {
        res.status(400).json({ error: 'Invalid session ID' });
        return;
      }

      const parsedBody = updateLiveClassSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({ error: parsedBody.error.flatten() });
        return;
      }

      const { data: existing } = await supabaseAdmin
        .from('live_sessions')
        .select('id, course_id')
        .eq('id', parsedId.data)
        .maybeSingle<{ id: string; course_id: string }>();

      if (!existing) {
        res.status(404).json({ error: 'Live class not found' });
        return;
      }

      const d = parsedBody.data;
      const basePatch: Record<string, unknown> = {};
      if (d.title !== undefined) basePatch.title = d.title;
      if (d.status !== undefined) basePatch.status = d.status;

      const fullPatch: Record<string, unknown> = { ...basePatch };
      if (d.subjectName !== undefined) fullPatch.subject_name = d.subjectName;
      if (d.assignedTeacherId !== undefined) {
        fullPatch.assigned_teacher_id = d.assignedTeacherId;
      }

      if (Object.keys(fullPatch).length > 0) {
        const up = await supabaseAdmin
          .from('live_sessions')
          .update(fullPatch)
          .eq('id', parsedId.data);
        if (up.error && Object.keys(basePatch).length > 0) {
          await supabaseAdmin
            .from('live_sessions')
            .update(basePatch)
            .eq('id', parsedId.data);
        }
      }

      let teacherName: string | null = null;
      if (d.assignedTeacherId) {
        const { data: prof } = await supabaseAdmin
          .from('profiles')
          .select('full_name')
          .eq('id', d.assignedTeacherId)
          .maybeSingle<{ full_name: string }>();
        teacherName = prof?.full_name ?? null;
        await ensureCoTeacherLink({
          courseId: existing.course_id,
          teacherId: d.assignedTeacherId,
          subjectName: d.subjectName || 'Live Faculty',
        });
      }

      if (d.subjectName !== undefined || d.assignedTeacherId !== undefined) {
        await syncCourseMetaInDb({
          courseId: existing.course_id,
          updater: (current) => {
            const prev = current.classAssignments[parsedId.data] ?? {};
            return {
              classAssignments: {
                ...current.classAssignments,
                [parsedId.data]: {
                  subject: d.subjectName ?? prev.subject ?? 'General',
                  teacherId:
                    d.assignedTeacherId !== undefined
                      ? d.assignedTeacherId
                      : prev.teacherId ?? null,
                  teacherName:
                    d.assignedTeacherId !== undefined
                      ? teacherName
                      : prev.teacherName ?? null,
                },
              },
            };
          },
        });
      }

      res.json({ updated: true, sessionId: parsedId.data });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * DELETE /api/admin/classes/live/:sessionId
 */
adminRouter.delete(
  '/classes/live/:sessionId',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.sessionId);
      if (!parsedId.success) {
        res.status(400).json({ error: 'Invalid session ID' });
        return;
      }

      const { data: existing } = await supabaseAdmin
        .from('live_sessions')
        .select('id, course_id')
        .eq('id', parsedId.data)
        .maybeSingle<{ id: string; course_id: string }>();

      const { error } = await supabaseAdmin
        .from('live_sessions')
        .delete()
        .eq('id', parsedId.data);

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      if (existing) {
        await syncCourseMetaInDb({
          courseId: existing.course_id,
          updater: (current) => {
            const nextAssignments = { ...current.classAssignments };
            delete nextAssignments[parsedId.data];
            return { classAssignments: nextAssignments };
          },
        });
      }

      res.json({ deleted: true, sessionId: parsedId.data });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * DELETE /api/admin/classes/recorded/:lessonId
 */
adminRouter.delete(
  '/classes/recorded/:lessonId',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.lessonId);
      if (!parsedId.success) {
        res.status(400).json({ error: 'Invalid lesson ID' });
        return;
      }

      const { error } = await supabaseAdmin
        .from('recorded_lessons')
        .delete()
        .eq('id', parsedId.data);

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({ deleted: true, lessonId: parsedId.data });
    } catch (err) {
      next(err);
    }
  },
);
