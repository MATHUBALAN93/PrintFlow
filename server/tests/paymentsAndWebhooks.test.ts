import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { OrderStatus, PaymentStatus, QuotationStatus } from '@prisma/client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import * as razorpayConfig from '../src/config/razorpay';
import * as paymentRepository from '../src/repositories/payment.repository';
import * as notificationService from '../src/services/notification.service';

vi.mock('../src/repositories/payment.repository');
vi.mock('../src/services/notification.service', () => ({
  sendOrderEmailNotification: vi.fn().mockResolvedValue({ status: 'SENT' }),
  sendNotificationByOrderId: vi.fn().mockResolvedValue({ status: 'SENT' }),
}));

describe('Phase 5 Razorpay Payment Verification & Webhooks', () => {
  const app = createApp();
  const trackingToken = 'a'.repeat(64);
  const quotationId = '66666666-6666-6666-6666-666666666666';
  const orderId = '77777777-7777-7777-7777-777777777777';
  const shopId = '11111111-1111-1111-1111-111111111111';

  beforeEach(() => {
    vi.clearAllMocks();
    env.RAZORPAY_KEY_ID = 'rzp_test_unit';
    env.RAZORPAY_KEY_SECRET = 'unit_test_secret_123';
    env.RAZORPAY_WEBHOOK_SECRET = 'unit_webhook_secret_456';
    vi.spyOn(razorpayConfig, 'getRazorpayClient').mockReturnValue({
      payments: {
        fetch: vi.fn(async (id: string) => ({
          id,
          order_id: 'order_rzp_999',
          status: 'captured',
          amount: 15000,
          currency: 'INR',
        })),
      },
    } as never);
  });

  it('blocks payment creation for expired or superseded quotations and creates valid Razorpay orders', async () => {
    // 1. Expired quotation
    vi.mocked(paymentRepository.findOrderForPaymentByTrackingHash).mockResolvedValueOnce({
      id: orderId,
      shopId,
      orderNumber: 'PF-20261224-0001',
      orderStatus: OrderStatus.QUOTATION_SENT,
      paymentStatus: PaymentStatus.NOT_INITIATED,
      customer: { fullName: 'Rohan', email: 'rohan@example.com', phone: '9876543210' },
      activeQuotation: {
        id: quotationId,
        version: 1,
        status: QuotationStatus.SENT,
        totalAmountPaise: 15000,
        validUntil: new Date(Date.now() - 60_000), // expired
      },
    } as never);

    const expiredRes = await request(app)
      .post('/api/v1/payments/create-order')
      .send({ trackingToken, quotationId });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe('QUOTATION_EXPIRED');

    // 2. Superseded / mismatched quotation ID
    vi.mocked(paymentRepository.findOrderForPaymentByTrackingHash).mockResolvedValueOnce({
      id: orderId,
      shopId,
      orderNumber: 'PF-20261224-0001',
      orderStatus: OrderStatus.QUOTATION_SENT,
      paymentStatus: PaymentStatus.NOT_INITIATED,
      customer: { fullName: 'Rohan', email: 'rohan@example.com', phone: '9876543210' },
      activeQuotation: {
        id: '88888888-8888-8888-8888-888888888888',
        version: 2,
        status: QuotationStatus.SENT,
        totalAmountPaise: 15000,
        validUntil: new Date(Date.now() + 3600_000),
      },
    } as never);

    const supersededRes = await request(app)
      .post('/api/v1/payments/create-order')
      .send({ trackingToken, quotationId });
    expect(supersededRes.status).toBe(400);
    expect(supersededRes.body.error.code).toBe('QUOTATION_SUPERSEDED');

    // 3. Valid order creation
    vi.mocked(paymentRepository.findOrderForPaymentByTrackingHash).mockResolvedValueOnce({
      id: orderId,
      shopId,
      orderNumber: 'PF-20261224-0001',
      orderStatus: OrderStatus.QUOTATION_SENT,
      paymentStatus: PaymentStatus.NOT_INITIATED,
      customer: { fullName: 'Rohan', email: 'rohan@example.com', phone: '9876543210' },
      activeQuotation: {
        id: quotationId,
        version: 1,
        status: QuotationStatus.SENT,
        totalAmountPaise: 15000,
        validUntil: new Date(Date.now() + 3600_000),
      },
    } as never);
    vi.mocked(paymentRepository.findPendingPaymentForQuotation).mockResolvedValueOnce(null);
    vi.spyOn(razorpayConfig, 'getRazorpayClient').mockReturnValue({
      orders: {
        create: vi.fn().mockResolvedValue({ id: 'order_rzp_123', amount: 15000, currency: 'INR' }),
      },
    } as never);
    vi.mocked(paymentRepository.createPaymentRecord).mockResolvedValueOnce({} as never);

    const okRes = await request(app)
      .post('/api/v1/payments/create-order')
      .send({ trackingToken, quotationId });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.gatewayOrderId).toBe('order_rzp_123');
    expect(okRes.body.data.amountPaise).toBe(15000);
    expect(okRes.body.data.razorpayKeyId).toBe('rzp_test_unit');
  });

  it('verifies checkout HMAC signature, rejects tampered signatures, and flags stale captures for refund', async () => {
    const rzpOrderId = 'order_rzp_999';
    const rzpPaymentId = 'pay_rzp_999';
    const validSig = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(`${rzpOrderId}|${rzpPaymentId}`)
      .digest('hex');

    // 1. Tampered signature rejected
    const badSigRes = await request(app)
      .post('/api/v1/payments/verify')
      .send({
        trackingToken,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        razorpaySignature: '0'.repeat(64),
      });
    expect(badSigRes.status).toBe(400);
    expect(badSigRes.body.error.code).toBe('INVALID_PAYMENT_SIGNATURE');

    const trackingHash = crypto.createHash('sha256').update(trackingToken).digest('hex');
    vi.mocked(paymentRepository.findPaymentByGatewayOrderId).mockResolvedValue({
      id: 'pay-rec-1',
      shopId,
      orderId,
      quotationId,
      gatewayOrderId: rzpOrderId,
      amountPaise: 15000,
      order: { trackingTokenHash: trackingHash },
    } as never);

    // 2. Valid signature confirms payment
    vi.mocked(paymentRepository.applyPaymentVerificationAtomic).mockResolvedValueOnce({
      outcome: 'CONFIRMED',
      payment: {} as never,
    });

    const okRes = await request(app)
      .post('/api/v1/payments/verify')
      .send({
        trackingToken,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        razorpaySignature: validSig,
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.verified).toBe(true);
    expect(okRes.body.data.paymentStatus).toBe('PAID');

    // 3. Stale/mismatched capture returns 409 PAYMENT_REQUIRES_REFUND
    vi.mocked(paymentRepository.applyPaymentVerificationAtomic).mockResolvedValueOnce({
      outcome: 'FLAGGED_REFUND_PENDING',
      reason: 'Payment captured against expired or superseded quotation.',
      payment: {} as never,
    });

    const staleRes = await request(app)
      .post('/api/v1/payments/verify')
      .send({
        trackingToken,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPaymentId,
        razorpaySignature: validSig,
      });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe('PAYMENT_REQUIRES_REFUND');
  });

  it('verifies Razorpay webhook signatures, deduplicates duplicate events, and handles failed payments', async () => {
    const capturePayload = {
      event: 'payment.captured',
      id: 'evt_capture_1',
      payload: {
        payment: {
          entity: {
            id: 'pay_hook_1',
            order_id: 'order_hook_1',
            amount: 15000,
          },
        },
      },
    };
    const rawCapture = JSON.stringify(capturePayload);
    const sigCapture = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawCapture)
      .digest('hex');

    // 1. Invalid webhook signature rejected
    const badHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad-signature')
      .send(rawCapture);
    expect(badHook.status).toBe(401);

    // 2. Valid capture webhook processes once
    vi.mocked(paymentRepository.findPaymentEventByGatewayEventId).mockResolvedValueOnce(null);
    vi.mocked(paymentRepository.findPaymentByGatewayOrderId).mockResolvedValueOnce({
      id: 'pay-rec-hook',
    } as never);
    vi.mocked(paymentRepository.applyPaymentVerificationAtomic).mockResolvedValueOnce({
      outcome: 'CONFIRMED',
      payment: {} as never,
    });

    const okHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sigCapture)
      .set('x-razorpay-event-id', 'evt_capture_1')
      .send(rawCapture);
    expect(okHook.status).toBe(200);
    expect(okHook.body.data.duplicate).toBe(false);

    // 3. Duplicate webhook delivery is ignored idempotently
    vi.mocked(paymentRepository.findPaymentEventByGatewayEventId).mockResolvedValueOnce({
      id: 'existing-evt',
    } as never);

    const dupHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sigCapture)
      .set('x-razorpay-event-id', 'evt_capture_1')
      .send(rawCapture);
    expect(dupHook.status).toBe(200);
    expect(dupHook.body.data.duplicate).toBe(true);
    expect(paymentRepository.applyPaymentVerificationAtomic).toHaveBeenCalledTimes(1);

    // 4. Failed payment webhook updates failed payment state
    const failedPayload = {
      event: 'payment.failed',
      id: 'evt_fail_1',
      payload: {
        payment: {
          entity: {
            id: 'pay_fail_1',
            order_id: 'order_fail_1',
            error_description: 'Insufficient funds',
          },
        },
      },
    };
    const rawFail = JSON.stringify(failedPayload);
    const sigFail = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawFail)
      .digest('hex');

    vi.mocked(paymentRepository.findPaymentEventByGatewayEventId).mockResolvedValueOnce(null);
    vi.mocked(paymentRepository.findPaymentByGatewayOrderId).mockResolvedValueOnce({
      id: 'pay-rec-fail',
    } as never);
    vi.mocked(paymentRepository.markPaymentFailedAtomic).mockResolvedValueOnce({
      outcome: 'FAILED_RECORDED',
    });

    const failHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sigFail)
      .set('x-razorpay-event-id', 'evt_fail_1')
      .send(rawFail);
    expect(failHook.status).toBe(200);
    expect(paymentRepository.markPaymentFailedAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        failureReason: 'Insufficient funds',
      })
    );
  });
});
