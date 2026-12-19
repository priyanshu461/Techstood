export type RewardActionType =
  | 'class_complete'
  | 'pdf_read'
  | 'test_complete'
  | 'purchase_redeem';

export const REWARD_POINTS_RULES = {
  class_complete: 5,
  pdf_read: 2,
  test_complete: 30,
} as const;

export const POINTS_PER_RUPEE = 100;
export const MIN_ORDER_FOR_REWARD_INR = 350;

export interface RewardDiscountResult {
  eligible: boolean;
  pointsToRedeem: number;
  discountInr: number;
  finalAmountInr: number;
  reason?: string;
}

export const calculateRewardDiscount = (
  orderAmountInr: number,
  availableBalancePoints: number,
): RewardDiscountResult => {
  const safeOrder = Math.max(0, Number(orderAmountInr) || 0);
  const safeBalance = Math.max(0, Math.floor(Number(availableBalancePoints) || 0));

  if (safeOrder < MIN_ORDER_FOR_REWARD_INR) {
    return {
      eligible: false,
      pointsToRedeem: 0,
      discountInr: 0,
      finalAmountInr: safeOrder,
      reason: `Reward discount unlocks on batches of ₹${MIN_ORDER_FOR_REWARD_INR} or more.`,
    };
  }

  const maxRupeesFromPoints = Math.floor(safeBalance / POINTS_PER_RUPEE);
  if (maxRupeesFromPoints < 1) {
    return {
      eligible: false,
      pointsToRedeem: 0,
      discountInr: 0,
      finalAmountInr: safeOrder,
      reason: `Earn at least ${POINTS_PER_RUPEE} points (= ₹1) to redeem reward discount.`,
    };
  }

  const discountInr = Math.min(maxRupeesFromPoints, Math.floor(safeOrder));
  const pointsToRedeem = discountInr * POINTS_PER_RUPEE;
  const finalAmountInr = Math.max(
    0,
    Number((safeOrder - discountInr).toFixed(2)),
  );

  return {
    eligible: true,
    pointsToRedeem,
    discountInr,
    finalAmountInr,
  };
};
