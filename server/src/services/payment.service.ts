import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  QuotationStatus,
  StatusActorType,
} from '@prisma/client';
import { env } from '../config/env';
import {
  getRazorpayClient,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from '../config/razorpay';
import * as paymentRepository from '../repositories/payment.repository';
import * as notificationService from './notification.service';
import { sha256Hex } from '../utils/crypto';
import {
  AppError,
  createBadRequestError,
  createNotFoundError,
  createUnauthorizedError,
} from '../utils/errors';
import type { CreatePaymentOrderInput, VerifyPaymentInput } from '../schemas/payment.schema';

function sanitizeWebhookPayload(raw: Record<string, unknown>): Prisma.InputJsonValue {
  const paymentEntity = (
    (raw.payload as Record<string, unknown> | undefined)?.payment as
      | Record<string, unknown>
      | undefined
  )?.entity as Record<string, unknown> | undefined;

  const refundEntity = (
    (raw.payload as Record<string, unknown> | undefined)?.refund as
      | Record<string, unknown>
      | undefined
  )?.entity as Record<string, unknown> | undefined;

  return {
    event: typeof raw.event === 'string' ? raw.event : 'unknown',
    created_at: typeof raw.created_at === 'number' ? raw.created_at : null,
    payment: paymentEntity
      ? {
          id: paymentEntity.id ?? null,
          order_id: paymentEntity.order_id ?? null,
          amount: paymentEntity.amount ?? null,
          currency: paymentEntity.currency ?? null,
          status: paymentEntity.status ?? null,
          method: paymentEntity.method ?? null,
          error_code: paymentEntity.error_code ?? null,
          error_description: paymentEntity.error_description ?? null,
        }
      : null,
    refund: refundEntity
      ? {
          id: refundEntity.id ?? null,
          payment_id: refundEntity.payment_id ?? null,
          amount: refundEntity.amount ?? null,
          status: refundEntity.status ?? null,
        }
      : null,
  } as Prisma.InputJsonValue;
}

export async function createRazorpayOrder(input: CreatePaymentOrderInput) {
  const tokenHash = sha256Hex(input.trackingToken.trim());
  const order = await paymentRepository.findOrderForPaymentByTrackingHash(tokenHash);

  if (!order) {
    throw createNotFoundError('Order not found.', 'ORDER_NOT_FOUND');
  }

  if (order.orderStatus === OrderStatus.CANCELLED) {
    throw createBadRequestError(
      'Cannot initiate payment for a cancelled order.',
      undefined,
      'ORDER_CANCELLED'
    );
  }

  if (order.paymentStatus === PaymentStatus.PAID) {
    throw createBadRequestError(
      'This order has already been paid.',
      undefined,
      'ORDER_ALREADY_PAID'
    );
  }

  const quote = order.activeQuotation;
  if (!quote || quote.id !== input.quotationId) {
    throw createBadRequestError(
      'The requested quotation is no longer the active quotation for this order.',
      undefined,
      'QUOTATION_SUPERSEDED'
    );
  }

  if (quote.status === QuotationStatus.SUPERSEDED) {
    throw createBadRequestError(
      'This quotation has been superseded by a newer revision.',
      undefined,
      'QUOTATION_SUPERSEDED'
    );
  }

  if (quote.status === QuotationStatus.EXPIRED || quote.validUntil <= new Date()) {
    throw createBadRequestError(
      'This quotation has expired. Please contact the shop for a refreshed quotation.',
      undefined,
      'QUOTATION_EXPIRED'
    );
  }

  if (quote.status !== QuotationStatus.SENT || order.orderStatus !== OrderStatus.QUOTATION_SENT) {
    throw createBadRequestError(
      'Order is not currently awaiting quotation payment.',
      undefined,
      'ORDER_NOT_PAYABLE'
    );
  }

  if (quote.totalAmountPaise <= 0) {
    throw createBadRequestError('Quotation amount must be positive.');
  }

  // Reuse an existing PENDING gateway order for the exact same active quotation & amount
  const existingPending = await paymentRepository.findPendingPaymentForQuotation(
    quote.id,
    quote.totalAmountPaise
  );

  if (existingPending) {
    return {
      razorpayKeyId: env.RAZORPAY_KEY_ID,
      gatewayOrderId: existingPending.gatewayOrderId,
      amountPaise: existingPending.amountPaise,
      currency: existingPending.currency,
      orderNumber: order.orderNumber,
      customer: order.customer,
    };
  }

  const razorpay = getRazorpayClient();
  const gatewayOrder = await razorpay.orders.create({
    amount: quote.totalAmountPaise,
    currency: 'INR',
    receipt: order.orderNumber.slice(0, 40),
    notes: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      quotationId: quote.id,
      quotationVersion: String(quote.version),
    },
  });

  await paymentRepository.createPaymentRecord({
    shopId: order.shopId,
    orderId: order.id,
    quotationId: quote.id,
    gatewayOrderId: gatewayOrder.id,
    amountPaise: quote.totalAmountPaise,
    currency: 'INR',
  });

  return {
    razorpayKeyId: env.RAZORPAY_KEY_ID,
    gatewayOrderId: gatewayOrder.id,
    amountPaise: quote.totalAmountPaise,
    currency: 'INR',
    orderNumber: order.orderNumber,
    customer: order.customer,
  };
}

/** Asks Razorpay directly whether the money was really captured. */
async function fetchCapturedPayment(gatewayPaymentId: string, gatewayOrderId: string) {
  const razorpay = getRazorpayClient();
  let gatewayPayment;
  try {
    gatewayPayment = await razorpay.payments.fetch(gatewayPaymentId);
  } catch {
    throw new AppError(
      502,
      'PAYMENT_CONFIRMATION_UNAVAILABLE',
      'Could not confirm the payment with Razorpay yet. If money was debited, do not pay again; refresh in a few minutes.'
    );
  }

  if (gatewayPayment.order_id !== gatewayOrderId) {
    throw createBadRequestError(
      'Payment does not belong to this order.',
      undefined,
      'PAYMENT_ORDER_MISMATCH'
    );
  }

  if (gatewayPayment.status !== 'captured') {
    throw new AppError(
      409,
      'PAYMENT_NOT_CAPTURED',
      'Payment is not captured yet. If money was debited, do not pay again; refresh in a few minutes.'
    );
  }

  return {
    paidAmountPaise: Number(gatewayPayment.amount),
    paidCurrency: String(gatewayPayment.currency),
  };
}

export async function verifyClientPayment(input: VerifyPaymentInput) {
  const signatureOk = verifyRazorpayCheckoutSignature({
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
  });

  if (!signatureOk) {
    throw createBadRequestError(
      'Payment signature verification failed.',
      undefined,
      'INVALID_PAYMENT_SIGNATURE'
    );
  }

  const payment = await paymentRepository.findPaymentByGatewayOrderId(input.razorpayOrderId);
  if (!payment) {
    throw createNotFoundError('Payment record not found.', 'PAYMENT_NOT_FOUND');
  }

  const tokenHash = sha256Hex(input.trackingToken.trim());
  if (payment.order.trackingTokenHash !== tokenHash) {
    throw createUnauthorizedError('Tracking token does not match this payment.');
  }

  // Replays of an already processed payment need no gateway call
  const alreadyProcessed =
    payment.gatewayPaymentId === input.razorpayPaymentId &&
    (payment.status === PaymentStatus.PAID ||
      payment.status === PaymentStatus.REFUND_PENDING ||
      payment.status === PaymentStatus.REFUNDED);
  const captured = alreadyProcessed
    ? {}
    : await fetchCapturedPayment(input.razorpayPaymentId, input.razorpayOrderId);

  const result = await paymentRepository.applyPaymentVerificationAtomic({
    ...captured,
    paymentId: payment.id,
    gatewayOrderId: input.razorpayOrderId,
    gatewayPaymentId: input.razorpayPaymentId,
    actorType: StatusActorType.SYSTEM,
    eventType: 'checkout.verify',
    payloadSanitized: {
      source: 'checkout.verify',
      gatewayOrderId: input.razorpayOrderId,
      gatewayPaymentId: input.razorpayPaymentId,
    } as Prisma.InputJsonValue,
  });

  if (result.outcome === 'FLAGGED_REFUND_PENDING') {
    await notificationService
      .sendNotificationByOrderId({
        orderId: payment.orderId,
        templateKey: 'REFUND_INFORMATION',
        overrides: {
          totalAmountPaise: payment.amountPaise,
          refundReason: result.reason,
        },
      })
      .catch(() => undefined);
    throw new AppError(
      409,
      'PAYMENT_REQUIRES_REFUND',
      `Payment was captured for a stale or mismatched quotation and flagged for refund: ${result.reason}`
    );
  }

  if (result.outcome === 'ALREADY_REFUND_FLOW') {
    throw new AppError(
      409,
      'PAYMENT_IN_REFUND',
      'This payment is already refunded or waiting for a refund.'
    );
  }

  if (result.outcome === 'EXTRA_PAYMENT') {
    throw new AppError(409, 'PAYMENT_REQUIRES_REFUND', result.reason);
  }

  if (result.outcome === 'PAYMENT_NOT_FOUND') {
    throw createNotFoundError('Payment record not found.', 'PAYMENT_NOT_FOUND');
  }

  if (result.outcome === 'CONFIRMED') {
    await notificationService
      .sendNotificationByOrderId({
        orderId: payment.orderId,
        templateKey: 'PAYMENT_RECEIVED',
        overrides: {
          totalAmountPaise: payment.amountPaise,
          gatewayPaymentId: input.razorpayPaymentId,
        },
      })
      .catch(() => undefined);
  }

  return {
    verified: true,
    paymentStatus: PaymentStatus.PAID,
    orderStatus: OrderStatus.CONFIRMED,
    alreadyProcessed: result.outcome === 'ALREADY_PAID',
  };
}

interface RazorpayWebhookBody {
  event?: string;
  id?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        amount_refunded?: number;
        currency?: string;
        error_description?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
      };
    };
  };
}

export async function handleRazorpayWebhook(params: {
  rawBody: Buffer | undefined;
  signatureHeader: string | undefined;
  eventIdHeader: string | undefined;
  parsedBody: unknown;
}) {
  if (!params.rawBody || !verifyRazorpayWebhookSignature(params.rawBody, params.signatureHeader)) {
    throw createUnauthorizedError('Invalid Razorpay webhook signature.');
  }

  const body = (params.parsedBody ?? {}) as RazorpayWebhookBody;
  const eventType = typeof body.event === 'string' ? body.event : 'unknown';
  const gatewayEventId =
    params.eventIdHeader?.trim() ||
    (typeof body.id === 'string' && body.id.trim().length > 0
      ? body.id.trim()
      : sha256Hex(params.rawBody.toString('utf8')));

  const existing = await paymentRepository.findPaymentEventByGatewayEventId(gatewayEventId);
  if (existing) {
    return { received: true, duplicate: true, eventType };
  }

  const sanitized = sanitizeWebhookPayload(body as Record<string, unknown>);

  if (eventType === 'payment.captured' || eventType === 'order.paid') {
    const entity = body.payload?.payment?.entity;
    const gatewayOrderId = entity?.order_id;
    const gatewayPaymentId = entity?.id;

    if (!gatewayOrderId || !gatewayPaymentId) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const payment = await paymentRepository.findPaymentByGatewayOrderId(gatewayOrderId);
    if (!payment) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayOrderId,
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const result = await paymentRepository.applyPaymentVerificationAtomic({
      paymentId: payment.id,
      gatewayOrderId,
      gatewayPaymentId,
      paidAmountPaise: typeof entity?.amount === 'number' ? entity.amount : undefined,
      paidCurrency: typeof entity?.currency === 'string' ? entity.currency : undefined,
      actorType: StatusActorType.WEBHOOK,
      gatewayEventId,
      eventType,
      payloadSanitized: sanitized,
    });

    if (result.outcome === 'CONFIRMED') {
      await notificationService
        .sendNotificationByOrderId({
          orderId: payment.orderId,
          templateKey: 'PAYMENT_RECEIVED',
          overrides: {
            totalAmountPaise: payment.amountPaise,
            gatewayPaymentId,
          },
        })
        .catch(() => undefined);
    } else if (result.outcome === 'FLAGGED_REFUND_PENDING') {
      await notificationService
        .sendNotificationByOrderId({
          orderId: payment.orderId,
          templateKey: 'REFUND_INFORMATION',
          overrides: {
            totalAmountPaise: payment.amountPaise,
            refundReason: result.reason,
          },
        })
        .catch(() => undefined);
    }

    return { received: true, duplicate: result.outcome === 'DUPLICATE_EVENT', outcome: result.outcome };
  }

  if (eventType === 'payment.failed') {
    const entity = body.payload?.payment?.entity;
    const gatewayOrderId = entity?.order_id;
    if (!gatewayOrderId) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const payment = await paymentRepository.findPaymentByGatewayOrderId(gatewayOrderId);
    if (!payment) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayOrderId,
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const result = await paymentRepository.markPaymentFailedAtomic({
      paymentId: payment.id,
      gatewayOrderId,
      gatewayPaymentId: entity?.id ?? null,
      gatewayEventId,
      failureReason: entity?.error_description || 'Payment failed at Razorpay',
      payloadSanitized: sanitized,
    });

    return { received: true, duplicate: result.outcome === 'DUPLICATE_EVENT', outcome: result.outcome };
  }

  if (eventType === 'refund.processed') {
    const refund = body.payload?.refund?.entity;
    const gatewayPaymentId = refund?.payment_id;
    const refundId = refund?.id;
    if (!gatewayPaymentId || !refundId) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const payment = await paymentRepository.findPaymentByGatewayPaymentId(gatewayPaymentId);
    if (!payment) {
      await paymentRepository.recordGenericPaymentEvent({
        gatewayEventId,
        eventType,
        signatureVerified: true,
        payloadSanitized: sanitized,
      });
      return { received: true, duplicate: false, ignored: true };
    }

    const result = await paymentRepository.markPaymentRefundedAtomic({
      paymentId: payment.id,
      gatewayOrderId: payment.gatewayOrderId,
      refundId,
      // amount_refunded is the running total, so several partial refunds add up
      refundedTotalPaise: body.payload?.payment?.entity?.amount_refunded ?? refund?.amount,
      gatewayEventId,
      payloadSanitized: sanitized,
    });

    if (result.outcome === 'REFUND_RECORDED') {
      await notificationService
        .sendNotificationByOrderId({
          orderId: payment.orderId,
          templateKey: 'REFUND_INFORMATION',
          overrides: {
            totalAmountPaise: payment.amountPaise,
            refundId,
            refundReason: 'Your refund has been processed by the payment gateway.',
          },
        })
        .catch(() => undefined);
    }

    return { received: true, duplicate: result.outcome === 'DUPLICATE_EVENT', outcome: result.outcome };
  }

  await paymentRepository.recordGenericPaymentEvent({
    gatewayEventId,
    eventType,
    signatureVerified: true,
    payloadSanitized: sanitized,
  });

  return { received: true, duplicate: false, eventType };
}
