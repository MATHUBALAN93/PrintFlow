import { Router } from 'express';
import { healthRouter } from './health.routes';
import { shopRouter } from './shop.routes';

export const apiV1Router = Router();

apiV1Router.use(healthRouter);
apiV1Router.use(shopRouter);
