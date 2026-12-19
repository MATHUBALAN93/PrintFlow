import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type {
  UpsertPricingRulesInput,
  UpsertBindingOptionsInput,
  UpsertBulkDiscountSlabsInput,
  UpdateShopSettingsInput,
} from '../schemas/pricing.schema';

export async function getPricingConfiguration(shopId: string) {
  const [shop, pricingRules, bindingOptions, bulkDiscountSlabs] = await Promise.all([
    prisma.shop.findUnique({ where: { id: shopId } }),
    prisma.pricingRule.findMany({
      where: { shopId },
      orderBy: [{ paperSizeCode: 'asc' }, { printType: 'asc' }, { printSide: 'asc' }, { minPages: 'asc' }],
    }),
    prisma.bindingOption.findMany({
      where: { shopId },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
    prisma.bulkDiscountSlab.findMany({
      where: { shopId },
      orderBy: [{ minTotalPages: 'asc' }],
    }),
  ]);

  return {
    shop,
    pricingRules,
    bindingOptions,
    bulkDiscountSlabs,
  };
}

export async function replacePricingRules(
  shopId: string,
  adminUserId: string,
  input: UpsertPricingRulesInput,
  ipAddress?: string
) {
  return prisma.$transaction(async (tx) => {
    await tx.pricingRule.deleteMany({ where: { shopId } });
    await tx.pricingRule.createMany({
      data: input.rules.map((rule) => ({
        shopId,
        paperSizeCode: rule.paperSizeCode,
        paperSizeLabel: rule.paperSizeLabel,
        printType: rule.printType,
        printSide: rule.printSide,
        pricePerPagePaise: rule.pricePerPagePaise,
        minPages: rule.minPages,
        maxPages: rule.maxPages ?? null,
        isActive: rule.isActive,
      })),
    });

    await tx.auditLog.create({
      data: {
        shopId,
        actorAdminId: adminUserId,
        action: 'PRICING_RULES_UPDATED',
        entityType: 'PricingRule',
        entityId: shopId,
        metadata: { count: input.rules.length } as Prisma.InputJsonValue,
        ipAddress,
      },
    });

    return tx.pricingRule.findMany({
      where: { shopId },
      orderBy: [{ paperSizeCode: 'asc' }, { printType: 'asc' }, { printSide: 'asc' }, { minPages: 'asc' }],
    });
  });
}

export async function replaceBindingOptions(
  shopId: string,
  adminUserId: string,
  input: UpsertBindingOptionsInput,
  ipAddress?: string
) {
  return prisma.$transaction(async (tx) => {
    await tx.bindingOption.deleteMany({ where: { shopId } });
    await tx.bindingOption.createMany({
      data: input.options.map((opt) => ({
        shopId,
        code: opt.code,
        label: opt.label,
        pricePerCopyPaise: opt.pricePerCopyPaise,
        isActive: opt.isActive,
        sortOrder: opt.sortOrder,
      })),
    });

    await tx.auditLog.create({
      data: {
        shopId,
        actorAdminId: adminUserId,
        action: 'BINDING_OPTIONS_UPDATED',
        entityType: 'BindingOption',
        entityId: shopId,
        metadata: { count: input.options.length } as Prisma.InputJsonValue,
        ipAddress,
      },
    });

    return tx.bindingOption.findMany({
      where: { shopId },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
  });
}

export async function replaceBulkDiscountSlabs(
  shopId: string,
  adminUserId: string,
  input: UpsertBulkDiscountSlabsInput,
  ipAddress?: string
) {
  return prisma.$transaction(async (tx) => {
    await tx.bulkDiscountSlab.deleteMany({ where: { shopId } });
    if (input.slabs.length > 0) {
      await tx.bulkDiscountSlab.createMany({
        data: input.slabs.map((slab) => ({
          shopId,
          name: slab.name,
          minTotalPages: slab.minTotalPages,
          maxTotalPages: slab.maxTotalPages ?? null,
          discountPercent: new Prisma.Decimal(slab.discountPercent.toFixed(2)),
          requiresAdminApproval: slab.requiresAdminApproval,
          isActive: slab.isActive,
        })),
      });
    }

    await tx.auditLog.create({
      data: {
        shopId,
        actorAdminId: adminUserId,
        action: 'DISCOUNT_SLABS_UPDATED',
        entityType: 'BulkDiscountSlab',
        entityId: shopId,
        metadata: { count: input.slabs.length } as Prisma.InputJsonValue,
        ipAddress,
      },
    });

    return tx.bulkDiscountSlab.findMany({
      where: { shopId },
      orderBy: [{ minTotalPages: 'asc' }],
    });
  });
}

export async function updateShopSettings(
  shopId: string,
  adminUserId: string,
  input: UpdateShopSettingsInput,
  ipAddress?: string
) {
  return prisma.$transaction(async (tx) => {
    const updatedShop = await tx.shop.update({
      where: { id: shopId },
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone,
        address: input.address,
        businessHours: input.businessHours,
        pickupInstructions: input.pickupInstructions,
        supportsMixedPrint: input.supportsMixedPrint,
        maxFileSizeMb: input.maxFileSizeMb,
        maxFilesPerOrder: input.maxFilesPerOrder,
        completedRetentionHours: input.completedRetentionHours,
        cancelledRetentionHours: input.cancelledRetentionHours,
        defaultQuoteValidityHours: input.defaultQuoteValidityHours,
      },
    });

    await tx.auditLog.create({
      data: {
        shopId,
        actorAdminId: adminUserId,
        action: 'SHOP_SETTINGS_UPDATED',
        entityType: 'Shop',
        entityId: shopId,
        metadata: {
          supportsMixedPrint: input.supportsMixedPrint,
          completedRetentionHours: input.completedRetentionHours,
          cancelledRetentionHours: input.cancelledRetentionHours,
        } as Prisma.InputJsonValue,
        ipAddress,
      },
    });

    return updatedShop;
  });
}
