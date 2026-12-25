import { Router } from 'express';
import { z } from 'zod';
import * as notificationController from '../controllers/notification.controller';
import { authenticateAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';

export const notificationRouter = Router();

notificationRouter.post(
  '/admin/notifications/:id/retry',
  authenticateAdmin,
  validate({ params: z.object({ id: z.string().uuid('Invalid notification ID') }) }),
  notificationController.retryNotification
);
