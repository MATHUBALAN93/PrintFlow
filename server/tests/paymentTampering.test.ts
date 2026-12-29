import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const db = vi.hoisted(() => ({} as any));

vi.mock('../src/config/prisma', () => {
  const order = () => ({ ...db.order, customer: {}, activeQuotation: db.quote });
  const withRel = (p: any) => p && { ...p, order: { ...db.order }, quotation: { ...db.quote } };
  const find = (w: any) => db.payments.find((p: any) => Object.entries(w).every(([k, v]: any) => (v?.not ? p[k] !== v.not : p[k] === v)));
  const prisma: any = {
    order: {
      findUnique: async ({ where }: any) => (where.trackingTokenHash === db.order.trackingTokenHash ? order() : null),
      update: async ({ data }: any) => Object.assign(db.order, data),
    },
    payment: {
      findFirst: async ({ where }: any) => find(where) ?? null,
      findUnique: async ({ where }: any) => withRel(find(where)) ?? null,
      create: async ({ data }: any) => { const p = { id: 'pay' + db.payments.length, gatewayPaymentId: null, ...data }; db.payments.push(p); return p; },
      update: async ({ where, data }: any) => Object.assign(find(where), data),
    },
    paymentEvent: {
      findUnique: async ({ where }: any) => db.events.find((e: any) => e.gatewayEventId === where.gatewayEventId) ?? null,
      create: async ({ data }: any) => { db.events.push(data); return data; },
    },
    quotation: { update: async ({ data }: any) => Object.assign(db.quote, data) },
    orderStatusHistory: { create: async () => ({}) },
    auditLog: { create: async ({ data }: any) => db.audit.push(data), findFirst: async ({ where }: any) => db.audit.find((a: any) => a.action === where.action && a.entityId === where.entityId) ?? null },
    $transaction: async (fn: any) => fn(prisma),
  };
  return { prisma };
});
vi.mock('../src/services/notification.service', () => ({ sendNotificationByOrderId: vi.fn().mockResolvedValue({}) }));

import { createApp } from '../src/app';
import { env } from '../src/config/env';
import * as rzp from '../src/config/razorpay';
import { sha256Hex } from '../src/utils/crypto';

const token = 'a'.repeat(64);
const quotationId = '66666666-6666-6666-6666-666666666666';
const hmac = (s: string, k: string) => crypto.createHmac('sha256', k).update(s).digest('hex');
let app: ReturnType<typeof createApp>;

const create = (extra = {}) => request(app).post('/api/v1/payments/create-order').send({ trackingToken: token, quotationId, ...extra });
const verify = (pid = 'pay_A', extra = {}) => request(app).post('/api/v1/payments/verify').send({
  trackingToken: token, razorpayOrderId: 'order_1', razorpayPaymentId: pid,
  razorpaySignature: hmac(`order_1|${pid}`, 'key_secret'), ...extra,
});
const hook = (event: string, entity: object, id: string, kind = 'payment', secret = 'hook_secret') => {
  const raw = JSON.stringify({ event, payload: { [kind]: { entity } } });
  return request(app).post('/api/v1/webhooks/razorpay').set('Content-Type', 'application/json')
    .set('x-razorpay-signature', hmac(raw, secret)).set('x-razorpay-event-id', id).send(raw);
};
const captured = (amount: number, pid = 'pay_A', id = 'evt_' + pid) =>
  hook('payment.captured', { id: pid, order_id: 'order_1', amount, currency: 'INR' }, id);
const state = () => `payment=${db.payments[0]?.status} order=${db.order.orderStatus}/${db.order.paymentStatus}`;

beforeEach(() => {
  env.RAZORPAY_KEY_ID = 'rzp_test_x'; env.RAZORPAY_KEY_SECRET = 'key_secret'; env.RAZORPAY_WEBHOOK_SECRET = 'hook_secret';
  Object.assign(db, {
    order: { id: 'o1', shopId: 's1', orderNumber: 'PF-1', orderStatus: 'QUOTATION_SENT', paymentStatus: 'NOT_INITIATED', activeQuotationId: quotationId, trackingTokenHash: sha256Hex(token) },
    quote: { id: quotationId, version: 1, status: 'SENT', totalAmountPaise: 15000, validUntil: new Date(Date.now() + 3600000) },
    payments: [], events: [], audit: [], gateway: { status: 'captured', amount: 15000, currency: 'INR', order_id: 'order_1' }, gatewayArgs: null,
  });
  vi.spyOn(rzp, 'getRazorpayClient').mockReturnValue({ orders: { create: async (a: any) => { db.gatewayArgs = a; return { id: 'order_1' }; } }, payments: { fetch: async () => db.gateway } } as any);
  app = createApp();
});

describe('attacks that should be blocked', () => {
  it('client-supplied amount is ignored', async () => {
    const r = await create({ amount: 1, amountPaise: 1, currency: 'USD' });
    expect(r.body.data.amountPaise).toBe(15000);
    expect(db.gatewayArgs).toMatchObject({ amount: 15000, currency: 'INR' });
  });
  it('forged checkout signature', async () => {
    await create();
    expect((await verify('pay_A', { razorpaySignature: 'f'.repeat(64) })).status).toBe(400);
    expect(db.order.paymentStatus).toBe('PENDING');
  });
  it('swapped payment id with old signature', async () => {
    await create();
    expect((await verify('pay_B', { razorpaySignature: hmac('order_1|pay_A', 'key_secret') })).status).toBe(400);
  });
  it('wrong tracking token', async () => {
    await create();
    expect((await verify('pay_A', { trackingToken: 'b'.repeat(64) })).status).toBe(401);
  });
  it('forged webhook', async () => {
    await create();
    expect((await hook('payment.captured', { id: 'pay_A', order_id: 'order_1', amount: 15000 }, 'e', 'payment', 'wrong')).status).toBe(401);
  });
  it('underpaid webhook is flagged', async () => {
    await create(); await captured(100);
    expect(db.order.paymentStatus).toBe('REFUND_PENDING');
  });
  it('duplicate webhook is processed once', async () => {
    await create(); await captured(15000);
    expect((await captured(15000)).body.data.duplicate).toBe(true);
  });
});

describe('edge attacks', () => {
  it('A. underpayment flagged, then /verify replayed: must not become PAID', async () => {
    await create(); await captured(100); await verify();
    expect(db.order.paymentStatus, state()).not.toBe('PAID');
  });
  it('B. refunded payment, then /verify replayed: must stay REFUNDED', async () => {
    await create(); await verify();
    await hook('refund.processed', { id: 'rf_1', payment_id: 'pay_A' }, 'evt_rf', 'refund');
    await verify();
    expect(db.order.paymentStatus, state()).toBe('REFUNDED');
  });
  it('C. second capture on a paid order must not overwrite the first', async () => {
    await create(); await verify(); await captured(15000, 'pay_B');
    expect(db.payments[0].gatewayPaymentId, state()).toBe('pay_A');
    expect(db.order.paymentStatus, state()).toBe('PAID');
  });
  it('D. late payment.failed must not overwrite REFUND_PENDING', async () => {
    await create(); await captured(100);
    await hook('payment.failed', { id: 'pay_Z', order_id: 'order_1' }, 'evt_f');
    expect(db.order.paymentStatus, state()).toBe('REFUND_PENDING');
  });
  it('E. partial refund must not mark fully REFUNDED', async () => {
    await create(); await verify();
    await hook('refund.processed', { id: 'rf_1', payment_id: 'pay_A', amount: 100 }, 'evt_rf', 'refund');
    expect(db.order.paymentStatus, state()).not.toBe('REFUNDED');
  });
  it('F. wrong currency capture must not be accepted', async () => {
    await create();
    await hook('payment.captured', { id: 'pay_A', order_id: 'order_1', amount: 15000, currency: 'USD' }, 'e');
    expect(db.order.paymentStatus, state()).not.toBe('PAID');
  });
  it('G. webhooks must survive a burst of 200 (rate limiter)', async () => {
    let last = 200;
    for (let i = 0; i < 200; i++) last = (await hook('other.event', {}, 'b' + i)).status;
    expect(last).toBe(200);
  });
  it('H. authorized but not captured is not PAID', async () => {
    await create(); db.gateway.status = 'authorized';
    expect((await verify()).body.error.code).toBe('PAYMENT_NOT_CAPTURED');
    expect(db.order.paymentStatus).toBe('PENDING');
  });
  it('I. wrong amount reported by Razorpay is flagged', async () => {
    await create(); db.gateway.amount = 100;
    expect((await verify()).status).toBe(409);
    expect(db.order.paymentStatus).toBe('REFUND_PENDING');
  });
  it('J. second gateway order paid and refunded keeps the order PAID', async () => {
    await create(); await verify();
    db.payments.push({ ...db.payments[0], id: 'dup', gatewayOrderId: 'order_2', gatewayPaymentId: null, status: 'PENDING' });
    await hook('payment.captured', { id: 'pay_C', order_id: 'order_2', amount: 15000, currency: 'INR' }, 'e2');
    expect(db.order.paymentStatus).toBe('PAID');
    await hook('refund.processed', { id: 'rf_2', payment_id: 'pay_C', amount: 15000 }, 'e3', 'refund');
    expect(db.order.paymentStatus).toBe('PAID');
  });
});
