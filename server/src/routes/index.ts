import { Router } from 'express';
import { healthRouter } from './health.routes';
import { shopRouter } from './shop.routes';
import { authRouter } from './auth.routes';
import { pricingRouter } from './pricing.routes';
import { uploadRouter } from './upload.routes';
import { orderRouter } from './order.routes';
import { adminOrderRouter } from './adminOrder.routes';
import { paymentRouter } from './payment.routes';
import { notificationRouter } from './notification.routes';
import { reportRouter } from './report.routes';

export const apiV1Router = Router();

apiV1Router.use(healthRouter);
apiV1Router.use(shopRouter);
apiV1Router.use(authRouter);
apiV1Router.use(pricingRouter);
apiV1Router.use(uploadRouter);
apiV1Router.use(orderRouter);
apiV1Router.use(adminOrderRouter);
apiV1Router.use(paymentRouter);
apiV1Router.use(notificationRouter);
apiV1Router.use(reportRouter);
