import { z } from 'zod';

export const createPaymentOrderSchema = z.object({
  trackingToken: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i, 'Invalid tracking token'),
  quotationId: z.string().guid('Invalid quotation ID'),
});

export const verifyPaymentSchema = z.object({
  trackingToken: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i, 'Invalid tracking token'),
  razorpayOrderId: z.string().trim().min(1, 'Razorpay order ID is required').max(100),
  razorpayPaymentId: z.string().trim().min(1, 'Razorpay payment ID is required').max(100),
  razorpaySignature: z.string().trim().min(1, 'Razorpay signature is required').max(256),
});

export type CreatePaymentOrderInput = z.infer<typeof createPaymentOrderSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
