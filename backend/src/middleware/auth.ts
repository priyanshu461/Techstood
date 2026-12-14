import type { NextFunction, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import type { Profile, UserRole } from '../types/index.js';

export interface AuthenticatedRequest extends Request {
  user?: Profile;
  rawBody?: Buffer;
}

/**
 * Verifies the Bearer JWT from Supabase Auth and attaches the user's profile.
 * If the user exists in auth.users without a profile row yet, auto-creates one.
 */
export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid Authorization header' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      res.status(401).json({ error: 'Invalid or expired access token' });
      return;
    }

    let { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, email, phone, avatar_url, role, created_at')
      .eq('id', user.id)
      .maybeSingle<Profile>();

    if (!profile) {
      const meta = (user.user_metadata ?? {}) as {
        full_name?: string;
        phone?: string;
      };

      const { data: created, error: createErr } = await supabaseAdmin
        .from('profiles')
        .upsert(
          {
            id: user.id,
            full_name: meta.full_name ?? '',
            email: user.email ?? `${user.id}@user.local`,
            phone: user.phone ?? meta.phone ?? null,
            role: 'student',
          },
          { onConflict: 'id' },
        )
        .select('id, full_name, email, phone, avatar_url, role, created_at')
        .single<Profile>();

      if (createErr || !created) {
        res.status(503).json({
          error:
            'Profiles table is not initialized yet. Run supabase/setup_all.sql in Supabase SQL Editor.',
        });
        return;
      }
      profile = created;
    }

    req.user = profile;
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Role-based access control guard. Must be placed after `requireAuth`.
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: requires role [${allowedRoles.join(', ')}]`,
      });
      return;
    }

    next();
  };
};
