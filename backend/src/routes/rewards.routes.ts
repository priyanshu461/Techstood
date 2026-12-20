import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  MIN_ORDER_FOR_REWARD_INR,
  POINTS_PER_RUPEE,
  REWARD_POINTS_RULES,
} from '../utils/rewardsMath.js';

export const rewardsRouter = Router();

const awardSchema = z.object({
  action: z.enum(['class_complete', 'pdf_read', 'test_complete']),
  refId: z.string().trim().min(1).max(120),
  label: z.string().trim().max(160).optional(),
});

export interface RewardLedgerRow {
  id: string;
  user_id: string;
  action_type: string;
  ref_id: string;
  points: number;
  label: string;
  created_at: string;
}

const computeTotals = (rows: RewardLedgerRow[]) => {
  let totalEarned = 0;
  let totalRedeemed = 0;
  for (const r of rows) {
    const pts = Number(r.points || 0);
    if (pts >= 0) totalEarned += pts;
    else totalRedeemed += Math.abs(pts);
  }
  return {
    balance: Math.max(0, totalEarned - totalRedeemed),
    totalEarned,
    totalRedeemed,
    history: rows.slice(0, 30),
  };
};

/**
 * Reads reward ledger from dedicated `reward_ledger` SQL table if present;
 * otherwise reads authoritatively from Supabase `auth.users.app_metadata`
 * (server-only via service_role — cannot be forged by client SDK or DevTools!).
 */
const readFallbackAppMetaLedger = async (
  userId: string,
): Promise<{ ledger: RewardLedgerRow[]; rawAppMeta: Record<string, unknown> }> => {
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const rawAppMeta = (data?.user?.app_metadata ?? {}) as Record<string, unknown>;
  const stored = rawAppMeta.techstood_rewards;
  const ledger = Array.isArray(stored) ? (stored as RewardLedgerRow[]) : [];
  return { ledger, rawAppMeta };
};

const writeFallbackAppMetaLedger = async (
  userId: string,
  rawAppMeta: Record<string, unknown>,
  nextLedger: RewardLedgerRow[],
): Promise<void> => {
  await supabaseAdmin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...rawAppMeta,
      techstood_rewards: nextLedger.slice(0, 200),
    },
  });
};

export const getUserRewardBalance = async (
  userId: string,
): Promise<{
  balance: number;
  totalEarned: number;
  totalRedeemed: number;
  history: RewardLedgerRow[];
}> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('reward_ledger')
      .select('id, user_id, action_type, ref_id, points, label, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(150);

    if (!error && Array.isArray(data)) {
      return computeTotals(data as RewardLedgerRow[]);
    }
  } catch {
    // Table missing — fall back to server-only app_metadata below
  }

  try {
    const { ledger } = await readFallbackAppMetaLedger(userId);
    const sorted = [...ledger].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    return computeTotals(sorted);
  } catch {
    return { balance: 0, totalEarned: 0, totalRedeemed: 0, history: [] };
  }
};

export const awardRewardServerSide = async (params: {
  userId: string;
  action: 'class_complete' | 'pdf_read' | 'test_complete';
  refId: string;
  label?: string;
}): Promise<{
  awarded: boolean;
  alreadyClaimed: boolean;
  pointsAdded: number;
  balance: number;
  rupeeValue: number;
}> => {
  const { userId, action, refId, label } = params;
  const points = REWARD_POINTS_RULES[action];
  const defaultLabel =
    action === 'class_complete'
      ? 'Completed a class'
      : action === 'pdf_read'
        ? 'Read PDF study notes'
        : 'Completed a mock test';

  const newRow: RewardLedgerRow = {
    id: `rw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    user_id: userId,
    action_type: action,
    ref_id: refId,
    points,
    label: label || defaultLabel,
    created_at: new Date().toISOString(),
  };

  // Try dedicated SQL table first
  try {
    const { data: existing, error: selectErr } = await supabaseAdmin
      .from('reward_ledger')
      .select('id')
      .eq('user_id', userId)
      .eq('action_type', action)
      .eq('ref_id', refId)
      .maybeSingle<{ id: string }>();

    if (!selectErr) {
      if (existing) {
        const stats = await getUserRewardBalance(userId);
        return {
          awarded: false,
          alreadyClaimed: true,
          pointsAdded: 0,
          balance: stats.balance,
          rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
        };
      }

      const { error: insertErr } = await supabaseAdmin
        .from('reward_ledger')
        .insert({
          user_id: userId,
          action_type: action,
          ref_id: refId,
          points,
          label: newRow.label,
        });

      if (!insertErr) {
        const stats = await getUserRewardBalance(userId);
        return {
          awarded: true,
          alreadyClaimed: false,
          pointsAdded: points,
          balance: stats.balance,
          rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
        };
      }
    }
  } catch {
    // Fall through to app_metadata persistence
  }

  // Persistent server-only fallback in Supabase Auth app_metadata
  const { ledger, rawAppMeta } = await readFallbackAppMetaLedger(userId);
  const already = ledger.some(
    (r) => r.action_type === action && r.ref_id === refId,
  );
  if (already) {
    const stats = computeTotals(ledger);
    return {
      awarded: false,
      alreadyClaimed: true,
      pointsAdded: 0,
      balance: stats.balance,
      rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
    };
  }

  const nextLedger = [newRow, ...ledger];
  await writeFallbackAppMetaLedger(userId, rawAppMeta, nextLedger);
  const stats = computeTotals(nextLedger);
  return {
    awarded: true,
    alreadyClaimed: false,
    pointsAdded: points,
    balance: stats.balance,
    rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
  };
};

export const recordRewardRedemption = async (params: {
  userId: string;
  courseId: string;
  paymentId: string;
  pointsToRedeem: number;
  discountInr: number;
}): Promise<void> => {
  if (params.pointsToRedeem <= 0) return;
  const entry: RewardLedgerRow = {
    id: `rw_redeem_${Date.now()}`,
    user_id: params.userId,
    action_type: 'purchase_redeem',
    ref_id: `${params.courseId}:${params.paymentId}`,
    points: -Math.abs(Math.floor(params.pointsToRedeem)),
    label: `Redeemed ₹${params.discountInr} discount on batch purchase`,
    created_at: new Date().toISOString(),
  };

  try {
    const { error } = await supabaseAdmin.from('reward_ledger').insert({
      user_id: entry.user_id,
      action_type: entry.action_type,
      ref_id: entry.ref_id,
      points: entry.points,
      label: entry.label,
    });
    if (!error) return;
  } catch {
    // fallback below
  }

  try {
    const { ledger, rawAppMeta } = await readFallbackAppMetaLedger(
      params.userId,
    );
    await writeFallbackAppMetaLedger(params.userId, rawAppMeta, [
      entry,
      ...ledger,
    ]);
  } catch {
    // non-fatal
  }
};

/**
 * GET /api/rewards/summary
 * Returns student's live TechStood Reward Coins balance, rupee value, rules & history.
 */
rewardsRouter.get(
  '/summary',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const stats = await getUserRewardBalance(req.user!.id);
      res.json({
        ...stats,
        rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
        pointsPerRupee: POINTS_PER_RUPEE,
        minOrderAmount: MIN_ORDER_FOR_REWARD_INR,
        rules: REWARD_POINTS_RULES,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/rewards/award
 * Server-authoritative idempotent reward awarding (+5 class, +2 pdf, +30 test).
 */
rewardsRouter.post(
  '/award',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = awardSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const result = await awardRewardServerSide({
        userId: req.user!.id,
        action: parsed.data.action,
        refId: parsed.data.refId,
        label: parsed.data.label,
      });

      res.status(result.awarded ? 201 : 200).json(result);
    } catch (err) {
      next(err);
    }
  },
);
