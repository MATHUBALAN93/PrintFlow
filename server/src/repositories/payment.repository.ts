import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  QuotationStatus,
  StatusActorType,
} from '@prisma/client';
import { prisma } from '../config/prisma';

export async function findOrderForPaymentByTrackingHash(trackingTokenHash: string) {
  return prisma.order.findUnique({
    where: { trackingTokenHash },
    include: {
      customer: {
        select: { fullName: true, email: true, phone: true },
      },
      activeQuotation: true,
    },
  });
}

export async function findPendingPaymentForQuotation(quotationId: string, amountPaise: number) {
  return prisma.payment.findFirst({
    where: {
      quotationId,
      amountPaise,
      status: PaymentStatus.PENDING,
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createPaymentRecord(params: {
  shopId: string;
  orderId: string;
  quotationId: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
}) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        shopId: params.shopId,
        orderId: params.orderId,
        quotationId: params.quotationId,
        provider: 'RAZORPAY',
        gatewayOrderId: params.gatewayOrderId,
        amountPaise: params.amountPaise,
        currency: params.currency,
        status: PaymentStatus.PENDING,
      },
    });

    await tx.order.update({
      where: { id: params.orderId },
      data: { paymentStatus: PaymentStatus.PENDING },
    });

    return payment;
  });
}

export async function findPaymentByGatewayOrderId(gatewayOrderId: string) {
  return prisma.payment.findUnique({
    where: { gatewayOrderId },
    include: {
      order: true,
      quotation: true,
    },
  });
}

export async function findPaymentByGatewayPaymentId(gatewayPaymentId: string) {
  return prisma.payment.findUnique({
    where: { gatewayPaymentId },
    include: {
      order: true,
      quotation: true,
    },
  });
}

export async function findPaymentEventByGatewayEventId(gatewayEventId: string) {
  return prisma.paymentEvent.findUnique({
    where: { gatewayEventId },
  });
}

export async function recordGenericPaymentEvent(params: {
  paymentId?: string | null;
  gatewayOrderId?: string | null;
  gatewayEventId?: string | null;
  eventType: string;
  signatureVerified: boolean;
  payloadSanitized: Prisma.InputJsonValue;
}) {
  return prisma.paymentEvent.create({
    data: {
      paymentId: params.paymentId ?? null,
      gatewayOrderId: params.gatewayOrderId ?? null,
      gatewayEventId: params.gatewayEventId ?? null,
      eventType: params.eventType,
      signatureVerified: params.signatureVerified,
      payloadSanitized: params.payloadSanitized,
    },
  });
}

/** Statuses that mean money was already received. These must never move back. */
const SETTLED_STATUSES: PaymentStatus[] = [
  PaymentStatus.PAID,
  PaymentStatus.REFUND_PENDING,
  PaymentStatus.REFUNDED,
];

/** Shows a payment problem to the shop on the admin order page. */
async function addAdminNote(tx: Prisma.TransactionClient, orderId: string, note: string) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: { adminNotes: true },
  });
  const adminNotes = order?.adminNotes ? `${order.adminNotes}\n${note}` : note;
  await tx.order.update({ where: { id: orderId }, data: { adminNotes } });
}

export async function applyPaymentVerificationAtomic(params: {
  paymentId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  paidAmountPaise?: number;
  paidCurrency?: string;
  actorType: StatusActorType;
  gatewayEventId?: string | null;
  eventType: string;
  payloadSanitized: Prisma.InputJsonValue;
}) {
  return prisma.$transaction(async (tx) => {
    if (params.gatewayEventId) {
      const existingEvent = await tx.paymentEvent.findUnique({
        where: { gatewayEventId: params.gatewayEventId },
      });
      if (existingEvent) {
        return { outcome: 'DUPLICATE_EVENT' as const };
      }
    }

    const payment = await tx.payment.findUnique({
      where: { id: params.paymentId },
      include: {
        order: true,
        quotation: true,
      },
    });

    if (!payment) {
      return { outcome: 'PAYMENT_NOT_FOUND' as const };
    }

    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        gatewayOrderId: params.gatewayOrderId,
        gatewayEventId: params.gatewayEventId ?? null,
        eventType: params.eventType,
        signatureVerified: true,
        payloadSanitized: params.payloadSanitized,
      },
    });

    // A settled payment is final: replays and late events cannot change it
    if (SETTLED_STATUSES.includes(payment.status)) {
      if (payment.gatewayPaymentId === params.gatewayPaymentId) {
        if (payment.status === PaymentStatus.PAID) {
          return { outcome: 'ALREADY_PAID' as const, payment };
        }
        return { outcome: 'ALREADY_REFUND_FLOW' as const, status: payment.status };
      }

      // A second, different payment on the same Razorpay order: keep the first record intact
      const reason = `Extra payment ${params.gatewayPaymentId} received. Refund it in the Razorpay dashboard.`;
      const alreadyNoted = await tx.auditLog.findFirst({
        where: { action: 'EXTRA_PAYMENT_NEEDS_REFUND', entityId: payment.id },
      });
      if (!alreadyNoted) {
        await addAdminNote(tx, payment.orderId, reason);
        await tx.auditLog.create({
          data: {
            shopId: payment.shopId,
            action: 'EXTRA_PAYMENT_NEEDS_REFUND',
            entityType: 'Payment',
            entityId: payment.id,
            metadata: {
              orderId: payment.orderId,
              gatewayPaymentId: params.gatewayPaymentId,
            } as Prisma.InputJsonValue,
          },
        });
      }
      return { outcome: 'EXTRA_PAYMENT' as const, reason };
    }

    const now = new Date();
    const expectedAmount = payment.quotation.totalAmountPaise;
    const paidAmount = params.paidAmountPaise ?? payment.amountPaise;

    const amountMismatch =
      paidAmount !== expectedAmount || payment.amountPaise !== expectedAmount;
    const currencyMismatch =
      params.paidCurrency !== undefined && params.paidCurrency !== payment.currency;
    const quoteStale =
      payment.quotation.status !== QuotationStatus.SENT ||
      payment.quotation.validUntil <= now ||
      payment.order.activeQuotationId !== payment.quotationId;
    const orderCancelled = payment.order.orderStatus === OrderStatus.CANCELLED;

    if (amountMismatch || currencyMismatch || quoteStale || orderCancelled) {
      const reason = amountMismatch
        ? `Amount mismatch: expected ${expectedAmount} paise, got ${paidAmount} paise.`
        : currencyMismatch
        ? `Currency mismatch: expected ${payment.currency}, got ${params.paidCurrency}.`
        : orderCancelled
        ? 'Payment captured after order was cancelled.'
        : 'Payment captured against expired or superseded quotation.';

      const flaggedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          gatewayPaymentId: params.gatewayPaymentId,
          status: PaymentStatus.REFUND_PENDING,
          failureReason: reason,
          verifiedAt: now,
        },
      });

      // If another payment already paid this order, the order stays PAID
      if (payment.order.paymentStatus === PaymentStatus.PAID) {
        await addAdminNote(
          tx,
          payment.orderId,
          `Extra payment ${params.gatewayPaymentId} received. Refund it in the Razorpay dashboard.`
        );
      } else {
        await tx.order.update({
          where: { id: payment.orderId },
          data: { paymentStatus: PaymentStatus.REFUND_PENDING },
        });
      }

      await tx.auditLog.create({
        data: {
          shopId: payment.shopId,
          action: 'PAYMENT_FLAGGED_FOR_REFUND',
          entityType: 'Payment',
          entityId: payment.id,
          metadata: {
            orderId: payment.orderId,
            quotationId: payment.quotationId,
            gatewayPaymentId: params.gatewayPaymentId,
            reason,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        outcome: 'FLAGGED_REFUND_PENDING' as const,
        reason,
        payment: flaggedPayment,
      };
    }

    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        gatewayPaymentId: params.gatewayPaymentId,
        status: PaymentStatus.PAID,
        verifiedAt: now,
        failureReason: null,
      },
    });

    await tx.quotation.update({
      where: { id: payment.quotationId },
      data: { status: QuotationStatus.ACCEPTED },
    });

    const shouldConfirmOrder = payment.order.orderStatus === OrderStatus.QUOTATION_SENT;
    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        paymentStatus: PaymentStatus.PAID,
        ...(shouldConfirmOrder ? { orderStatus: OrderStatus.CONFIRMED } : {}),
      },
    });

    if (shouldConfirmOrder) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: payment.orderId,
          fromStatus: payment.order.orderStatus,
          toStatus: OrderStatus.CONFIRMED,
          changedByType: params.actorType,
          reason: `Payment verified (${params.gatewayPaymentId})`,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        shopId: payment.shopId,
        action: 'PAYMENT_VERIFIED',
        entityType: 'Payment',
        entityId: payment.id,
        metadata: {
          orderId: payment.orderId,
          quotationId: payment.quotationId,
          gatewayOrderId: params.gatewayOrderId,
          gatewayPaymentId: params.gatewayPaymentId,
          amountPaise: expectedAmount,
        } as Prisma.InputJsonValue,
      },
    });

    return { outcome: 'CONFIRMED' as const, payment: updatedPayment };
  });
}

export async function markPaymentFailedAtomic(params: {
  paymentId: string;
  gatewayOrderId: string;
  gatewayPaymentId?: string | null;
  gatewayEventId?: string | null;
  failureReason: string;
  payloadSanitized: Prisma.InputJsonValue;
}) {
  return prisma.$transaction(async (tx) => {
    if (params.gatewayEventId) {
      const existingEvent = await tx.paymentEvent.findUnique({
        where: { gatewayEventId: params.gatewayEventId },
      });
      if (existingEvent) {
        return { outcome: 'DUPLICATE_EVENT' as const };
      }
    }

    const payment = await tx.payment.findUnique({
      where: { id: params.paymentId },
      include: { order: true },
    });
    if (!payment) {
      return { outcome: 'PAYMENT_NOT_FOUND' as const };
    }

    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        gatewayOrderId: params.gatewayOrderId,
        gatewayEventId: params.gatewayEventId ?? null,
        eventType: 'payment.failed',
        signatureVerified: true,
        payloadSanitized: params.payloadSanitized,
      },
    });

    if (SETTLED_STATUSES.includes(payment.status)) {
      return { outcome: 'IGNORED_ALREADY_PAID' as const };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.FAILED,
        ...(params.gatewayPaymentId ? { gatewayPaymentId: params.gatewayPaymentId } : {}),
        failureReason: params.failureReason,
      },
    });

    if (!SETTLED_STATUSES.includes(payment.order.paymentStatus)) {
      await tx.order.update({
        where: { id: payment.orderId },
        data: { paymentStatus: PaymentStatus.FAILED },
      });
    }

    return { outcome: 'FAILED_RECORDED' as const };
  });
}

export async function markPaymentRefundedAtomic(params: {
  paymentId: string;
  gatewayOrderId: string;
  refundId: string;
  refundedTotalPaise?: number;
  gatewayEventId?: string | null;
  payloadSanitized: Prisma.InputJsonValue;
}) {
  return prisma.$transaction(async (tx) => {
    if (params.gatewayEventId) {
      const existingEvent = await tx.paymentEvent.findUnique({
        where: { gatewayEventId: params.gatewayEventId },
      });
      if (existingEvent) {
        return { outcome: 'DUPLICATE_EVENT' as const };
      }
    }

    const payment = await tx.payment.findUnique({ where: { id: params.paymentId } });
    if (!payment) {
      return { outcome: 'PAYMENT_NOT_FOUND' as const };
    }

    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        gatewayOrderId: params.gatewayOrderId,
        gatewayEventId: params.gatewayEventId ?? null,
        eventType: 'refund.processed',
        signatureVerified: true,
        payloadSanitized: params.payloadSanitized,
      },
    });

    if (
      params.refundedTotalPaise !== undefined &&
      params.refundedTotalPaise < payment.amountPaise
    ) {
      await addAdminNote(
        tx,
        payment.orderId,
        `Partial refund ${params.refundId}: ${params.refundedTotalPaise} of ${payment.amountPaise} paise refunded.`
      );
      return { outcome: 'PARTIAL_REFUND_RECORDED' as const };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.REFUNDED,
        refundId: params.refundId,
        refundedAt: new Date(),
      },
    });

    // Refunding an extra payment must not mark a still-paid order as refunded
    const otherPaid = await tx.payment.findFirst({
      where: { orderId: payment.orderId, status: PaymentStatus.PAID, id: { not: payment.id } },
    });
    if (!otherPaid) {
      await tx.order.update({
        where: { id: payment.orderId },
        data: { paymentStatus: PaymentStatus.REFUNDED },
      });
    }

    await tx.auditLog.create({
      data: {
        shopId: payment.shopId,
        action: 'PAYMENT_REFUNDED',
        entityType: 'Payment',
        entityId: payment.id,
        metadata: {
          orderId: payment.orderId,
          refundId: params.refundId,
        } as Prisma.InputJsonValue,
      },
    });

    return { outcome: 'REFUND_RECORDED' as const };
  });
}
