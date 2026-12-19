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

interface RewardLedgerRow {
  id: string;
  user_id: string;
  action_type: string;
  ref_id: string;
  points: number;
  label: string;
  created_at: string;
}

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
      .limit(100);

    if (error || !Array.isArray(data)) {
      return { balance: 0, totalEarned: 0, totalRedeemed: 0, history: [] };
    }

    const rows = data as RewardLedgerRow[];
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
      history: rows.slice(0, 25),
    };
  } catch {
    return { balance: 0, totalEarned: 0, totalRedeemed: 0, history: [] };
  }
};

export const recordRewardRedemption = async (params: {
  userId: string;
  courseId: string;
  paymentId: string;
  pointsToRedeem: number;
  discountInr: number;
}): Promise<void> => {
  if (params.pointsToRedeem <= 0) return;
  try {
    await supabaseAdmin.from('reward_ledger').insert({
      user_id: params.userId,
      action_type: 'purchase_redeem',
      ref_id: `${params.courseId}:${params.paymentId}`,
      points: -Math.abs(Math.floor(params.pointsToRedeem)),
      label: `Redeemed ₹${params.discountInr} discount on batch purchase`,
    });
  } catch {
    // non-fatal if migration hasn't run yet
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
 * Server-authoritative idempotent reward awarding:
 * - class_complete: +5 pts (once per unique lesson/session)
 * - pdf_read: +2 pts (once per unique lesson PDF)
 * - test_complete: +30 pts (once per unique mock test)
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

      const userId = req.user!.id;
      const { action, refId, label } = parsed.data;
      const points = REWARD_POINTS_RULES[action];

      const defaultLabel =
        action === 'class_complete'
          ? 'Completed a class'
          : action === 'pdf_read'
            ? 'Read PDF study notes'
            : 'Completed a mock test';

      const { data: existing } = await supabaseAdmin
        .from('reward_ledger')
        .select('id')
        .eq('user_id', userId)
        .eq('action_type', action)
        .eq('ref_id', refId)
        .maybeSingle<{ id: string }>();

      if (existing) {
        const stats = await getUserRewardBalance(userId);
        res.json({
          awarded: false,
          alreadyClaimed: true,
          pointsAdded: 0,
          balance: stats.balance,
          rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
        });
        return;
      }

      const { error } = await supabaseAdmin.from('reward_ledger').insert({
        user_id: userId,
        action_type: action,
        ref_id: refId,
        points,
        label: label || defaultLabel,
      });

      if (error) {
        // Gracefully handle duplicate race OR missing migration table
        const stats = await getUserRewardBalance(userId);
        res.json({
          awarded: false,
          pointsAdded: 0,
          balance: stats.balance,
          rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
        });
        return;
      }

      const stats = await getUserRewardBalance(userId);
      res.status(201).json({
        awarded: true,
        pointsAdded: points,
        balance: stats.balance,
        rupeeValue: Math.floor(stats.balance / POINTS_PER_RUPEE),
      });
    } catch (err) {
      next(err);
    }
  },
);
