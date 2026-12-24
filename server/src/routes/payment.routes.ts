import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller';
import { generalApiLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { createPaymentOrderSchema, verifyPaymentSchema } from '../schemas/payment.schema';

export const paymentRouter = Router();

paymentRouter.post(
  '/payments/create-order',
  generalApiLimiter,
  validate({ body: createPaymentOrderSchema }),
  paymentController.createPaymentOrder
);

paymentRouter.post(
  '/payments/verify',
  generalApiLimiter,
  validate({ body: verifyPaymentSchema }),
  paymentController.verifyPayment
);

paymentRouter.post('/webhooks/razorpay', paymentController.razorpayWebhook);
