import crypto from 'crypto';
import { QuotationStatus } from '@prisma/client';
import { env } from '../config/env';
import * as uploadRepository from '../repositories/upload.repository';
import * as orderRepository from '../repositories/order.repository';
import * as storageService from './storage.service';
import { createAutomaticQuotation } from './autoQuote.service';
import * as notificationService from './notification.service';
import { verifyDraftUploadSessionToken } from './upload.service';
import { parsePageRanges } from '../utils/pageRange';
import { generateOpaqueToken, sha256Hex } from '../utils/crypto';
import { AppError, createBadRequestError, createNotFoundError } from '../utils/errors';
import type { CreateOrderInput } from '../schemas/order.schema';

function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PF-${y}${m}${d}-${rand}`;
}

export async function submitCustomerOrder(input: CreateOrderInput) {
  const session = verifyDraftUploadSessionToken(input.draftSessionToken);
  const shop = await uploadRepository.findShopUploadConfigBySlug(env.SHOP_SLUG);
  if (!shop || shop.id !== session.shopId) {
    throw new AppError(503, 'SHOP_NOT_CONFIGURED', 'Shop configuration not found.');
  }

  if (input.documents.length > shop.maxFilesPerOrder) {
    throw createBadRequestError(
      `Maximum of ${shop.maxFilesPerOrder} documents allowed per order.`,
      undefined,
      'MAX_FILES_EXCEEDED'
    );
  }

  const docIds = input.documents.map((d) => d.documentId);
  const uniqueDocIds = new Set(docIds);
  if (uniqueDocIds.size !== docIds.length) {
    throw createBadRequestError('Duplicate document IDs in order submission.');
  }

  const draftDocs = await orderRepository.findDraftDocumentsByIds(
    shop.id,
    session.draftSessionId,
    docIds
  );

  if (draftDocs.length !== docIds.length) {
    throw createBadRequestError(
      'One or more uploaded documents are missing, expired, or already submitted.',
      undefined,
      'INVALID_DRAFT_DOCUMENTS'
    );
  }

  const draftDocMap = new Map(draftDocs.map((d) => [d.id, d]));
  const activeBindings = new Set(shop.bindingOptions.map((b) => b.code.toUpperCase()));
  const activePaperSizes = new Set(
    shop.pricingRules.length > 0
      ? shop.pricingRules.map((p) => p.paperSizeCode.toUpperCase())
      : ['A4', 'A3', 'LEGAL']
  );

  const orderId = crypto.randomUUID();
  let totalEstimatedPages = 0;
  const documentUpdates: orderRepository.CreateOrderDocumentUpdate[] = [];
  const storageMoves: Array<{ from: string; to: string }> = [];

  for (const item of input.documents) {
    const draftDoc = draftDocMap.get(item.documentId)!;

    if (item.printType === 'MIXED' && !shop.supportsMixedPrint) {
      throw createBadRequestError(
        'Mixed colour and B&W printing is not enabled for this shop.',
        undefined,
        'MIXED_PRINT_UNSUPPORTED'
      );
    }

    if (!activeBindings.has(item.bindingCode.toUpperCase())) {
      throw createBadRequestError(
        `Unsupported binding option "${item.bindingCode}".`,
        undefined,
        'INVALID_BINDING_OPTION'
      );
    }

    if (!activePaperSizes.has(item.paperSizeCode.toUpperCase())) {
      throw createBadRequestError(
        `Unsupported paper size "${item.paperSizeCode}".`,
        undefined,
        'INVALID_PAPER_SIZE'
      );
    }

    let selectedPageCount = draftDoc.actualPageCount;
    let normalizedRanges: string | null = null;

    if (item.pageSelectionType === 'CUSTOM') {
      const parsed = parsePageRanges(item.pageRanges ?? '', draftDoc.actualPageCount);
      selectedPageCount = parsed.totalSelectedPages;
      normalizedRanges = parsed.normalized;
    }

    let normalizedColourRanges: string | null = null;
    if (
      item.printType === 'MIXED' &&
      item.colourPageRanges &&
      item.colourPageRanges.trim().length > 0
    ) {
      const parsedColour = parsePageRanges(item.colourPageRanges, draftDoc.actualPageCount);
      normalizedColourRanges = parsedColour.normalized;
    }

    totalEstimatedPages += selectedPageCount * item.copies;

    const finalPath = storageService.buildOrderPath(shop.id, orderId, draftDoc.id);
    storageMoves.push({ from: draftDoc.storagePath, to: finalPath });

    documentUpdates.push({
      documentId: draftDoc.id,
      finalStoragePath: finalPath,
      printSide: item.printSide,
      printType: item.printType,
      paperSizeCode: item.paperSizeCode,
      bindingCode: item.bindingCode,
      copies: item.copies,
      pageSelectionType: item.pageSelectionType,
      pageRanges: normalizedRanges,
      colourPageRanges: normalizedColourRanges,
      selectedPageCount,
      documentNotes: item.documentNotes?.trim() || null,
    });
  }

  // Promote files in private Supabase Storage before finalizing DB commit; roll back on error
  const movedPaths: Array<{ from: string; to: string }> = [];
  try {
    for (const move of storageMoves) {
      await storageService.moveObject(move.from, move.to);
      movedPaths.push(move);
    }

    const rawTrackingToken = generateOpaqueToken(32);
    const trackingTokenHash = sha256Hex(rawTrackingToken);
    const orderNumber = generateOrderNumber();

    const createdOrder = await orderRepository.createOrderAtomic({
      orderId,
      shopId: shop.id,
      orderNumber,
      trackingTokenHash,
      customer: input.customer,
      totalEstimatedPages,
      customerNotes: input.customerNotes?.trim() || null,
      sourceChannel: input.sourceChannel?.trim() || null,
      documents: documentUpdates,
    });

    const trackingUrl = `${env.APP_BASE_URL}/track/${rawTrackingToken}`;

    await notificationService
      .sendOrderEmailNotification({
        shopId: shop.id,
        orderId: createdOrder.id,
        recipientEmail: input.customer.email.toLowerCase(),
        templateKey: 'ORDER_RECEIVED',
        context: {
          shop: {
            name: shop.name,
            email: shop.email,
            phone: shop.phone,
            address: shop.address,
            businessHours: shop.businessHours,
            pickupInstructions: shop.pickupInstructions,
          },
          customerName: input.customer.fullName,
          orderNumber: createdOrder.orderNumber,
          trackingUrl,
          documentCount: documentUpdates.length,
          totalEstimatedPages: createdOrder.totalEstimatedPages,
        },
      })
      .catch(() => undefined);

    // If pricing fails, the order is kept and the owner quotes it manually
    const paymentRequired = await createAutomaticQuotation(shop.id, createdOrder.id).catch((e) => {
      console.error('[AutoQuote]', e);
      return false;
    });

    return {
      paymentRequired,
      orderId: createdOrder.id,
      orderNumber: createdOrder.orderNumber,
      trackingToken: rawTrackingToken,
      trackingUrl,
      orderStatus: createdOrder.orderStatus,
      paymentStatus: createdOrder.paymentStatus,
      totalEstimatedPages: createdOrder.totalEstimatedPages,
      createdAt: createdOrder.createdAt,
    };
  } catch (error) {
    // Best-effort revert of moved storage paths back to drafts/ if DB failed
    for (const moved of movedPaths) {
      await storageService.moveObject(moved.to, moved.from).catch(() => undefined);
    }
    throw error;
  }
}

export async function getTrackedOrder(rawToken: string) {
  const tokenHash = sha256Hex(rawToken.trim());
  const order = await orderRepository.findOrderByTrackingTokenHash(tokenHash);

  if (!order) {
    throw createNotFoundError(
      'Order not found. Please check your tracking link.',
      'ORDER_NOT_FOUND'
    );
  }

  const quote = order.activeQuotation;
  const visibleQuoteStatuses: QuotationStatus[] = [
    QuotationStatus.SENT,
    QuotationStatus.ACCEPTED,
    QuotationStatus.EXPIRED,
  ];

  const activeQuotation =
    quote && visibleQuoteStatuses.includes(quote.status)
      ? {
          id: quote.id,
          version: quote.version,
          status: quote.status,
          subtotalPaise: quote.subtotalPaise,
          discountPaise: quote.discountPaise,
          bindingTotalPaise: quote.bindingTotalPaise,
          extraChargesPaise: quote.extraChargesPaise,
          totalAmountPaise: quote.totalAmountPaise,
          adminAdjustmentNote: quote.adminAdjustmentNote,
          validUntil: quote.validUntil,
          sentAt: quote.sentAt,
          isExpired: quote.status === QuotationStatus.EXPIRED || quote.validUntil <= new Date(),
          lineItems: quote.lineItems,
        }
      : null;

  const canPay = Boolean(
    activeQuotation &&
      activeQuotation.status === QuotationStatus.SENT &&
      !activeQuotation.isExpired &&
      order.orderStatus === 'QUOTATION_SENT' &&
      order.paymentStatus !== 'PAID'
  );

  return {
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    totalEstimatedPages: order.totalEstimatedPages,
    customerNotes: order.customerNotes,
    cancellationReason: order.cancellationReason,
    createdAt: order.createdAt,
    completedAt: order.completedAt,
    customer: order.customer,
    shop: order.shop,
    documents: order.documents,
    activeQuotation,
    canPay,
    statusHistory: order.statusHistory,
  };
}
