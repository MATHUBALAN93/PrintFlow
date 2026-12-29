import { Router } from 'express';
import * as orderController from '../controllers/order.controller';
import { generalApiLimiter, uploadRateLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { createOrderSchema, trackTokenParamSchema } from '../schemas/order.schema';

export const orderRouter = Router();

orderRouter.post(
  '/orders',
  uploadRateLimiter,
  validate({ body: createOrderSchema }),
  orderController.createOrder
);

orderRouter.post(
  '/orders/estimate',
  generalApiLimiter,
  validate({ body: createOrderSchema.pick({ draftSessionToken: true, documents: true }) }),
  orderController.estimateOrder
);

orderRouter.get(
  '/track/:token',
  generalApiLimiter,
  validate({ params: trackTokenParamSchema }),
  orderController.trackOrder
);
