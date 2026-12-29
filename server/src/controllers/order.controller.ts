import type { NextFunction, Request, Response } from 'express';
import * as autoQuote from '../services/autoQuote.service';
import * as orderService from '../services/order.service';
import type { CreateOrderInput } from '../schemas/order.schema';

export async function createOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orderService.submitCustomerOrder(req.body as CreateOrderInput);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function estimateOrder(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(200).json({ success: true, data: await autoQuote.estimateOrder(req.body) });
  } catch (error) {
    next(error);
  }
}

export async function trackOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orderService.getTrackedOrder(String(req.params.token));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
