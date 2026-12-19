import { env } from '../config/env';
import * as shopRepository from '../repositories/shop.repository';
import { AppError } from '../utils/errors';

export async function getPublicShopConfig() {
  const shop = await shopRepository.findShopBySlug(env.SHOP_SLUG);
  if (!shop) {
    throw new AppError(
      404,
      'SHOP_NOT_CONFIGURED',
      'Shop configuration has not been initialized yet.'
    );
  }

  return {
    name: shop.name,
    email: shop.email,
    phone: shop.phone,
    address: shop.address,
    businessHours: shop.businessHours,
    pickupInstructions: shop.pickupInstructions,
    supportsMixedPrint: shop.supportsMixedPrint,
    maxFileSizeMb: shop.maxFileSizeMb,
    maxFilesPerOrder: shop.maxFilesPerOrder,
    paperSizes:
      shop.pricingRules.length > 0
        ? shop.pricingRules.map((rule) => ({
            code: rule.paperSizeCode,
            label: rule.paperSizeLabel,
          }))
        : [
            { code: 'A4', label: 'A4' },
            { code: 'A3', label: 'A3' },
            { code: 'LEGAL', label: 'Legal' },
          ],
    bindingOptions:
      shop.bindingOptions.length > 0
        ? shop.bindingOptions
        : [{ code: 'NONE', label: 'No Binding' }],
  };
}
