import { api } from '@/lib/api';

export const REWARD_RATES = {
  class_complete: 5,
  pdf_read: 2,
  test_complete: 30,
} as const;

export const POINTS_PER_RUPEE = 100;
export const MIN_ORDER_FOR_REWARD_INR = 350;

export interface RewardsHistoryItem {
  id: string;
  action_type: string;
  ref_id: string;
  points: number;
  label: string;
  created_at: string;
}

export interface RewardsSummary {
  balance: number;
  totalEarned: number;
  totalRedeemed: number;
  rupeeValue: number;
  pointsPerRupee: number;
  minOrderAmount: number;
  history: RewardsHistoryItem[];
}

export const computeRewardPreviewDiscount = (
  orderAmountInr: number,
  balancePoints: number,
): { eligible: boolean; discountInr: number; pointsToRedeem: number; reason?: string } => {
  if (orderAmountInr < MIN_ORDER_FOR_REWARD_INR) {
    return {
      eligible: false,
      discountInr: 0,
      pointsToRedeem: 0,
      reason: `Min ₹${MIN_ORDER_FOR_REWARD_INR} order required to redeem points.`,
    };
  }
  const maxRupees = Math.floor(Math.max(0, balancePoints) / POINTS_PER_RUPEE);
  if (maxRupees < 1) {
    return {
      eligible: false,
      discountInr: 0,
      pointsToRedeem: 0,
      reason: `Need at least ${POINTS_PER_RUPEE} pts (= ₹1) to redeem.`,
    };
  }
  const discountInr = Math.min(maxRupees, Math.floor(orderAmountInr));
  return {
    eligible: true,
    discountInr,
    pointsToRedeem: discountInr * POINTS_PER_RUPEE,
  };
};

export const fetchRewardsSummary = async (): Promise<RewardsSummary> => {
  try {
    return await api.get<RewardsSummary>('/api/rewards/summary');
  } catch {
    return {
      balance: 0,
      totalEarned: 0,
      totalRedeemed: 0,
      rupeeValue: 0,
      pointsPerRupee: POINTS_PER_RUPEE,
      minOrderAmount: MIN_ORDER_FOR_REWARD_INR,
      history: [],
    };
  }
};

export const awardRewardPoints = async (
  action: 'class_complete' | 'pdf_read' | 'test_complete',
  refId: string,
  label?: string,
): Promise<{
  awarded: boolean;
  pointsAdded: number;
  balance: number;
  rupeeValue: number;
} | null> => {
  if (!refId) return null;
  try {
    return await api.post('/api/rewards/award', { action, refId, label });
  } catch {
    return null;
  }
};
