import crypto from 'crypto';
import Razorpay from 'razorpay';
import { env } from './env';
import { AppError } from '../utils/errors';

let cachedRazorpay: Razorpay | null = null;

export function getRazorpayClient(): Razorpay {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new AppError(
      503,
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Razorpay credentials are not configured on the server.'
    );
  }

  if (!cachedRazorpay) {
    cachedRazorpay = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }

  return cachedRazorpay;
}

function timingSafeHexCompare(expectedHex: string, actualHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex.trim().toLowerCase(), 'utf8');
  const actualBuf = Buffer.from(actualHex.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== actualBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function verifyRazorpayCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  if (!env.RAZORPAY_KEY_SECRET) {
    return false;
  }
  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(payload, 'utf8')
    .digest('hex');

  return timingSafeHexCompare(expected, params.razorpaySignature);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined
): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signatureHeader) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  return timingSafeHexCompare(expected, signatureHeader);
}
