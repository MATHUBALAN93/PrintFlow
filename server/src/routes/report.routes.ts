import { Router } from 'express';
import { AdminRole } from '@prisma/client';
import * as reportController from '../controllers/report.controller';
import { authenticateAdmin, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { excelReportQuerySchema } from '../schemas/report.schema';

export const reportRouter = Router();

reportRouter.get(
  '/admin/reports/orders.xlsx',
  authenticateAdmin,
  validate({ query: excelReportQuerySchema }),
  reportController.exportOrdersExcel
);

reportRouter.post(
  '/admin/retention/run',
  authenticateAdmin,
  requireRole(AdminRole.OWNER),
  reportController.runAdminRetentionCleanup
);

reportRouter.post(
  '/internal/jobs/retention',
  reportController.runCronRetentionCleanup
);
