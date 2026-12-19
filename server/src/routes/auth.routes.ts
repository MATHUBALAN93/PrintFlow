import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authenticateAdmin } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { adminLoginSchema } from '../schemas/auth.schema';

export const authRouter = Router();

authRouter.post(
  '/admin/auth/login',
  authRateLimiter,
  validate({ body: adminLoginSchema }),
  authController.login
);

authRouter.post('/admin/auth/logout', authenticateAdmin, authController.logout);
authRouter.get('/admin/auth/me', authenticateAdmin, authController.me);
