import * as pricingRepository from '../repositories/pricing.repository';
import type {
  UpdateShopSettingsInput,
  UpsertBindingOptionsInput,
  UpsertBulkDiscountSlabsInput,
  UpsertPricingRulesInput,
} from '../schemas/pricing.schema';
import { createNotFoundError } from '../utils/errors';

export async function getAdminPricingConfig(shopId: string) {
  const config = await pricingRepository.getPricingConfiguration(shopId);
  if (!config.shop) {
    throw createNotFoundError('Shop configuration not found.');
  }

  return {
    shop: config.shop,
    pricingRules: config.pricingRules,
    bindingOptions: config.bindingOptions,
    bulkDiscountSlabs: config.bulkDiscountSlabs.map((slab) => ({
      ...slab,
      discountPercent: Number(slab.discountPercent),
    })),
  };
}

export async function updatePricingRules(
  shopId: string,
  adminUserId: string,
  input: UpsertPricingRulesInput,
  ipAddress?: string
) {
  return pricingRepository.replacePricingRules(shopId, adminUserId, input, ipAddress);
}

export async function updateBindingOptions(
  shopId: string,
  adminUserId: string,
  input: UpsertBindingOptionsInput,
  ipAddress?: string
) {
  return pricingRepository.replaceBindingOptions(shopId, adminUserId, input, ipAddress);
}

export async function updateBulkDiscountSlabs(
  shopId: string,
  adminUserId: string,
  input: UpsertBulkDiscountSlabsInput,
  ipAddress?: string
) {
  const slabs = await pricingRepository.replaceBulkDiscountSlabs(
    shopId,
    adminUserId,
    input,
    ipAddress
  );
  return slabs.map((slab) => ({
    ...slab,
    discountPercent: Number(slab.discountPercent),
  }));
}

export async function updateShopSettings(
  shopId: string,
  adminUserId: string,
  input: UpdateShopSettingsInput,
  ipAddress?: string
) {
  return pricingRepository.updateShopSettings(shopId, adminUserId, input, ipAddress);
}
