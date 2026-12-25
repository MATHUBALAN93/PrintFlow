import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import {
  AdminRole,
  DocumentStatus,
  OrderStatus,
  PaymentStatus,
  RetentionAction,
} from '@prisma/client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { signAdminSessionToken } from '../src/utils/crypto';
import * as adminRepository from '../src/repositories/admin.repository';
import * as reportRepository from '../src/repositories/report.repository';
import * as retentionRepository from '../src/repositories/retention.repository';
import * as storageService from '../src/services/storage.service';
import { buildOrdersExcelBuffer } from '../src/services/report.service';
import { runDocumentRetentionForShop } from '../src/services/retention.service';

vi.mock('../src/repositories/admin.repository');
vi.mock('../src/repositories/report.repository');
vi.mock('../src/repositories/retention.repository');
vi.mock('../src/services/storage.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/storage.service')>();
  return {
    ...actual,
    deleteObject: vi.fn(),
  };
});

describe('Phase 7 ExcelJS Reports & 48-Hour Document Retention', () => {
  const app = createApp();
  const shopId = '11111111-1111-1111-1111-111111111111';
  const ownerId = '22222222-2222-2222-2222-222222222222';

  beforeEach(() => {
    vi.clearAllMocks();
    env.CRON_SECRET = 'test-cron-secret-value';
  });

  it('generates valid ExcelJS workbook with all 12 required columns and streams via admin endpoint', async () => {
    const sampleOrders = [
      {
        orderNumber: 'PF-20261225-0001',
        orderStatus: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        createdAt: new Date('2026-12-20T10:00:00Z'),
        completedAt: new Date('2026-12-21T14:30:00Z'),
        customer: {
          fullName: 'Ananya Sen',
          email: 'ananya@example.com',
          phone: '+91 9876543210',
        },
        documents: [
          { originalFileName: 'chapter1.pdf', selectedPageCount: 120, copies: 2 },
          { originalFileName: 'appendix.pdf', selectedPageCount: 30, copies: 1 },
        ],
        activeQuotation: { totalAmountPaise: 45050 },
      },
    ];

    const buffer = await buildOrdersExcelBuffer(sampleOrders);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    const sheet = wb.getWorksheet('Orders Report');
    expect(sheet).toBeDefined();
    expect(sheet!.getRow(1).values).toEqual([
      undefined,
      'Order ID',
      'Customer Name',
      'Email',
      'Phone Number',
      'Document Names',
      'Page Count',
      'Total Copies',
      'Quotation Amount (INR)',
      'Payment Status',
      'Printing Status',
      'Order Creation Date',
      'Completion Date',
    ]);

    const dataRow = sheet!.getRow(2);
    expect(dataRow.getCell(1).value).toBe('PF-20261225-0001');
    expect(dataRow.getCell(2).value).toBe('Ananya Sen');
    expect(dataRow.getCell(5).value).toBe('chapter1.pdf, appendix.pdf');
    expect(dataRow.getCell(6).value).toBe(150);
    expect(dataRow.getCell(7).value).toBe(3);
    expect(dataRow.getCell(8).value).toBe(450.5);

    // Unauthenticated export blocked
    const unauthRes = await request(app).get('/api/v1/admin/reports/orders.xlsx');
    expect(unauthRes.status).toBe(401);

    // Authenticated export returns xlsx stream
    const token = signAdminSessionToken({
      sub: ownerId,
      shopId,
      role: AdminRole.OWNER,
      jti: 'jti-1',
    });
    vi.mocked(adminRepository.findActiveSessionByTokenHash).mockResolvedValue({
      id: 'sess-1',
      adminUserId: ownerId,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 86400_000),
      revokedAt: null,
      adminUser: {
        id: ownerId,
        shopId,
        name: 'Owner',
        email: 'owner@example.com',
        role: AdminRole.OWNER,
        isActive: true,
        shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
      },
    } as never);
    vi.mocked(reportRepository.findOrdersForExcelReport).mockResolvedValueOnce(
      sampleOrders as never
    );

    const exportRes = await request(app)
      .get('/api/v1/admin/reports/orders.xlsx?orderStatus=COMPLETED')
      .set('Cookie', `${env.COOKIE_NAME}=${token}`);

    expect(exportRes.status).toBe(200);
    expect(exportRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  });

  it('deletes eligible docs after 48 hours while protecting recent, active, retained, and disputed docs', async () => {
    const now = new Date('2026-12-25T12:00:00Z');
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);

    vi.mocked(retentionRepository.findShopRetentionSettings).mockResolvedValueOnce({
      id: shopId,
      slug: 'main-shop',
      completedRetentionHours: 48,
      cancelledRetentionHours: 48,
    });

    vi.mocked(retentionRepository.findCandidateDocumentsForRetention).mockResolvedValueOnce([
      // 1. Eligible completed (>48h ago)
      {
        id: 'doc-delete-completed',
        storagePath: 'shops/s/orders/o1/d1.pdf',
        status: DocumentStatus.ATTACHED,
        retainIndefinitely: false,
        createdAt: hoursAgo(80),
        order: {
          id: 'o1',
          orderNumber: 'PF-1',
          orderStatus: OrderStatus.COMPLETED,
          paymentStatus: PaymentStatus.PAID,
          completedAt: hoursAgo(50),
          cancelledAt: null,
          updatedAt: hoursAgo(50),
        },
      },
      // 2. Recent completed (<48h ago) -> keep
      {
        id: 'doc-recent-completed',
        storagePath: 'shops/s/orders/o2/d2.pdf',
        status: DocumentStatus.ATTACHED,
        retainIndefinitely: false,
        createdAt: hoursAgo(30),
        order: {
          id: 'o2',
          orderNumber: 'PF-2',
          orderStatus: OrderStatus.COMPLETED,
          paymentStatus: PaymentStatus.PAID,
          completedAt: hoursAgo(20),
          cancelledAt: null,
          updatedAt: hoursAgo(20),
        },
      },
      // 3. Retained indefinitely -> keep & log SKIPPED_RETAINED
      {
        id: 'doc-retained',
        storagePath: 'shops/s/orders/o3/d3.pdf',
        status: DocumentStatus.RETAINED,
        retainIndefinitely: true,
        createdAt: hoursAgo(120),
        order: {
          id: 'o3',
          orderNumber: 'PF-3',
          orderStatus: OrderStatus.COMPLETED,
          paymentStatus: PaymentStatus.PAID,
          completedAt: hoursAgo(100),
          cancelledAt: null,
          updatedAt: hoursAgo(100),
        },
      },
      // 4. Refund dispute (REFUND_PENDING) -> keep & log SKIPPED_ACTIVE_DISPUTE
      {
        id: 'doc-dispute',
        storagePath: 'shops/s/orders/o4/d4.pdf',
        status: DocumentStatus.ATTACHED,
        retainIndefinitely: false,
        createdAt: hoursAgo(120),
        order: {
          id: 'o4',
          orderNumber: 'PF-4',
          orderStatus: OrderStatus.CANCELLED,
          paymentStatus: PaymentStatus.REFUND_PENDING,
          completedAt: null,
          cancelledAt: hoursAgo(72),
          updatedAt: hoursAgo(72),
        },
      },
      // 5. Active order safeguard -> keep
      {
        id: 'doc-active',
        storagePath: 'shops/s/orders/o5/d5.pdf',
        status: DocumentStatus.ATTACHED,
        retainIndefinitely: false,
        createdAt: hoursAgo(200),
        order: {
          id: 'o5',
          orderNumber: 'PF-5',
          orderStatus: OrderStatus.PROCESSING,
          paymentStatus: PaymentStatus.PAID,
          completedAt: null,
          cancelledAt: null,
          updatedAt: hoursAgo(200),
        },
      },
      // 6. Expired orphan draft (>24h) -> delete
      {
        id: 'doc-orphan',
        storagePath: 'shops/s/drafts/s1/d6.pdf',
        status: DocumentStatus.DRAFT_UPLOADED,
        retainIndefinitely: false,
        createdAt: hoursAgo(30),
        order: null,
      },
    ] as never);

    vi.mocked(storageService.deleteObject).mockResolvedValue(undefined);
    vi.mocked(retentionRepository.markDocumentDeletedAndLog).mockResolvedValue(undefined);
    vi.mocked(retentionRepository.logRetentionEvent).mockResolvedValue({} as never);

    const summary = await runDocumentRetentionForShop(shopId, now);

    expect(summary.scanned).toBe(6);
    expect(summary.deleted).toBe(2);
    expect(summary.skippedNotExpired).toBe(1);
    expect(summary.skippedRetained).toBe(1);
    expect(summary.skippedDispute).toBe(1);
    expect(summary.skippedActiveOrder).toBe(1);
    expect(storageService.deleteObject).toHaveBeenCalledTimes(2);
    expect(retentionRepository.logRetentionEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        orderDocumentId: 'doc-retained',
        action: RetentionAction.SKIPPED_RETAINED,
      })
    );
    expect(retentionRepository.logRetentionEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        orderDocumentId: 'doc-dispute',
        action: RetentionAction.SKIPPED_ACTIVE_DISPUTE,
      })
    );
  });

  it('protects internal cron retention endpoint with X-Cron-Secret', async () => {
    const badRes = await request(app)
      .post('/api/v1/internal/jobs/retention')
      .set('x-cron-secret', 'wrong-secret');
    expect(badRes.status).toBe(401);

    vi.mocked(retentionRepository.findAllShopsRetentionSettings).mockResolvedValueOnce([]);
    const okRes = await request(app)
      .post('/api/v1/internal/jobs/retention')
      .set('x-cron-secret', 'test-cron-secret-value');
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.results).toEqual([]);
  });
});
