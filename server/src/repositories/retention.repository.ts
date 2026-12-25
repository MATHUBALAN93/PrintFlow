import { DocumentStatus, OrderStatus, RetentionAction } from '@prisma/client';
import { prisma } from '../config/prisma';

export async function findAllShopsRetentionSettings() {
  return prisma.shop.findMany({
    select: {
      id: true,
      slug: true,
      completedRetentionHours: true,
      cancelledRetentionHours: true,
    },
  });
}

export async function findShopRetentionSettings(shopId: string) {
  return prisma.shop.findUnique({
    where: { id: shopId },
    select: {
      id: true,
      slug: true,
      completedRetentionHours: true,
      cancelledRetentionHours: true,
    },
  });
}

export async function findCandidateDocumentsForRetention(shopId: string) {
  return prisma.orderDocument.findMany({
    where: {
      shopId,
      status: { not: DocumentStatus.DELETED },
      OR: [
        { orderId: null },
        {
          order: {
            orderStatus: { in: [OrderStatus.COMPLETED, OrderStatus.CANCELLED] },
          },
        },
      ],
    },
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          orderStatus: true,
          paymentStatus: true,
          completedAt: true,
          cancelledAt: true,
          updatedAt: true,
        },
      },
    },
  });
}

export async function markDocumentDeletedAndLog(params: {
  shopId: string;
  orderId: string | null;
  orderDocumentId: string;
  storagePath: string;
  reason: string;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.orderDocument.update({
      where: { id: params.orderDocumentId },
      data: {
        status: DocumentStatus.DELETED,
        deletedAt: new Date(),
      },
    });

    await tx.documentRetentionLog.create({
      data: {
        shopId: params.shopId,
        orderId: params.orderId,
        orderDocumentId: params.orderDocumentId,
        storagePath: params.storagePath,
        action: RetentionAction.DELETED,
        reason: params.reason,
      },
    });
  });
}

export async function logRetentionEvent(params: {
  shopId: string;
  orderId: string | null;
  orderDocumentId: string;
  storagePath: string;
  action: RetentionAction;
  reason: string;
}) {
  return prisma.documentRetentionLog.create({
    data: {
      shopId: params.shopId,
      orderId: params.orderId,
      orderDocumentId: params.orderDocumentId,
      storagePath: params.storagePath,
      action: params.action,
      reason: params.reason,
    },
  });
}
