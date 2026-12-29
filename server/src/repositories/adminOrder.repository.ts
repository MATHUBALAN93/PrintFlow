import {
  DocumentStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  QuotationStatus,
  StatusActorType,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import type { AdminOrdersQuery } from '../schemas/adminOrder.schema';

export async function getDashboardSummary(shopId: string) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [
    totalToday,
    newCount,
    quotationsPending,
    paymentsPending,
    paidCount,
    processingCount,
    readyForPickupCount,
    completedCount,
    recentOrders,
  ] = await Promise.all([
    prisma.order.count({
      where: { shopId, createdAt: { gte: startOfToday } },
    }),
    prisma.order.count({
      where: { shopId, orderStatus: OrderStatus.NEW },
    }),
    prisma.order.count({
      where: {
        shopId,
        orderStatus: { in: [OrderStatus.NEW, OrderStatus.UNDER_REVIEW] },
      },
    }),
    prisma.order.count({
      where: {
        shopId,
        orderStatus: OrderStatus.QUOTATION_SENT,
        paymentStatus: { not: PaymentStatus.PAID },
      },
    }),
    prisma.order.count({
      where: { shopId, paymentStatus: PaymentStatus.PAID },
    }),
    prisma.order.count({
      where: { shopId, orderStatus: OrderStatus.PROCESSING },
    }),
    prisma.order.count({
      where: { shopId, orderStatus: OrderStatus.READY_FOR_PICKUP },
    }),
    prisma.order.count({
      where: { shopId, orderStatus: OrderStatus.COMPLETED },
    }),
    prisma.order.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
      take: 8,
      include: {
        customer: {
          select: { fullName: true, phone: true, email: true },
        },
        activeQuotation: {
          select: { id: true, version: true, totalAmountPaise: true, status: true },
        },
        _count: { select: { documents: true } },
      },
    }),
  ]);

  return {
    cards: {
      totalToday,
      newCount,
      quotationsPending,
      paymentsPending,
      paidCount,
      processingCount,
      readyForPickupCount,
      completedCount,
    },
    recentOrders,
  };
}

export async function listOrders(shopId: string, query: AdminOrdersQuery) {
  const where: Prisma.OrderWhereInput = { shopId };

  if (query.orderStatus) {
    where.orderStatus = query.orderStatus;
  }
  if (query.paymentStatus) {
    where.paymentStatus = query.paymentStatus;
  }
  if (query.fromDate || query.toDate) {
    where.createdAt = {};
    if (query.fromDate) {
      where.createdAt.gte = new Date(query.fromDate);
    }
    if (query.toDate) {
      const end = new Date(query.toDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }
  if (query.search) {
    where.OR = [
      { orderNumber: { contains: query.search, mode: 'insensitive' } },
      { customer: { fullName: { contains: query.search, mode: 'insensitive' } } },
      { customer: { phone: { contains: query.search, mode: 'insensitive' } } },
    ];
  }

  const skip = (query.page - 1) * query.limit;

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
      include: {
        customer: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        activeQuotation: {
          select: {
            id: true,
            version: true,
            status: true,
            totalAmountPaise: true,
          },
        },
        _count: { select: { documents: true } },
      },
    }),
  ]);

  return {
    orders,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function findOrderDetailById(shopId: string, orderId: string) {
  return prisma.order.findFirst({
    where: { id: orderId, shopId },
    include: {
      customer: true,
      shop: {
        select: {
          id: true,
          name: true,
          defaultQuoteValidityHours: true,
        },
      },
      documents: {
        orderBy: { createdAt: 'asc' },
      },
      activeQuotation: {
        include: {
          lineItems: { orderBy: { id: 'asc' } },
        },
      },
      quotations: {
        orderBy: { version: 'desc' },
        include: {
          lineItems: { orderBy: { id: 'asc' } },
          createdByAdmin: { select: { id: true, name: true, email: true } },
        },
      },
      payments: {
        orderBy: { createdAt: 'desc' },
      },
      statusHistory: {
        orderBy: { createdAt: 'asc' },
        include: {
          changedByAdmin: { select: { id: true, name: true, role: true } },
        },
      },
      notificationLogs: {
        orderBy: { createdAt: 'desc' },
      },
    },
  });
}

export async function updateOrderStatusAtomic(params: {
  shopId: string;
  orderId: string;
  fromStatus: OrderStatus;
  targetStatus: OrderStatus;
  adminUserId: string;
  reason?: string;
  applyUnpaidOverride: boolean;
  unpaidOverrideReason?: string;
  ipAddress?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.order.update({
      where: { id: params.orderId },
      data: {
        orderStatus: params.targetStatus,
        ...(params.targetStatus === OrderStatus.CANCELLED
          ? {
              cancellationReason: params.reason ?? null,
              cancelledAt: now,
            }
          : {}),
        ...(params.targetStatus === OrderStatus.COMPLETED
          ? { completedAt: now }
          : {}),
        ...(params.applyUnpaidOverride
          ? {
              unpaidPrintOverride: true,
              unpaidOverrideReason: params.unpaidOverrideReason ?? null,
            }
          : {}),
      },
    });

    // Cancelling a paid order puts its money into the refund queue
    if (params.targetStatus === OrderStatus.CANCELLED) {
      const paid = await tx.payment.updateMany({
        where: { orderId: params.orderId, status: PaymentStatus.PAID },
        data: {
          status: PaymentStatus.REFUND_PENDING,
          failureReason: 'Order cancelled after payment.',
        },
      });
      if (paid.count > 0) {
        await tx.order.update({
          where: { id: params.orderId },
          data: { paymentStatus: PaymentStatus.REFUND_PENDING },
        });
        updated.paymentStatus = PaymentStatus.REFUND_PENDING;
      }
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: params.orderId,
        fromStatus: params.fromStatus,
        toStatus: params.targetStatus,
        changedByType: StatusActorType.ADMIN,
        changedByAdminId: params.adminUserId,
        reason: params.reason ?? null,
      },
    });

    if (params.applyUnpaidOverride || params.targetStatus === OrderStatus.CANCELLED) {
      await tx.auditLog.create({
        data: {
          shopId: params.shopId,
          actorAdminId: params.adminUserId,
          action: params.applyUnpaidOverride ? 'UNPAID_PRINT_OVERRIDE' : 'ORDER_CANCELLED',
          entityType: 'Order',
          entityId: params.orderId,
          metadata: {
            fromStatus: params.fromStatus,
            targetStatus: params.targetStatus,
            reason: params.reason ?? null,
            unpaidOverrideReason: params.unpaidOverrideReason ?? null,
          } as Prisma.InputJsonValue,
          ipAddress: params.ipAddress,
        },
      });
    }

    return updated;
  });
}

export async function updateAdminNotes(params: {
  shopId: string;
  orderId: string;
  adminUserId: string;
  adminNotes: string | null;
  ipAddress?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: params.orderId },
      data: { adminNotes: params.adminNotes },
    });
    await tx.auditLog.create({
      data: {
        shopId: params.shopId,
        actorAdminId: params.adminUserId,
        action: 'ORDER_ADMIN_NOTES_UPDATED',
        entityType: 'Order',
        entityId: params.orderId,
        metadata: { hasNotes: Boolean(params.adminNotes) } as Prisma.InputJsonValue,
        ipAddress: params.ipAddress,
      },
    });
    return updated;
  });
}

export async function findOrderDocument(shopId: string, orderId: string, docId: string) {
  return prisma.orderDocument.findFirst({
    where: {
      id: docId,
      orderId,
      shopId,
    },
  });
}

export async function updateDocumentRetentionFlag(params: {
  shopId: string;
  orderId: string;
  docId: string;
  adminUserId: string;
  retainIndefinitely: boolean;
  ipAddress?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.orderDocument.update({
      where: { id: params.docId },
      data: {
        retainIndefinitely: params.retainIndefinitely,
        status: params.retainIndefinitely ? DocumentStatus.RETAINED : DocumentStatus.ATTACHED,
      },
    });

    await tx.auditLog.create({
      data: {
        shopId: params.shopId,
        actorAdminId: params.adminUserId,
        action: 'DOCUMENT_RETENTION_UPDATED',
        entityType: 'OrderDocument',
        entityId: params.docId,
        metadata: {
          orderId: params.orderId,
          retainIndefinitely: params.retainIndefinitely,
        } as Prisma.InputJsonValue,
        ipAddress: params.ipAddress,
      },
    });

    return updated;
  });
}

export async function recordDocumentDownloadAudit(params: {
  shopId: string;
  orderId: string;
  docId: string;
  adminUserId: string;
  ipAddress?: string;
}) {
  return prisma.auditLog.create({
    data: {
      shopId: params.shopId,
      actorAdminId: params.adminUserId,
      action: 'DOCUMENT_SIGNED_URL_ISSUED',
      entityType: 'OrderDocument',
      entityId: params.docId,
      metadata: { orderId: params.orderId } as Prisma.InputJsonValue,
      ipAddress: params.ipAddress,
    },
  });
}

export async function createQuotationVersionAtomic(params: {
  shopId: string;
  orderId: string;
  currentOrderStatus: OrderStatus;
  createdByAdminId: string;
  suggestedSubtotalPaise: number;
  subtotalPaise: number;
  discountPaise: number;
  bindingTotalPaise: number;
  extraChargesPaise: number;
  totalAmountPaise: number;
  pricingSnapshot: Prisma.InputJsonValue;
  adminAdjustmentNote: string | null;
  validUntil: Date;
  sendImmediately: boolean;
  lineItems: Array<{
    orderDocumentId: string | null;
    description: string;
    pageCount: number;
    copies: number;
    unitPricePaise: number;
    bindingFeePaise: number;
    lineTotalPaise: number;
  }>;
  ipAddress?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const latest = await tx.quotation.findFirst({
      where: { orderId: params.orderId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });

    const nextVersion = (latest?.version ?? 0) + 1;
    const now = new Date();

    // Never overwrite issued quotations; mark prior SENT versions as SUPERSEDED
    if (params.sendImmediately) {
      await tx.quotation.updateMany({
        where: {
          orderId: params.orderId,
          status: QuotationStatus.SENT,
        },
        data: {
          status: QuotationStatus.SUPERSEDED,
          supersededAt: now,
        },
      });
    }

    const createdQuotation = await tx.quotation.create({
      data: {
        shopId: params.shopId,
        orderId: params.orderId,
        version: nextVersion,
        status: params.sendImmediately ? QuotationStatus.SENT : QuotationStatus.DRAFT,
        suggestedSubtotalPaise: params.suggestedSubtotalPaise,
        subtotalPaise: params.subtotalPaise,
        discountPaise: params.discountPaise,
        bindingTotalPaise: params.bindingTotalPaise,
        extraChargesPaise: params.extraChargesPaise,
        totalAmountPaise: params.totalAmountPaise,
        pricingSnapshot: params.pricingSnapshot,
        adminAdjustmentNote: params.adminAdjustmentNote,
        validUntil: params.validUntil,
        createdByAdminId: params.createdByAdminId,
        sentAt: params.sendImmediately ? now : null,
        lineItems: {
          create: params.lineItems.map((item) => ({
            orderDocumentId: item.orderDocumentId,
            description: item.description,
            pageCount: item.pageCount,
            copies: item.copies,
            unitPricePaise: item.unitPricePaise,
            bindingFeePaise: item.bindingFeePaise,
            lineTotalPaise: item.lineTotalPaise,
          })),
        },
      },
      include: {
        lineItems: true,
      },
    });

    if (params.sendImmediately) {
      const canAdvanceToQuoted =
        params.currentOrderStatus === OrderStatus.NEW ||
        params.currentOrderStatus === OrderStatus.UNDER_REVIEW ||
        params.currentOrderStatus === OrderStatus.QUOTATION_SENT;

      if (canAdvanceToQuoted) {
        await tx.order.update({
          where: { id: params.orderId },
          data: {
            activeQuotationId: createdQuotation.id,
            orderStatus: OrderStatus.QUOTATION_SENT,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: params.orderId,
            fromStatus: params.currentOrderStatus,
            toStatus: OrderStatus.QUOTATION_SENT,
            changedByType: StatusActorType.ADMIN,
            changedByAdminId: params.createdByAdminId,
            reason: `Quotation v${nextVersion} sent to customer`,
          },
        });
      } else {
        await tx.order.update({
          where: { id: params.orderId },
          data: { activeQuotationId: createdQuotation.id },
        });
      }
    }

    await tx.auditLog.create({
      data: {
        shopId: params.shopId,
        actorAdminId: params.createdByAdminId,
        action: params.sendImmediately ? 'QUOTATION_SENT' : 'QUOTATION_DRAFT_CREATED',
        entityType: 'Quotation',
        entityId: createdQuotation.id,
        metadata: {
          orderId: params.orderId,
          version: nextVersion,
          totalAmountPaise: params.totalAmountPaise,
        } as Prisma.InputJsonValue,
        ipAddress: params.ipAddress,
      },
    });

    return createdQuotation;
  });
}
