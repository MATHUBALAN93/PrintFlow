import { DocumentStatus, OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import * as adminOrderRepository from '../repositories/adminOrder.repository';
import * as pricingRepository from '../repositories/pricing.repository';
import * as storageService from './storage.service';
import * as notificationService from './notification.service';
import { calculateSuggestedPricing } from './pricingEngine';
import { validateAdminStatusTransition } from '../utils/orderStateMachine';
import { createBadRequestError, createNotFoundError } from '../utils/errors';
import type { AuthenticatedAdmin } from '../types/express';
import type {
  AdminOrdersQuery,
  CreateQuotationInput,
  UpdateOrderStatusInput,
} from '../schemas/adminOrder.schema';

function serializeBigInts<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? Number(v) : v))
  ) as T;
}

export async function getDashboardSummary(shopId: string) {
  return adminOrderRepository.getDashboardSummary(shopId);
}

export async function listOrders(shopId: string, query: AdminOrdersQuery) {
  return adminOrderRepository.listOrders(shopId, query);
}

export async function getOrderDetail(shopId: string, orderId: string) {
  const order = await adminOrderRepository.findOrderDetailById(shopId, orderId);
  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }
  return serializeBigInts(order);
}

export async function updateOrderStatus(
  shopId: string,
  orderId: string,
  admin: AuthenticatedAdmin,
  input: UpdateOrderStatusInput,
  ipAddress?: string
) {
  const order = await adminOrderRepository.findOrderDetailById(shopId, orderId);
  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }

  validateAdminStatusTransition({
    currentOrderStatus: order.orderStatus,
    currentPaymentStatus: order.paymentStatus,
    targetStatus: input.targetStatus,
    actorRole: admin.role,
    allowUnpaidOverride: input.allowUnpaidOverride ?? false,
    unpaidOverrideReason: input.unpaidOverrideReason,
    cancellationReason: input.reason,
    alreadyHasUnpaidOverride: order.unpaidPrintOverride,
  });

  const applyUnpaidOverride = Boolean(
    input.allowUnpaidOverride &&
      order.paymentStatus !== PaymentStatus.PAID &&
      !order.unpaidPrintOverride
  );

  const updatedOrder = await adminOrderRepository.updateOrderStatusAtomic({
    shopId,
    orderId,
    fromStatus: order.orderStatus,
    targetStatus: input.targetStatus,
    adminUserId: admin.adminUserId,
    reason: input.reason,
    applyUnpaidOverride,
    unpaidOverrideReason: input.unpaidOverrideReason,
    ipAddress,
  });

  const statusTemplateMap: Partial<
    Record<
      OrderStatus,
      | 'ORDER_ACCEPTED_UNDER_PROCESS'
      | 'PRINTING_STARTED'
      | 'ORDER_READY_FOR_PICKUP'
      | 'ORDER_CANCELLED'
    >
  > = {
    [OrderStatus.UNDER_REVIEW]: 'ORDER_ACCEPTED_UNDER_PROCESS',
    [OrderStatus.CONFIRMED]: 'ORDER_ACCEPTED_UNDER_PROCESS',
    [OrderStatus.PROCESSING]: 'PRINTING_STARTED',
    [OrderStatus.READY_FOR_PICKUP]: 'ORDER_READY_FOR_PICKUP',
    [OrderStatus.CANCELLED]: 'ORDER_CANCELLED',
  };

  const templateKey = statusTemplateMap[input.targetStatus];
  if (templateKey) {
    await notificationService
      .sendNotificationByOrderId({
        orderId,
        templateKey,
        overrides:
          input.targetStatus === OrderStatus.CANCELLED
            ? { cancellationReason: input.reason }
            : undefined,
      })
      .catch(() => undefined);
  }

  return updatedOrder;
}

export async function updateAdminNotes(
  shopId: string,
  orderId: string,
  adminUserId: string,
  adminNotes: string | null,
  ipAddress?: string
) {
  const order = await adminOrderRepository.findOrderDetailById(shopId, orderId);
  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }
  return adminOrderRepository.updateAdminNotes({
    shopId,
    orderId,
    adminUserId,
    adminNotes,
    ipAddress,
  });
}

export async function getAuthorizedDocumentSignedUrl(
  shopId: string,
  orderId: string,
  docId: string,
  adminUserId: string,
  ipAddress?: string
) {
  const doc = await adminOrderRepository.findOrderDocument(shopId, orderId, docId);
  if (!doc) {
    throw createNotFoundError('Document not found for this order.', 'DOCUMENT_NOT_FOUND');
  }

  if (doc.status === DocumentStatus.DELETED) {
    throw createBadRequestError(
      'This document has already been erased under the retention policy.',
      undefined,
      'DOCUMENT_DELETED'
    );
  }

  const signedUrl = await storageService.createSignedDownloadUrl(doc.storagePath, 600);

  await adminOrderRepository.recordDocumentDownloadAudit({
    shopId,
    orderId,
    docId,
    adminUserId,
    ipAddress,
  });

  return {
    signedUrl,
    expiresInSeconds: 600,
    fileName: doc.originalFileName,
  };
}

export async function toggleDocumentRetention(
  shopId: string,
  orderId: string,
  docId: string,
  adminUserId: string,
  retainIndefinitely: boolean,
  ipAddress?: string
) {
  const doc = await adminOrderRepository.findOrderDocument(shopId, orderId, docId);
  if (!doc) {
    throw createNotFoundError('Document not found for this order.', 'DOCUMENT_NOT_FOUND');
  }
  if (doc.status === DocumentStatus.DELETED) {
    throw createBadRequestError('Cannot retain an already-deleted document.');
  }

  const updated = await adminOrderRepository.updateDocumentRetentionFlag({
    shopId,
    orderId,
    docId,
    adminUserId,
    retainIndefinitely,
    ipAddress,
  });

  return serializeBigInts(updated);
}

export async function suggestQuotationForOrder(shopId: string, orderId: string) {
  const [order, pricingConfig] = await Promise.all([
    adminOrderRepository.findOrderDetailById(shopId, orderId),
    pricingRepository.getPricingConfiguration(shopId),
  ]);

  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }

  const suggestion = calculateSuggestedPricing({
    documents: order.documents.map((doc) => ({
      id: doc.id,
      originalFileName: doc.originalFileName,
      actualPageCount: doc.actualPageCount,
      selectedPageCount: doc.selectedPageCount,
      pageSelectionType: doc.pageSelectionType,
      pageRanges: doc.pageRanges,
      printSide: doc.printSide,
      printType: doc.printType,
      colourPageRanges: doc.colourPageRanges,
      paperSizeCode: doc.paperSizeCode,
      bindingCode: doc.bindingCode,
      copies: doc.copies,
    })),
    pricingRules: pricingConfig.pricingRules,
    bindingOptions: pricingConfig.bindingOptions,
    bulkDiscountSlabs: pricingConfig.bulkDiscountSlabs.map((slab) => ({
      ...slab,
      discountPercent: Number(slab.discountPercent),
    })),
  });

  return suggestion;
}

export async function createQuotationForOrder(
  shopId: string,
  orderId: string,
  adminUserId: string,
  input: CreateQuotationInput,
  ipAddress?: string
) {
  const [order, pricingConfig] = await Promise.all([
    adminOrderRepository.findOrderDetailById(shopId, orderId),
    pricingRepository.getPricingConfiguration(shopId),
  ]);

  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }

  if (
    order.orderStatus === OrderStatus.CANCELLED ||
    order.orderStatus === OrderStatus.COMPLETED
  ) {
    throw createBadRequestError(
      `Cannot create a quotation for a ${order.orderStatus} order.`,
      undefined,
      'ORDER_NOT_QUOTABLE'
    );
  }

  if (order.paymentStatus === PaymentStatus.PAID) {
    throw createBadRequestError(
      'Cannot issue a new quotation after payment has already been completed.',
      undefined,
      'ORDER_ALREADY_PAID'
    );
  }

  const suggestion = calculateSuggestedPricing({
    documents: order.documents.map((doc) => ({
      id: doc.id,
      originalFileName: doc.originalFileName,
      actualPageCount: doc.actualPageCount,
      selectedPageCount: doc.selectedPageCount,
      pageSelectionType: doc.pageSelectionType,
      pageRanges: doc.pageRanges,
      printSide: doc.printSide,
      printType: doc.printType,
      colourPageRanges: doc.colourPageRanges,
      paperSizeCode: doc.paperSizeCode,
      bindingCode: doc.bindingCode,
      copies: doc.copies,
    })),
    pricingRules: pricingConfig.pricingRules,
    bindingOptions: pricingConfig.bindingOptions,
    bulkDiscountSlabs: pricingConfig.bulkDiscountSlabs.map((slab) => ({
      ...slab,
      discountPercent: Number(slab.discountPercent),
    })),
  });

  let subtotalPaise = 0;
  let bindingTotalPaise = 0;

  const computedLineItems = input.lineItems.map((item) => {
    const printTotal = item.pageCount * item.copies * item.unitPricePaise;
    const lineTotal = printTotal + item.bindingFeePaise;
    subtotalPaise += printTotal;
    bindingTotalPaise += item.bindingFeePaise;
    return {
      orderDocumentId: item.orderDocumentId ?? null,
      description: item.description,
      pageCount: item.pageCount,
      copies: item.copies,
      unitPricePaise: item.unitPricePaise,
      bindingFeePaise: item.bindingFeePaise,
      lineTotalPaise: lineTotal,
    };
  });

  const grossTotal = subtotalPaise + bindingTotalPaise + input.extraChargesPaise;
  if (input.discountPaise > grossTotal) {
    throw createBadRequestError(
      'Discount cannot exceed the total charges.',
      undefined,
      'INVALID_DISCOUNT'
    );
  }

  const totalAmountPaise = grossTotal - input.discountPaise;
  if (input.sendImmediately && totalAmountPaise <= 0) {
    throw createBadRequestError(
      'Total quotation amount must be greater than ₹0 before sending to customer.',
      undefined,
      'INVALID_QUOTATION_TOTAL'
    );
  }

  const validHours =
    input.validHours ?? order.shop.defaultQuoteValidityHours ?? 72;
  const validUntil = new Date(Date.now() + validHours * 60 * 60 * 1000);

  const createdQuotation = await adminOrderRepository.createQuotationVersionAtomic({
    shopId,
    orderId,
    currentOrderStatus: order.orderStatus,
    createdByAdminId: adminUserId,
    suggestedSubtotalPaise: suggestion.suggestedPrintSubtotalPaise,
    subtotalPaise,
    discountPaise: input.discountPaise,
    bindingTotalPaise,
    extraChargesPaise: input.extraChargesPaise,
    totalAmountPaise,
    pricingSnapshot: suggestion.pricingSnapshot as unknown as Prisma.InputJsonValue,
    adminAdjustmentNote: input.adminAdjustmentNote ?? null,
    validUntil,
    sendImmediately: input.sendImmediately,
    lineItems: computedLineItems,
    ipAddress,
  });

  if (input.sendImmediately) {
    await notificationService
      .sendNotificationByOrderId({
        orderId,
        templateKey: 'QUOTATION_GENERATED',
        overrides: {
          quotationVersion: createdQuotation.version,
          totalAmountPaise: createdQuotation.totalAmountPaise,
          validUntil: createdQuotation.validUntil,
        },
      })
      .catch(() => undefined);
  }

  return createdQuotation;
}
