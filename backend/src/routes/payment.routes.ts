import crypto from 'node:crypto';
import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env, isRazorpayConfigured } from '../config/env.js';
import { getRazorpayInstance } from '../config/razorpay.js';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Coupon, Course } from '../types/index.js';
import {
  computeEnrollmentExpiryIso,
  extractValidityDays,
  isEnrollmentActiveAndValid,
} from '../utils/courseValidity.js';
import { calculateRewardDiscount } from '../utils/rewardsMath.js';
import {
  getUserRewardBalance,
  recordRewardRedemption,
} from './rewards.routes.js';

const upsertEnrollmentWithValidity = async (params: {
  userId: string;
  courseId: string;
  paymentId: string;
  couponCode: string | null;
  paidAmount: number | null;
}) => {
  const { data: courseRow } = await supabaseAdmin
    .from('courses')
    .select('*')
    .eq('id', params.courseId)
    .maybeSingle<Course>();

  const validityDays = courseRow ? extractValidityDays(courseRow) : 365;
  const nowIso = new Date().toISOString();
  const expiresAt = computeEnrollmentExpiryIso(validityDays);

  const basePayload = {
    user_id: params.userId,
    course_id: params.courseId,
    payment_id: params.paymentId,
    coupon_code: params.couponCode,
    paid_amount: params.paidAmount,
    status: 'active',
    enrolled_at: nowIso,
  };

  let { error } = await supabaseAdmin
    .from('enrollments')
    .upsert(
      { ...basePayload, expires_at: expiresAt },
      { onConflict: 'user_id,course_id' },
    );

  if (
    error?.message?.includes('expires_at') ||
    error?.message?.includes('schema cache')
  ) {
    ({ error } = await supabaseAdmin
      .from('enrollments')
      .upsert(basePayload, { onConflict: 'user_id,course_id' }));
  }

  return error;
};

export const paymentRouter = Router();

const validateCouponSchema = z.object({
  courseId: z.string().uuid(),
  code: z.string().trim().min(1).max(40),
});

const createOrderSchema = z.object({
  courseId: z.string().uuid(),
  couponCode: z.string().trim().max(40).optional(),
  useRewards: z.boolean().optional(),
});

const verifyPaymentSchema = z.object({
  courseId: z.string().uuid(),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
  isMock: z.boolean().optional(),
  couponCode: z.string().trim().max(40).optional(),
  useRewards: z.boolean().optional(),
});

interface EvaluatedCoupon {
  code: string;
  discountPercent: number;
  discountAmount: number;
  finalAmount: number;
}

/**
 * Validates a promo code against Supabase `coupons` and calculates discounted INR fee.
 */
const evaluateCouponForPrice = async (
  rawCode: string,
  basePriceInr: number,
): Promise<{ ok: true; value: EvaluatedCoupon } | { ok: false; error: string }> => {
  const normalizedCode = rawCode.trim().toUpperCase();
  if (!normalizedCode) {
    return { ok: false, error: 'Enter a coupon code' };
  }

  const { data: coupon, error } = await supabaseAdmin
    .from('coupons')
    .select('*')
    .ilike('code', normalizedCode)
    .maybeSingle<Coupon>();

  if (error || !coupon) {
    return { ok: false, error: 'Invalid promo code' };
  }

  if (!coupon.is_active) {
    return { ok: false, error: 'This promo code is currently inactive' };
  }

  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: 'This promo code has expired' };
  }

  if (coupon.used_count >= coupon.max_uses) {
    return { ok: false, error: 'This promo code usage limit has been reached' };
  }

  const rawDiscount = (basePriceInr * Number(coupon.discount_percent)) / 100;
  const maxCap = Number(coupon.max_discount_amount ?? 0);
  const cappedDiscount =
    maxCap > 0 ? Math.min(rawDiscount, maxCap) : rawDiscount;

  const discountAmount = Math.min(
    basePriceInr,
    Math.round(cappedDiscount * 100) / 100,
  );
  const finalAmount = Math.max(
    0,
    Math.round((basePriceInr - discountAmount) * 100) / 100,
  );

  return {
    ok: true,
    value: {
      code: coupon.code.toUpperCase(),
      discountPercent: coupon.discount_percent,
      discountAmount,
      finalAmount,
    },
  };
};

const incrementCouponUsageSafe = async (code?: string | null) => {
  if (!code) return;
  try {
    await supabaseAdmin.rpc('increment_coupon_usage', { p_code: code });
  } catch {
    // Non-blocking fallback
  }
};

/**
 * POST /api/payments/validate-coupon
 * Checks promo code validity and returns discounted pricing preview for checkout UI.
 */
paymentRouter.post(
  '/validate-coupon',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = validateCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const { courseId, code } = parsed.data;
      const { data: course, error: courseErr } = await supabaseAdmin
        .from('courses')
        .select('id, price, is_published')
        .eq('id', courseId)
        .single<Pick<Course, 'id' | 'price' | 'is_published'>>();

      if (courseErr || !course || !course.is_published) {
        res.status(404).json({ error: 'Published course not found' });
        return;
      }

      const basePrice = Number(course.price);
      if (basePrice <= 0) {
        res.status(400).json({ error: 'Coupons are only applicable to paid batches' });
        return;
      }

      const result = await evaluateCouponForPrice(code, basePrice);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }

      res.json({
        valid: true,
        originalAmount: basePrice,
        ...result.value,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/payments/create-order
 * Looks up authoritative course price + optional coupon in Supabase and creates a Razorpay order,
 * returns instant free enrollment if final amount is 0, or returns a Test/Mock order.
 */
paymentRouter.post(
  '/create-order',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const { courseId, couponCode, useRewards } = parsed.data;

      const { data: course, error: courseErr } = await supabaseAdmin
        .from('courses')
        .select('*')
        .eq('id', courseId)
        .single<Course>();

      if (courseErr || !course || !course.is_published) {
        res.status(404).json({ error: 'Published course not found' });
        return;
      }

      const { data: existingEnrollment } = await supabaseAdmin
        .from('enrollments')
        .select('*')
        .eq('user_id', user.id)
        .eq('course_id', course.id)
        .eq('status', 'active')
        .maybeSingle<{ status: string; enrolled_at: string; expires_at?: string | null }>();

      if (
        existingEnrollment &&
        isEnrollmentActiveAndValid({
          status: existingEnrollment.status,
          enrolled_at: existingEnrollment.enrolled_at,
          expires_at: existingEnrollment.expires_at,
          courseValidityDays: course.validity_days,
          courseDescription: course.description,
        })
      ) {
        res.status(409).json({ error: 'Already enrolled in this batch' });
        return;
      }

      const basePrice = Number(course.price);
      let appliedCoupon: EvaluatedCoupon | null = null;
      let finalPriceInr = basePrice;

      if (couponCode && couponCode.trim() && basePrice > 0) {
        const couponRes = await evaluateCouponForPrice(couponCode, basePrice);
        if (!couponRes.ok) {
          res.status(400).json({ error: couponRes.error });
          return;
        }
        appliedCoupon = couponRes.value;
        finalPriceInr = couponRes.value.finalAmount;
      }

      let rewardDiscountInr = 0;
      let rewardPointsRedeemed = 0;
      if (useRewards && finalPriceInr > 0) {
        const rewardStats = await getUserRewardBalance(user.id);
        const calc = calculateRewardDiscount(
          finalPriceInr,
          rewardStats.balance,
        );
        if (calc.eligible) {
          rewardDiscountInr = calc.discountInr;
          rewardPointsRedeemed = calc.pointsToRedeem;
          finalPriceInr = calc.finalAmountInr;
        }
      }

      const amountPaise = Math.round(finalPriceInr * 100);

      // Instant free enrollment when batch fee is 0 or 100% coupon discount applies
      if (amountPaise === 0) {
        const freeEnrollErr = await upsertEnrollmentWithValidity({
          userId: user.id,
          courseId: course.id,
          paymentId: appliedCoupon
            ? `coupon_${appliedCoupon.code}_${Date.now()}`
            : `free_${Date.now()}`,
          couponCode: appliedCoupon?.code ?? null,
          paidAmount: 0,
        });

        if (freeEnrollErr) {
          throw freeEnrollErr;
        }

        await incrementCouponUsageSafe(appliedCoupon?.code);
        if (rewardPointsRedeemed > 0) {
          await recordRewardRedemption({
            userId: user.id,
            courseId: course.id,
            paymentId: `free_${Date.now()}`,
            pointsToRedeem: rewardPointsRedeemed,
            discountInr: rewardDiscountInr,
          });
        }

        res.json({
          mode: 'free',
          enrolled: true,
          orderId: '',
          amount: 0,
          currency: 'INR',
          keyId: '',
          courseTitle: course.title,
          couponCode: appliedCoupon?.code ?? null,
          discountAmount:
            (appliedCoupon?.discountAmount ?? 0) + rewardDiscountInr,
          rewardDiscountInr,
          rewardPointsRedeemed,
        });
        return;
      }

      // Test / Mock fallback only in non-production environments when Razorpay keys are empty
      if (!isRazorpayConfigured()) {
        if (env.nodeEnv === 'production') {
          res.status(503).json({
            error: 'Payment gateway is not configured on the production server.',
          });
          return;
        }
        const mockOrderId = `order_mock_${course.id.slice(0, 8)}_${Date.now()}`;
        res.json({
          mode: 'mock',
          orderId: mockOrderId,
          amount: amountPaise,
          currency: 'INR',
          keyId: '',
          courseTitle: course.title,
          couponCode: appliedCoupon?.code ?? null,
          discountAmount: appliedCoupon?.discountAmount ?? 0,
        });
        return;
      }

      const razorpay = getRazorpayInstance();
      const order = await razorpay.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt: `rcpt_${course.id.slice(0, 8)}_${Date.now()}`,
        notes: {
          userId: user.id,
          courseId: course.id,
          couponCode: appliedCoupon?.code ?? '',
          paidAmountInr: String(finalPriceInr),
        },
      });

      res.json({
        mode: 'razorpay',
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: env.razorpayKeyId,
        courseTitle: course.title,
        couponCode: appliedCoupon?.code ?? null,
        discountAmount: appliedCoupon?.discountAmount ?? 0,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/payments/verify
 * Verifies the Razorpay payment signature (or mock order in dev mode) and unlocks the batch.
 */
paymentRouter.post(
  '/verify',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const {
        courseId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        isMock,
        couponCode,
        useRewards,
      } = parsed.data;

      const usingMockFallback =
        env.nodeEnv !== 'production' &&
        !isRazorpayConfigured() &&
        Boolean(isMock) &&
        razorpayOrderId.startsWith('order_mock_');

      if (!usingMockFallback) {
        if (!isRazorpayConfigured()) {
          res.status(400).json({ error: 'Razorpay is not configured on server' });
          return;
        }

        const expectedSignature = crypto
          .createHmac('sha256', env.razorpayKeySecret)
          .update(`${razorpayOrderId}|${razorpayPaymentId}`)
          .digest('hex');

        if (expectedSignature !== razorpaySignature) {
          res.status(400).json({ error: 'Invalid payment signature' });
          return;
        }
      }

      // Compute authoritative paid amount server-side
      const { data: course } = await supabaseAdmin
        .from('courses')
        .select('price')
        .eq('id', courseId)
        .maybeSingle<{ price: number }>();

      let paidAmount = Number(course?.price ?? 0);
      let appliedCode: string | null = null;

      if (couponCode && couponCode.trim() && paidAmount > 0) {
        const couponRes = await evaluateCouponForPrice(couponCode, paidAmount);
        if (couponRes.ok) {
          paidAmount = couponRes.value.finalAmount;
          appliedCode = couponRes.value.code;
        }
      }

      let rewardPointsRedeemed = 0;
      let rewardDiscountInr = 0;
      if (useRewards && paidAmount > 0) {
        const rewardStats = await getUserRewardBalance(req.user!.id);
        const calc = calculateRewardDiscount(paidAmount, rewardStats.balance);
        if (calc.eligible) {
          rewardPointsRedeemed = calc.pointsToRedeem;
          rewardDiscountInr = calc.discountInr;
          paidAmount = calc.finalAmountInr;
        }
      }

      const enrollErr = await upsertEnrollmentWithValidity({
        userId: req.user!.id,
        courseId,
        paymentId: razorpayPaymentId,
        couponCode: appliedCode,
        paidAmount,
      });

      if (enrollErr) {
        throw enrollErr;
      }

      await incrementCouponUsageSafe(appliedCode);
      if (rewardPointsRedeemed > 0) {
        await recordRewardRedemption({
          userId: req.user!.id,
          courseId,
          paymentId: razorpayPaymentId,
          pointsToRedeem: rewardPointsRedeemed,
          discountInr: rewardDiscountInr,
        });
      }

      res.json({
        verified: true,
        mode: usingMockFallback ? 'mock' : 'razorpay',
        courseId,
        paymentId: razorpayPaymentId,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/payments/webhook
 * Server-to-server Razorpay webhook for guaranteed enrollment even if app closes mid-checkout.
 */
paymentRouter.post(
  '/webhook',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!env.razorpayWebhookSecret) {
        res.status(503).json({ error: 'Razorpay webhook secret not configured' });
        return;
      }

      const signature = req.headers['x-razorpay-signature'];
      if (typeof signature !== 'string' || !req.rawBody) {
        res.status(400).json({ error: 'Missing webhook signature or payload' });
        return;
      }

      const expected = crypto
        .createHmac('sha256', env.razorpayWebhookSecret)
        .update(req.rawBody)
        .digest('hex');

      if (expected !== signature) {
        res.status(400).json({ error: 'Invalid webhook signature' });
        return;
      }

      const event = req.body as {
        event?: string;
        payload?: {
          payment?: {
            entity?: {
              id?: string;
              amount?: number;
              notes?: {
                userId?: string;
                courseId?: string;
                couponCode?: string;
                paidAmountInr?: string;
              };
            };
          };
        };
      };

      if (
        event.event === 'payment.captured' ||
        event.event === 'order.paid'
      ) {
        const payment = event.payload?.payment?.entity;
        const userId = payment?.notes?.userId;
        const courseId = payment?.notes?.courseId;
        const couponCode = payment?.notes?.couponCode || null;
        const paidAmount =
          payment?.notes?.paidAmountInr !== undefined
            ? Number(payment.notes.paidAmountInr)
            : typeof payment?.amount === 'number'
              ? payment.amount / 100
              : null;

        if (userId && courseId && payment?.id) {
          await upsertEnrollmentWithValidity({
            userId,
            courseId,
            paymentId: payment.id,
            couponCode,
            paidAmount,
          });

          await incrementCouponUsageSafe(couponCode);
        }
      }

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },
);
