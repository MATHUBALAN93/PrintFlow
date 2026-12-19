import type { NextFunction, Request, Response } from 'express';
import * as pricingService from '../services/pricing.service';
import type {
  UpdateShopSettingsInput,
  UpsertBindingOptionsInput,
  UpsertBulkDiscountSlabsInput,
  UpsertPricingRulesInput,
} from '../schemas/pricing.schema';

export async function getPricingConfig(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await pricingService.getAdminPricingConfig(req.admin!.shopId);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function upsertPricingRules(req: Request, res: Response, next: NextFunction) {
  try {
    const rules = await pricingService.updatePricingRules(
      req.admin!.shopId,
      req.admin!.adminUserId,
      req.body as UpsertPricingRulesInput,
      req.ip
    );
    res.status(200).json({ success: true, data: { pricingRules: rules } });
  } catch (error) {
    next(error);
  }
}

export async function upsertBindingOptions(req: Request, res: Response, next: NextFunction) {
  try {
    const options = await pricingService.updateBindingOptions(
      req.admin!.shopId,
      req.admin!.adminUserId,
      req.body as UpsertBindingOptionsInput,
      req.ip
    );
    res.status(200).json({ success: true, data: { bindingOptions: options } });
  } catch (error) {
    next(error);
  }
}

export async function upsertBulkDiscountSlabs(req: Request, res: Response, next: NextFunction) {
  try {
    const slabs = await pricingService.updateBulkDiscountSlabs(
      req.admin!.shopId,
      req.admin!.adminUserId,
      req.body as UpsertBulkDiscountSlabsInput,
      req.ip
    );
    res.status(200).json({ success: true, data: { bulkDiscountSlabs: slabs } });
  } catch (error) {
    next(error);
  }
}

export async function updateShopSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const shop = await pricingService.updateShopSettings(
      req.admin!.shopId,
      req.admin!.adminUserId,
      req.body as UpdateShopSettingsInput,
      req.ip
    );
    res.status(200).json({ success: true, data: { shop } });
  } catch (error) {
    next(error);
  }
}
