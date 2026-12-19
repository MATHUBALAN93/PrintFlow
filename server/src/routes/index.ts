import { Router } from 'express';
import { healthRouter } from './health.routes';
import { shopRouter } from './shop.routes';
import { authRouter } from './auth.routes';
import { pricingRouter } from './pricing.routes';

export const apiV1Router = Router();

apiV1Router.use(healthRouter);
apiV1Router.use(shopRouter);
apiV1Router.use(authRouter);
apiV1Router.use(pricingRouter);
