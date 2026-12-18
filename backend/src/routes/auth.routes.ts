import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { Profile } from '../types/index.js';

export const authRouter = Router();

const adminSetRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(['student', 'teacher', 'admin']),
});

/**
 * POST /api/auth/admin/set-role
 * Strict Admin-only endpoint to promote/demote any user between student, teacher, and admin.
 */
authRouter.post(
  '/admin/set-role',
  requireAuth,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = adminSetRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      if (parsed.data.userId === req.user!.id && parsed.data.role !== 'admin') {
        res.status(400).json({
          error: 'You cannot demote your own active admin account.',
        });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update({ role: parsed.data.role })
        .eq('id', parsed.data.userId)
        .select('id, full_name, email, phone, avatar_url, role, created_at')
        .single<Profile>();

      if (error || !data) {
        res.status(404).json({ error: error?.message ?? 'User not found' });
        return;
      }

      res.json({ profile: data });
    } catch (err) {
      next(err);
    }
  },
);
