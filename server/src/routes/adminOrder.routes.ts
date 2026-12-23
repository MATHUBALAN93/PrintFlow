import { Router } from 'express';
import * as adminOrderController from '../controllers/adminOrder.controller';
import { authenticateAdmin } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  adminOrdersQuerySchema,
  createQuotationSchema,
  orderDocumentParamsSchema,
  orderIdParamSchema,
  toggleDocumentRetentionSchema,
  updateAdminNotesSchema,
  updateOrderStatusSchema,
} from '../schemas/adminOrder.schema';

export const adminOrderRouter = Router();

adminOrderRouter.use('/admin/dashboard', authenticateAdmin);
adminOrderRouter.use('/admin/orders', authenticateAdmin);

adminOrderRouter.get('/admin/dashboard/summary', adminOrderController.getDashboardSummary);

adminOrderRouter.get(
  '/admin/orders',
  validate({ query: adminOrdersQuerySchema }),
  adminOrderController.listOrders
);

adminOrderRouter.get(
  '/admin/orders/:id',
  validate({ params: orderIdParamSchema }),
  adminOrderController.getOrderDetail
);

adminOrderRouter.patch(
  '/admin/orders/:id/status',
  validate({ params: orderIdParamSchema, body: updateOrderStatusSchema }),
  adminOrderController.updateOrderStatus
);

adminOrderRouter.patch(
  '/admin/orders/:id/notes',
  validate({ params: orderIdParamSchema, body: updateAdminNotesSchema }),
  adminOrderController.updateAdminNotes
);

adminOrderRouter.get(
  '/admin/orders/:id/documents/:docId/signed-url',
  validate({ params: orderDocumentParamsSchema }),
  adminOrderController.getDocumentSignedUrl
);

adminOrderRouter.patch(
  '/admin/orders/:id/documents/:docId/retention',
  validate({ params: orderDocumentParamsSchema, body: toggleDocumentRetentionSchema }),
  adminOrderController.toggleDocumentRetention
);

adminOrderRouter.post(
  '/admin/orders/:id/quotations/suggest',
  validate({ params: orderIdParamSchema }),
  adminOrderController.suggestQuotation
);

adminOrderRouter.post(
  '/admin/orders/:id/quotations',
  validate({ params: orderIdParamSchema, body: createQuotationSchema }),
  adminOrderController.createQuotation
);
