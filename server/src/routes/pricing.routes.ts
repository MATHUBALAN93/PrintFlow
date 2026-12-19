import { Router } from 'express';
import { AdminRole } from '@prisma/client';
import * as pricingController from '../controllers/pricing.controller';
import { authenticateAdmin, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  updateShopSettingsSchema,
  upsertBindingOptionsSchema,
  upsertBulkDiscountSlabsSchema,
  upsertPricingRulesSchema,
} from '../schemas/pricing.schema';

export const pricingRouter = Router();

pricingRouter.use('/admin/pricing', authenticateAdmin);
pricingRouter.use('/admin/shop', authenticateAdmin);

pricingRouter.get('/admin/pricing', pricingController.getPricingConfig);

pricingRouter.put(
  '/admin/pricing/rules',
  requireRole(AdminRole.OWNER),
  validate({ body: upsertPricingRulesSchema }),
  pricingController.upsertPricingRules
);

pricingRouter.put(
  '/admin/pricing/bindings',
  requireRole(AdminRole.OWNER),
  validate({ body: upsertBindingOptionsSchema }),
  pricingController.upsertBindingOptions
);

pricingRouter.put(
  '/admin/pricing/discounts',
  requireRole(AdminRole.OWNER),
  validate({ body: upsertBulkDiscountSlabsSchema }),
  pricingController.upsertBulkDiscountSlabs
);

pricingRouter.patch(
  '/admin/shop/settings',
  requireRole(AdminRole.OWNER),
  validate({ body: updateShopSettingsSchema }),
  pricingController.updateShopSettings
);
