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

export async function applyPaymentVerificationAtomic(params: {
  paymentId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  paidAmountPaise?: number;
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

    // Idempotent duplicate capture check
    if (
      payment.status === PaymentStatus.PAID &&
      payment.gatewayPaymentId === params.gatewayPaymentId
    ) {
      return { outcome: 'ALREADY_PAID' as const, payment };
    }

    const now = new Date();
    const expectedAmount = payment.quotation.totalAmountPaise;
    const paidAmount = params.paidAmountPaise ?? payment.amountPaise;

    const amountMismatch =
      paidAmount !== expectedAmount || payment.amountPaise !== expectedAmount;
    const quoteStale =
      payment.quotation.status !== QuotationStatus.SENT ||
      payment.quotation.validUntil <= now ||
      payment.order.activeQuotationId !== payment.quotationId;
    const orderCancelled = payment.order.orderStatus === OrderStatus.CANCELLED;

    if (amountMismatch || quoteStale || orderCancelled) {
      const reason = amountMismatch
        ? `Amount mismatch: expected ${expectedAmount} paise, got ${paidAmount} paise.`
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

      await tx.order.update({
        where: { id: payment.orderId },
        data: {
          paymentStatus: PaymentStatus.REFUND_PENDING,
        },
      });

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

    if (payment.status === PaymentStatus.PAID) {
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

    if (payment.order.paymentStatus !== PaymentStatus.PAID) {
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

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.REFUNDED,
        refundId: params.refundId,
        refundedAt: new Date(),
      },
    });

    await tx.order.update({
      where: { id: payment.orderId },
      data: { paymentStatus: PaymentStatus.REFUNDED },
    });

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
