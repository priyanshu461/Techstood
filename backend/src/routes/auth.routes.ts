import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Profile } from '../types/index.js';

export const authRouter = Router();

const switchRoleSchema = z.object({
  role: z.enum(['student', 'teacher', 'admin']),
});

/**
 * POST /api/auth/switch-role
 * Dev/testing convenience endpoint so testers can switch between Student, Teacher, and Admin
 * from the Profile screen when `ALLOW_TEST_ROLE_SWITCH=true`.
 */
authRouter.post(
  '/switch-role',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!env.allowTestRoleSwitch) {
        res.status(403).json({ error: 'Test role switching is disabled' });
        return;
      }

      const parsed = switchRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update({ role: parsed.data.role })
        .eq('id', req.user!.id)
        .select('id, full_name, email, phone, avatar_url, role, created_at')
        .single<Profile>();

      if (error || !data) {
        throw error ?? new Error('Unable to update role');
      }

      res.json({ profile: data });
    } catch (err) {
      next(err);
    }
  },
);

