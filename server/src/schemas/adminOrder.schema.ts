import { z } from 'zod';
import { OrderStatus, PaymentStatus } from '@prisma/client';

export const adminOrdersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  orderStatus: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const orderIdParamSchema = z.object({
  id: z.string().guid('Invalid order ID'),
});

export const orderDocumentParamsSchema = z.object({
  id: z.string().guid('Invalid order ID'),
  docId: z.string().guid('Invalid document ID'),
});

export const updateOrderStatusSchema = z
  .object({
    targetStatus: z.nativeEnum(OrderStatus),
    reason: z.string().trim().max(1000).optional(),
    allowUnpaidOverride: z.boolean().optional().default(false),
    unpaidOverrideReason: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) =>
      data.targetStatus !== OrderStatus.CANCELLED ||
      (typeof data.reason === 'string' && data.reason.trim().length > 0),
    {
      message: 'A cancellation reason is required when cancelling an order.',
      path: ['reason'],
    }
  )
  .refine(
    (data) =>
      !data.allowUnpaidOverride ||
      (typeof data.unpaidOverrideReason === 'string' &&
        data.unpaidOverrideReason.trim().length > 0),
    {
      message: 'An override reason is required when printing an unpaid order.',
      path: ['unpaidOverrideReason'],
    }
  );

export const updateAdminNotesSchema = z.object({
  adminNotes: z.string().trim().max(2000).nullable(),
});

export const toggleDocumentRetentionSchema = z.object({
  retainIndefinitely: z.boolean(),
});

export const quotationLineItemInputSchema = z.object({
  orderDocumentId: z.string().guid().nullable().optional().default(null),
  description: z.string().trim().min(1).max(255),
  pageCount: z.number().int().min(1),
  copies: z.number().int().min(1),
  unitPricePaise: z.number().int().min(0),
  bindingFeePaise: z.number().int().min(0).default(0),
});

export const createQuotationSchema = z.object({
  lineItems: z.array(quotationLineItemInputSchema).min(1, 'At least one line item is required'),
  discountPaise: z.number().int().min(0).default(0),
  extraChargesPaise: z.number().int().min(0).default(0),
  adminAdjustmentNote: z.string().trim().max(1500).nullable().optional().default(null),
  validHours: z.number().int().min(1).max(720).optional(),
  sendImmediately: z.boolean().default(true),
});

export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
