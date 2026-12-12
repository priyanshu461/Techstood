import crypto from 'node:crypto';
import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env, isRazorpayConfigured } from '../config/env.js';
import { getRazorpayInstance } from '../config/razorpay.js';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Course } from '../types/index.js';

export const paymentRouter = Router();

const createOrderSchema = z.object({
  courseId: z.string().uuid(),
});

const verifyPaymentSchema = z.object({
  courseId: z.string().uuid(),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
  isMock: z.boolean().optional(),
});

/**
 * POST /api/payments/create-order
 * Looks up the authoritative course price in Supabase and creates a Razorpay order,
 * or returns a Test/Mock order when Razorpay keys are empty.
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
      const { courseId } = parsed.data;

      const { data: course, error: courseErr } = await supabaseAdmin
        .from('courses')
        .select('id, title, price, is_published')
        .eq('id', courseId)
        .single<Pick<Course, 'id' | 'title' | 'price' | 'is_published'>>();

      if (courseErr || !course || !course.is_published) {
        res.status(404).json({ error: 'Published course not found' });
        return;
      }

      const { data: existingEnrollment } = await supabaseAdmin
        .from('enrollments')
        .select('id')
        .eq('user_id', user.id)
        .eq('course_id', course.id)
        .eq('status', 'active')
        .maybeSingle();

      if (existingEnrollment) {
        res.status(409).json({ error: 'Already enrolled in this batch' });
        return;
      }

      const amountPaise = Math.round(Number(course.price) * 100);

      // Test / Mock fallback when Razorpay API keys are not configured
      if (!isRazorpayConfigured()) {
        const mockOrderId = `order_mock_${course.id.slice(0, 8)}_${Date.now()}`;
        res.json({
          mode: 'mock',
          orderId: mockOrderId,
          amount: amountPaise,
          currency: 'INR',
          keyId: '',
          courseTitle: course.title,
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
        },
      });

      res.json({
        mode: 'razorpay',
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: env.razorpayKeyId,
        courseTitle: course.title,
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
      } = parsed.data;

      const usingMockFallback =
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

      const { error: enrollErr } = await supabaseAdmin
        .from('enrollments')
        .upsert(
          {
            user_id: req.user!.id,
            course_id: courseId,
            payment_id: razorpayPaymentId,
            status: 'active',
          },
          { onConflict: 'user_id,course_id' },
        );

      if (enrollErr) {
        throw enrollErr;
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
              notes?: { userId?: string; courseId?: string };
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

        if (userId && courseId && payment?.id) {
          await supabaseAdmin.from('enrollments').upsert(
            {
              user_id: userId,
              course_id: courseId,
              payment_id: payment.id,
              status: 'active',
            },
            { onConflict: 'user_id,course_id' },
          );
        }
      }

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },
);
