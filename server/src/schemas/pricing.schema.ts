import { z } from 'zod';

export const pricingRuleInputSchema = z
  .object({
    paperSizeCode: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .transform((v) => v.toUpperCase()),
    paperSizeLabel: z.string().trim().min(1).max(80),
    printType: z.enum(['BLACK_AND_WHITE', 'COLOUR']),
    printSide: z.enum(['SINGLE_SIDED', 'DOUBLE_SIDED']),
    pricePerPagePaise: z.number().int().min(0, 'Price cannot be negative').max(10_000_000),
    minPages: z.number().int().min(1).default(1),
    maxPages: z.number().int().min(1).nullable().optional().default(null),
    isActive: z.boolean().default(true),
  })
  .refine((data) => data.maxPages === null || data.maxPages >= data.minPages, {
    message: 'maxPages must be greater than or equal to minPages',
    path: ['maxPages'],
  });

export const upsertPricingRulesSchema = z.object({
  rules: z.array(pricingRuleInputSchema).min(1, 'At least one pricing rule is required'),
});

export const bindingOptionInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .transform((v) => v.toUpperCase()),
  label: z.string().trim().min(1).max(100),
  pricePerCopyPaise: z.number().int().min(0, 'Price cannot be negative').max(10_000_000),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

export const upsertBindingOptionsSchema = z.object({
  options: z.array(bindingOptionInputSchema).min(1, 'At least one binding option is required'),
});

export const bulkDiscountSlabInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    minTotalPages: z.number().int().min(1),
    maxTotalPages: z.number().int().min(1).nullable().optional().default(null),
    discountPercent: z.number().min(0).max(100),
    requiresAdminApproval: z.boolean().default(true),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) => data.maxTotalPages === null || data.maxTotalPages >= data.minTotalPages,
    {
      message: 'maxTotalPages must be greater than or equal to minTotalPages',
      path: ['maxTotalPages'],
    }
  );

export const upsertBulkDiscountSlabsSchema = z.object({
  slabs: z.array(bulkDiscountSlabInputSchema),
});

export const updateShopSettingsSchema = z.object({
  name: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(7).max(30),
  address: z.string().trim().min(3).max(500),
  businessHours: z.string().trim().min(3).max(500),
  pickupInstructions: z.string().trim().min(3).max(1000),
  supportsMixedPrint: z.boolean(),
  maxFileSizeMb: z.number().int().min(1).max(500),
  maxFilesPerOrder: z.number().int().min(1).max(50),
  completedRetentionHours: z.number().int().min(1).max(720),
  cancelledRetentionHours: z.number().int().min(1).max(720),
  defaultQuoteValidityHours: z.number().int().min(1).max(720),
});

export type UpsertPricingRulesInput = z.infer<typeof upsertPricingRulesSchema>;
export type UpsertBindingOptionsInput = z.infer<typeof upsertBindingOptionsSchema>;
export type UpsertBulkDiscountSlabsInput = z.infer<typeof upsertBulkDiscountSlabsSchema>;
export type UpdateShopSettingsInput = z.infer<typeof updateShopSettingsSchema>;
