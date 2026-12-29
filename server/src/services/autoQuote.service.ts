import type { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import * as uploadRepository from '../repositories/upload.repository';
import * as orderRepository from '../repositories/order.repository';
import * as pricingRepository from '../repositories/pricing.repository';
import * as adminOrderRepository from '../repositories/adminOrder.repository';
import { verifyDraftUploadSessionToken } from './upload.service';
import { calculateSuggestedPricing, type PricingDocumentInput } from './pricingEngine';
import { parsePageRanges } from '../utils/pageRange';
import { createBadRequestError } from '../utils/errors';
import type { CreateOrderInput } from '../schemas/order.schema';

/** Prices documents using only the shop's own rate list. Client amounts are never read. */
async function priceDocuments(shopId: string, documents: PricingDocumentInput[]) {
  const config = await pricingRepository.getPricingConfiguration(shopId);
  const price = calculateSuggestedPricing({
    documents,
    pricingRules: config.pricingRules,
    bindingOptions: config.bindingOptions,
    bulkDiscountSlabs: config.bulkDiscountSlabs.map((s) => ({
      ...s,
      discountPercent: Number(s.discountPercent),
    })),
  });
  // Razorpay needs at least 100 paise; approval-only discounts need the owner
  const payable =
    price.isComplete &&
    !price.matchedDiscountSlab?.requiresAdminApproval &&
    price.suggestedTotalPaise >= 100;
  return { price, payable, validHours: config.shop?.defaultQuoteValidityHours ?? 72 };
}

/** Total shown on the review step, before the order is submitted. */
export async function estimateOrder(
  input: Pick<CreateOrderInput, 'draftSessionToken' | 'documents'>
) {
  const session = verifyDraftUploadSessionToken(input.draftSessionToken);
  const shop = await uploadRepository.findShopUploadConfigBySlug(env.SHOP_SLUG);
  if (!shop || shop.id !== session.shopId) throw createBadRequestError('Invalid upload session.');

  const drafts = await orderRepository.findDraftDocumentsByIds(
    shop.id,
    session.draftSessionId,
    input.documents.map((d) => d.documentId)
  );
  const byId = new Map(drafts.map((d) => [d.id, d]));

  const { price, payable } = await priceDocuments(
    shop.id,
    input.documents.map((item) => {
      const draft = byId.get(item.documentId);
      if (!draft) throw createBadRequestError('A document is missing or expired.');
      return {
        ...item,
        id: draft.id,
        originalFileName: draft.originalFileName,
        actualPageCount: draft.actualPageCount,
        selectedPageCount:
          item.pageSelectionType === 'CUSTOM'
            ? parsePageRanges(item.pageRanges ?? '', draft.actualPageCount).totalSelectedPages
            : draft.actualPageCount,
      };
    })
  );

  return {
    payable,
    totalAmountPaise: price.suggestedTotalPaise,
    printPaise: price.suggestedPrintSubtotalPaise,
    bindingPaise: price.suggestedBindingTotalPaise,
    discountPaise: price.suggestedDiscountPaise,
  };
}

/** Sends the quotation automatically. Returns false when the owner must price it manually. */
export async function createAutomaticQuotation(shopId: string, orderId: string) {
  const order = await adminOrderRepository.findOrderDetailById(shopId, orderId);
  const owner = await prisma.adminUser.findFirst({ where: { shopId } });
  if (!order || !owner) return false;

  const { price, payable, validHours } = await priceDocuments(shopId, order.documents);
  if (!payable) return false;

  await adminOrderRepository.createQuotationVersionAtomic({
    shopId,
    orderId,
    currentOrderStatus: order.orderStatus,
    createdByAdminId: owner.id,
    suggestedSubtotalPaise: price.suggestedPrintSubtotalPaise,
    subtotalPaise: price.suggestedPrintSubtotalPaise,
    discountPaise: price.suggestedDiscountPaise,
    bindingTotalPaise: price.suggestedBindingTotalPaise,
    extraChargesPaise: 0,
    totalAmountPaise: price.suggestedTotalPaise,
    pricingSnapshot: price.pricingSnapshot as unknown as Prisma.InputJsonValue,
    adminAdjustmentNote: 'Calculated automatically from the shop price list.',
    validUntil: new Date(Date.now() + validHours * 3600_000),
    sendImmediately: true,
    lineItems: price.lineItems.map((l) => ({
      orderDocumentId: l.orderDocumentId,
      description: l.description,
      pageCount: l.pageCount,
      copies: l.copies,
      unitPricePaise: l.unitPricePaise,
      bindingFeePaise: l.bindingFeePaise,
      lineTotalPaise: l.lineTotalPaise,
    })),
  });
  return true;
}
