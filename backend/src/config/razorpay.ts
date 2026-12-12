import Razorpay from 'razorpay';
import { env } from './env.js';

let razorpayClient: Razorpay | null = null;

/**
 * Lazily returns a configured Razorpay SDK instance.
 */
export const getRazorpayInstance = (): Razorpay => {
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new Error(
      'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured.',
    );
  }
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: env.razorpayKeyId,
      key_secret: env.razorpayKeySecret,
    });
  }
  return razorpayClient;
};
