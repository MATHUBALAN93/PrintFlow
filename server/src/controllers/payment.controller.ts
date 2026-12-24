import type { NextFunction, Request, Response } from 'express';
import * as paymentService from '../services/payment.service';
import type { CreatePaymentOrderInput, VerifyPaymentInput } from '../schemas/payment.schema';

export async function createPaymentOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await paymentService.createRazorpayOrder(
      req.body as CreatePaymentOrderInput
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function verifyPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await paymentService.verifyClientPayment(req.body as VerifyPaymentInput);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function razorpayWebhook(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await paymentService.handleRazorpayWebhook({
      rawBody: req.rawBody,
      signatureHeader: req.get('x-razorpay-signature'),
      eventIdHeader: req.get('x-razorpay-event-id'),
      parsedBody: req.body,
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
