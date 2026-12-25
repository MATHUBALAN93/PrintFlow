import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { AdminRole, DocumentStatus, OrderStatus, PaymentStatus, QuotationStatus } from '@prisma/client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { signAdminSessionToken } from '../src/utils/crypto';
import * as adminRepository from '../src/repositories/admin.repository';
import * as adminOrderRepository from '../src/repositories/adminOrder.repository';
import * as pricingRepository from '../src/repositories/pricing.repository';
import * as storageService from '../src/services/storage.service';
import * as notificationService from '../src/services/notification.service';

vi.mock('../src/repositories/admin.repository');
vi.mock('../src/repositories/adminOrder.repository');
vi.mock('../src/repositories/pricing.repository');
vi.mock('../src/services/notification.service', () => ({
  sendOrderEmailNotification: vi.fn().mockResolvedValue({ status: 'SENT' }),
  sendNotificationByOrderId: vi.fn().mockResolvedValue({ status: 'SENT' }),
}));
vi.mock('../src/services/storage.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/storage.service')>();
  return {
    ...actual,
    createSignedDownloadUrl: vi.fn(),
  };
});

describe('Phase 4 Admin Order Management & Versioned Quotations', () => {
  const app = createApp();
  const shopId = '11111111-1111-1111-1111-111111111111';
  const ownerId = '22222222-2222-2222-2222-222222222222';
  const staffId = '33333333-3333-3333-3333-333333333333';
  const orderId = '44444444-4444-4444-4444-444444444444';
  const docId = '55555555-5555-5555-5555-555555555555';

  function mockAdminSession(role: AdminRole) {
    const userId = role === AdminRole.OWNER ? ownerId : staffId;
    const token = signAdminSessionToken({
      sub: userId,
      shopId,
      role,
      jti: 'jti-1',
    });

    vi.mocked(adminRepository.findActiveSessionByTokenHash).mockResolvedValue({
      id: 'sess-1',
      adminUserId: userId,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 86400_000),
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
      revokedAt: null,
      createdAt: new Date(),
      adminUser: {
        id: userId,
        shopId,
        name: role === AdminRole.OWNER ? 'Owner' : 'Staff',
        email: `${role.toLowerCase()}@example.com`,
        passwordHash: 'x',
        role,
        isActive: true,
        lastLoginAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
      },
    });

    return `${env.COOKIE_NAME}=${token}`;
  }

  const baseOrder = {
    id: orderId,
    shopId,
    customerId: 'cust-1',
    orderNumber: 'PF-20261223-AABBCC',
    trackingTokenHash: 'hash',
    orderStatus: OrderStatus.NEW,
    paymentStatus: PaymentStatus.NOT_INITIATED,
    activeQuotationId: null,
    totalEstimatedPages: 40,
    customerNotes: null,
    adminNotes: null,
    cancellationReason: null,
    unpaidPrintOverride: false,
    unpaidOverrideReason: null,
    sourceChannel: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    customer: {
      id: 'cust-1',
      shopId,
      fullName: 'Kiran Patel',
      email: 'kiran@example.com',
      phone: '+91 9999999999',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    shop: {
      id: shopId,
      name: 'PrintFlow Shop',
      defaultQuoteValidityHours: 72,
    },
    documents: [
      {
        id: docId,
        shopId,
        orderId,
        draftSessionId: 's',
        originalFileName: 'notes.pdf',
        storageBucket: 'printflow-documents',
        storagePath: `shops/${shopId}/orders/${orderId}/${docId}.pdf`,
        mimeType: 'application/pdf',
        fileSizeBytes: BigInt(1024),
        actualPageCount: 20,
        pageSelectionType: 'ALL' as const,
        pageRanges: null,
        selectedPageCount: 20,
        printSide: 'SINGLE_SIDED' as const,
        printType: 'BLACK_AND_WHITE' as const,
        colourPageRanges: null,
        paperSizeCode: 'A4',
        bindingCode: 'SPIRAL',
        copies: 2,
        documentNotes: null,
        status: DocumentStatus.ATTACHED,
        retainIndefinitely: false,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    activeQuotation: null,
    quotations: [],
    payments: [],
    statusHistory: [],
    notificationLogs: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unauthenticated access to admin dashboard and orders', async () => {
    const res = await request(app).get('/api/v1/admin/dashboard/summary');
    expect(res.status).toBe(401);
  });

  it('suggests pricing from DB rules and creates versioned quotation with snapshot', async () => {
    const cookie = mockAdminSession(AdminRole.OWNER);
    vi.mocked(adminOrderRepository.findOrderDetailById).mockResolvedValue(baseOrder as never);
    vi.mocked(pricingRepository.getPricingConfiguration).mockResolvedValue({
      shop: { id: shopId } as never,
      pricingRules: [
        {
          id: 'rule-1',
          shopId,
          paperSizeCode: 'A4',
          paperSizeLabel: 'A4',
          printType: 'BLACK_AND_WHITE',
          printSide: 'SINGLE_SIDED',
          pricePerPagePaise: 200,
          minPages: 1,
          maxPages: null,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      bindingOptions: [
        {
          id: 'bind-1',
          shopId,
          code: 'SPIRAL',
          label: 'Spiral Binding',
          pricePerCopyPaise: 3000,
          isActive: true,
          sortOrder: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      bulkDiscountSlabs: [],
    });

    const suggestRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/quotations/suggest`)
      .set('Cookie', cookie);

    expect(suggestRes.status).toBe(200);
    // 20 pages * 2 copies * 200 paise = 8000 + 2 * 3000 binding = 14000
    expect(suggestRes.body.data.suggestion.suggestedTotalPaise).toBe(14000);
    expect(suggestRes.body.data.suggestion.isComplete).toBe(true);

    vi.mocked(adminOrderRepository.createQuotationVersionAtomic).mockResolvedValue({
      id: 'quote-v1',
      version: 1,
      status: QuotationStatus.SENT,
      totalAmountPaise: 13500,
      lineItems: [],
    } as never);

    const createRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/quotations`)
      .set('Cookie', cookie)
      .send({
        lineItems: [
          {
            orderDocumentId: docId,
            description: 'notes.pdf (A4, SINGLE_SIDED, BLACK_AND_WHITE)',
            pageCount: 20,
            copies: 2,
            unitPricePaise: 200,
            bindingFeePaise: 6000,
          },
        ],
        discountPaise: 500,
        extraChargesPaise: 0,
        adminAdjustmentNote: 'Rounded ₹5 off for regular customer',
        validHours: 72,
        sendImmediately: true,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.quotation.version).toBe(1);
    expect(adminOrderRepository.createQuotationVersionAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        subtotalPaise: 8000,
        bindingTotalPaise: 6000,
        discountPaise: 500,
        totalAmountPaise: 13500,
        sendImmediately: true,
      })
    );
  });

  it('enforces order status transitions, unpaid queue protection, and cancellation reason', async () => {
    const staffCookie = mockAdminSession(AdminRole.STAFF);
    const quotedOrder = {
      ...baseOrder,
      orderStatus: OrderStatus.QUOTATION_SENT,
      paymentStatus: PaymentStatus.NOT_INITIATED,
    };
    vi.mocked(adminOrderRepository.findOrderDetailById).mockResolvedValue(quotedOrder as never);

    // 1. Invalid jump to COMPLETED rejected
    const badJump = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', staffCookie)
      .send({ targetStatus: OrderStatus.COMPLETED });
    expect(badJump.status).toBe(400);
    expect(badJump.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // 2. Unpaid order blocked from PROCESSING without override
    const unpaidBlocked = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', staffCookie)
      .send({ targetStatus: OrderStatus.PROCESSING });
    expect(unpaidBlocked.status).toBe(400);
    expect(unpaidBlocked.body.error.code).toBe('UNPAID_ORDER_BLOCKED');

    // 3. STAFF cannot grant unpaid override
    const staffOverride = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', staffCookie)
      .send({
        targetStatus: OrderStatus.PROCESSING,
        allowUnpaidOverride: true,
        unpaidOverrideReason: 'Cash on pickup',
      });
    expect(staffOverride.status).toBe(403);

    // 4. OWNER can grant audited unpaid override
    const ownerCookie = mockAdminSession(AdminRole.OWNER);
    vi.mocked(adminOrderRepository.updateOrderStatusAtomic).mockResolvedValue({
      id: orderId,
      orderNumber: quotedOrder.orderNumber,
      orderStatus: OrderStatus.PROCESSING,
      paymentStatus: quotedOrder.paymentStatus,
      unpaidPrintOverride: true,
    } as never);

    const ownerOverride = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', ownerCookie)
      .send({
        targetStatus: OrderStatus.PROCESSING,
        allowUnpaidOverride: true,
        unpaidOverrideReason: 'Approved cash payment on counter pickup',
      });
    expect(ownerOverride.status).toBe(200);
    expect(adminOrderRepository.updateOrderStatusAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        applyUnpaidOverride: true,
        unpaidOverrideReason: 'Approved cash payment on counter pickup',
      })
    );

    // 5. Cancellation requires a reason
    const cancelNoReason = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', ownerCookie)
      .send({ targetStatus: OrderStatus.CANCELLED });
    expect(cancelNoReason.status).toBe(400);
  });

  it('generates short-lived signed download URL for authorized admin and audits access', async () => {
    const cookie = mockAdminSession(AdminRole.STAFF);
    vi.mocked(adminOrderRepository.findOrderDocument).mockResolvedValue(
      baseOrder.documents[0] as never
    );
    vi.mocked(storageService.createSignedDownloadUrl).mockResolvedValue(
      'https://supabase.example.com/signed-download'
    );
    vi.mocked(adminOrderRepository.recordDocumentDownloadAudit).mockResolvedValue({} as never);

    const res = await request(app)
      .get(`/api/v1/admin/orders/${orderId}/documents/${docId}/signed-url`)
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.signedUrl).toBe('https://supabase.example.com/signed-download');
    expect(res.body.data.expiresInSeconds).toBe(600);
    expect(adminOrderRepository.recordDocumentDownloadAudit).toHaveBeenCalledTimes(1);
  });
});
