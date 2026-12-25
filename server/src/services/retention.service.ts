import { OrderStatus, PaymentStatus, RetentionAction } from '@prisma/client';
import * as retentionRepository from '../repositories/retention.repository';
import * as storageService from './storage.service';
import { createNotFoundError } from '../utils/errors';

const ACTIVE_ORDER_STATUSES = new Set<OrderStatus>([
  OrderStatus.NEW,
  OrderStatus.UNDER_REVIEW,
  OrderStatus.QUOTATION_SENT,
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.READY_FOR_PICKUP,
]);

const DRAFT_ORPHAN_RETENTION_HOURS = 24;

export interface RetentionRunSummary {
  shopId: string;
  scanned: number;
  deleted: number;
  skippedNotExpired: number;
  skippedActiveOrder: number;
  skippedRetained: number;
  skippedDispute: number;
  failed: number;
}

export async function runDocumentRetentionForShop(
  shopId: string,
  now = new Date()
): Promise<RetentionRunSummary> {
  const shop = await retentionRepository.findShopRetentionSettings(shopId);
  if (!shop) {
    throw createNotFoundError('Shop configuration not found.', 'SHOP_NOT_CONFIGURED');
  }

  const candidates = await retentionRepository.findCandidateDocumentsForRetention(shopId);

  const summary: RetentionRunSummary = {
    shopId,
    scanned: candidates.length,
    deleted: 0,
    skippedNotExpired: 0,
    skippedActiveOrder: 0,
    skippedRetained: 0,
    skippedDispute: 0,
    failed: 0,
  };

  for (const doc of candidates) {
    // 1. Orphaned unsubmitted drafts older than 24h
    if (!doc.order) {
      const draftCutoff = new Date(
        now.getTime() - DRAFT_ORPHAN_RETENTION_HOURS * 60 * 60 * 1000
      );
      if (doc.createdAt > draftCutoff) {
        summary.skippedNotExpired++;
        continue;
      }

      try {
        await storageService.deleteObject(doc.storagePath);
        await retentionRepository.markDocumentDeletedAndLog({
          shopId,
          orderId: null,
          orderDocumentId: doc.id,
          storagePath: doc.storagePath,
          reason: `Unsubmitted draft expired after ${DRAFT_ORPHAN_RETENTION_HOURS}h`,
        });
        summary.deleted++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Storage delete failed';
        await retentionRepository.logRetentionEvent({
          shopId,
          orderId: null,
          orderDocumentId: doc.id,
          storagePath: doc.storagePath,
          action: RetentionAction.FAILED,
          reason: msg,
        });
        summary.failed++;
      }
      continue;
    }

    // 2. Never delete documents belonging to active orders
    if (ACTIVE_ORDER_STATUSES.has(doc.order.orderStatus)) {
      summary.skippedActiveOrder++;
      continue;
    }

    const retentionHours =
      doc.order.orderStatus === OrderStatus.COMPLETED
        ? shop.completedRetentionHours
        : shop.cancelledRetentionHours;

    const anchorTime =
      doc.order.orderStatus === OrderStatus.COMPLETED
        ? doc.order.completedAt ?? doc.order.updatedAt
        : doc.order.cancelledAt ?? doc.order.updatedAt;

    const cutoff = new Date(now.getTime() - retentionHours * 60 * 60 * 1000);
    if (anchorTime > cutoff) {
      summary.skippedNotExpired++;
      continue;
    }

    // 3. Respect admin indefinite retention hold
    if (doc.retainIndefinitely) {
      await retentionRepository.logRetentionEvent({
        shopId,
        orderId: doc.order.id,
        orderDocumentId: doc.id,
        storagePath: doc.storagePath,
        action: RetentionAction.SKIPPED_RETAINED,
        reason: 'Admin indefinite retention hold enabled',
      });
      summary.skippedRetained++;
      continue;
    }

    // 4. Never delete documents involved in a payment/refund dispute
    if (doc.order.paymentStatus === PaymentStatus.REFUND_PENDING) {
      await retentionRepository.logRetentionEvent({
        shopId,
        orderId: doc.order.id,
        orderDocumentId: doc.id,
        storagePath: doc.storagePath,
        action: RetentionAction.SKIPPED_ACTIVE_DISPUTE,
        reason: 'Order has an active refund/payment dispute (REFUND_PENDING)',
      });
      summary.skippedDispute++;
      continue;
    }

    // 5. Eligible for automatic erasure
    try {
      await storageService.deleteObject(doc.storagePath);
      await retentionRepository.markDocumentDeletedAndLog({
        shopId,
        orderId: doc.order.id,
        orderDocumentId: doc.id,
        storagePath: doc.storagePath,
        reason: `Auto-erased ${retentionHours}h after ${doc.order.orderStatus} (${doc.order.orderNumber})`,
      });
      summary.deleted++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Storage delete failed';
      await retentionRepository.logRetentionEvent({
        shopId,
        orderId: doc.order.id,
        orderDocumentId: doc.id,
        storagePath: doc.storagePath,
        action: RetentionAction.FAILED,
        reason: msg,
      });
      summary.failed++;
    }
  }

  return summary;
}

export async function runDocumentRetentionAllShops(now = new Date()) {
  const shops = await retentionRepository.findAllShopsRetentionSettings();
  const results: RetentionRunSummary[] = [];
  for (const shop of shops) {
    results.push(await runDocumentRetentionForShop(shop.id, now));
  }
  return results;
}
