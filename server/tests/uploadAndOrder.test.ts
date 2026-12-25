import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { DocumentStatus, OrderStatus, PaymentStatus } from '@prisma/client';
import { createApp } from '../src/app';
import * as uploadRepository from '../src/repositories/upload.repository';
import * as orderRepository from '../src/repositories/order.repository';
import * as storageService from '../src/services/storage.service';
import * as notificationService from '../src/services/notification.service';

vi.mock('../src/repositories/upload.repository');
vi.mock('../src/repositories/order.repository');
vi.mock('../src/services/notification.service', () => ({
  sendOrderEmailNotification: vi.fn().mockResolvedValue({ status: 'SENT' }),
  sendNotificationByOrderId: vi.fn().mockResolvedValue({ status: 'SENT' }),
}));
vi.mock('../src/services/storage.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/storage.service')>();
  return {
    ...actual,
    createSignedUploadUrl: vi.fn(),
    downloadObjectBuffer: vi.fn(),
    moveObject: vi.fn(),
    deleteObject: vi.fn(),
  };
});

async function makePdfBuffer(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}

describe('Phase 3 Upload, Order Submission & Tracking Security', () => {
  const app = createApp();
  const shopId = '11111111-1111-1111-1111-111111111111';

  const mockShopConfig = {
    id: shopId,
    slug: 'main-shop',
    name: 'PrintFlow Shop',
    email: 'shop@example.com',
    phone: '+910000000000',
    address: '123 Main Street',
    businessHours: '9 AM - 8 PM',
    pickupInstructions: 'Bring Order ID',
    maxFileSizeMb: 50,
    maxFilesPerOrder: 10,
    supportsMixedPrint: true,
    bindingOptions: [
      { code: 'NONE', label: 'No Binding' },
      { code: 'SPIRAL', label: 'Spiral Binding' },
    ],
    pricingRules: [
      { paperSizeCode: 'A4', paperSizeLabel: 'A4' },
      { paperSizeCode: 'A3', paperSizeLabel: 'A3' },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(uploadRepository.findShopUploadConfigBySlug).mockResolvedValue(mockShopConfig);
  });

  it('issues upload session, finalizes multiple valid PDFs, and rejects non-PDF content', async () => {
    const sessionRes = await request(app).post('/api/v1/uploads/session');
    expect(sessionRes.status).toBe(201);
    const { draftSessionToken } = sessionRes.body.data;
    expect(typeof draftSessionToken).toBe('string');

    vi.mocked(uploadRepository.countDraftDocumentsForSession).mockResolvedValue(0);
    vi.mocked(storageService.createSignedUploadUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/signed-put',
      token: 'tok',
      path: 'shops/111/quarantine/abc/doc.pdf',
    });

    const signedRes = await request(app)
      .post('/api/v1/uploads/signed-url')
      .send({
        draftSessionToken,
        fileName: 'lecture-notes.pdf',
        fileSizeBytes: 2048,
        mimeType: 'application/pdf',
      });

    expect(signedRes.status).toBe(200);
    const { storagePath } = signedRes.body.data;

    // 1. Valid PDF finalize
    const pdfBuf = await makePdfBuffer(7);
    vi.mocked(storageService.downloadObjectBuffer).mockResolvedValueOnce(pdfBuf);
    vi.mocked(storageService.moveObject).mockResolvedValueOnce(undefined);
    vi.mocked(uploadRepository.createDraftDocument).mockResolvedValueOnce({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      shopId,
      orderId: null,
      draftSessionId: 'draft',
      originalFileName: 'lecture-notes.pdf',
      storageBucket: 'printflow-documents',
      storagePath: 'shops/.../drafts/...',
      mimeType: 'application/pdf',
      fileSizeBytes: BigInt(pdfBuf.length),
      actualPageCount: 7,
      pageSelectionType: 'ALL',
      pageRanges: null,
      selectedPageCount: 7,
      printSide: 'SINGLE_SIDED',
      printType: 'BLACK_AND_WHITE',
      colourPageRanges: null,
      paperSizeCode: 'A4',
      bindingCode: 'NONE',
      copies: 1,
      documentNotes: null,
      status: DocumentStatus.DRAFT_UPLOADED,
      retainIndefinitely: false,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const finalizeRes = await request(app)
      .post('/api/v1/uploads/finalize')
      .send({
        draftSessionToken,
        storagePath,
        originalFileName: 'lecture-notes.pdf',
      });

    expect(finalizeRes.status).toBe(201);
    expect(finalizeRes.body.data.actualPageCount).toBe(7);

    // 2. Spoofed non-PDF finalize deletes quarantine file immediately
    vi.mocked(storageService.downloadObjectBuffer).mockResolvedValueOnce(
      Buffer.from('not really a pdf')
    );
    vi.mocked(storageService.deleteObject).mockResolvedValueOnce(undefined);

    const invalidRes = await request(app)
      .post('/api/v1/uploads/finalize')
      .send({
        draftSessionToken,
        storagePath,
        originalFileName: 'malware.pdf',
      });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('INVALID_PDF_FORMAT');
    expect(storageService.deleteObject).toHaveBeenCalledWith(storagePath);
  });

  it('creates an order with multiple PDFs, multiple copies, and custom page ranges, and rejects invalid ranges', async () => {
    const sessionRes = await request(app).post('/api/v1/uploads/session');
    const { draftSessionToken } = sessionRes.body.data;

    const doc1Id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const doc2Id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    vi.mocked(orderRepository.findDraftDocumentsByIds).mockResolvedValue([
      {
        id: doc1Id,
        shopId,
        orderId: null,
        draftSessionId: 's',
        originalFileName: 'book.pdf',
        storageBucket: 'b',
        storagePath: `shops/${shopId}/drafts/s/${doc1Id}.pdf`,
        mimeType: 'application/pdf',
        fileSizeBytes: BigInt(1000),
        actualPageCount: 50,
        pageSelectionType: 'ALL',
        pageRanges: null,
        selectedPageCount: 50,
        printSide: 'SINGLE_SIDED',
        printType: 'BLACK_AND_WHITE',
        colourPageRanges: null,
        paperSizeCode: 'A4',
        bindingCode: 'NONE',
        copies: 1,
        documentNotes: null,
        status: DocumentStatus.DRAFT_UPLOADED,
        retainIndefinitely: false,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: doc2Id,
        shopId,
        orderId: null,
        draftSessionId: 's',
        originalFileName: 'slides.pdf',
        storageBucket: 'b',
        storagePath: `shops/${shopId}/drafts/s/${doc2Id}.pdf`,
        mimeType: 'application/pdf',
        fileSizeBytes: BigInt(500),
        actualPageCount: 10,
        pageSelectionType: 'ALL',
        pageRanges: null,
        selectedPageCount: 10,
        printSide: 'SINGLE_SIDED',
        printType: 'BLACK_AND_WHITE',
        colourPageRanges: null,
        paperSizeCode: 'A4',
        bindingCode: 'NONE',
        copies: 1,
        documentNotes: null,
        status: DocumentStatus.DRAFT_UPLOADED,
        retainIndefinitely: false,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    // Invalid page range exceeds 50 pages
    const badRangeRes = await request(app)
      .post('/api/v1/orders')
      .send({
        draftSessionToken,
        customer: { fullName: 'Asha Rao', email: 'asha@example.com', phone: '+91 9876543210' },
        documents: [
          {
            documentId: doc1Id,
            printSide: 'DOUBLE_SIDED',
            printType: 'BLACK_AND_WHITE',
            paperSizeCode: 'A4',
            bindingCode: 'SPIRAL',
            copies: 2,
            pageSelectionType: 'CUSTOM',
            pageRanges: '1-60',
          },
          {
            documentId: doc2Id,
            printSide: 'SINGLE_SIDED',
            printType: 'COLOUR',
            paperSizeCode: 'A3',
            bindingCode: 'NONE',
            copies: 1,
            pageSelectionType: 'ALL',
          },
        ],
      });

    expect(badRangeRes.status).toBe(400);
    expect(badRangeRes.body.error.code).toBe('INVALID_PAGE_RANGE');

    // Valid order submission: doc1 (1-10, 21-25 = 15 pages * 2 copies = 30) + doc2 (10 * 3 copies = 30) = 60
    vi.mocked(storageService.moveObject).mockResolvedValue(undefined);
    vi.mocked(orderRepository.createOrderAtomic).mockResolvedValue({
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      shopId,
      customerId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      orderNumber: 'PF-20261223-ABCDEF',
      trackingTokenHash: 'hash',
      orderStatus: OrderStatus.NEW,
      paymentStatus: PaymentStatus.NOT_INITIATED,
      activeQuotationId: null,
      totalEstimatedPages: 60,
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
    });

    const okRes = await request(app)
      .post('/api/v1/orders')
      .send({
        draftSessionToken,
        customer: { fullName: 'Asha Rao', email: 'asha@example.com', phone: '+91 9876543210' },
        documents: [
          {
            documentId: doc1Id,
            printSide: 'DOUBLE_SIDED',
            printType: 'BLACK_AND_WHITE',
            paperSizeCode: 'A4',
            bindingCode: 'SPIRAL',
            copies: 2,
            pageSelectionType: 'CUSTOM',
            pageRanges: '1-10, 21-25',
          },
          {
            documentId: doc2Id,
            printSide: 'SINGLE_SIDED',
            printType: 'COLOUR',
            paperSizeCode: 'A3',
            bindingCode: 'NONE',
            copies: 3,
            pageSelectionType: 'ALL',
          },
        ],
      });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.totalEstimatedPages).toBe(60);
    expect(okRes.body.data.trackingToken).toMatch(/^[a-f0-9]{64}$/);
    expect(notificationService.sendOrderEmailNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: 'ORDER_RECEIVED',
      })
    );
  });

  it('protects customer tracking with 64-hex token validation and sanitized responses', async () => {
    // Reject short / guessable order IDs
    const shortRes = await request(app).get('/api/v1/track/PF-2026-0001');
    expect(shortRes.status).toBe(400);

    // Unknown valid-length token returns 404
    const missingToken = 'a'.repeat(64);
    vi.mocked(orderRepository.findOrderByTrackingTokenHash).mockResolvedValueOnce(null);
    const notFoundRes = await request(app).get(`/api/v1/track/${missingToken}`);
    expect(notFoundRes.status).toBe(404);

    // Valid token returns sanitized order without internal storagePath or adminNotes
    vi.mocked(orderRepository.findOrderByTrackingTokenHash).mockResolvedValueOnce({
      id: 'order-id',
      shopId,
      customerId: 'cust-id',
      orderNumber: 'PF-20261223-123456',
      trackingTokenHash: 'hash',
      orderStatus: OrderStatus.NEW,
      paymentStatus: PaymentStatus.NOT_INITIATED,
      activeQuotationId: null,
      totalEstimatedPages: 20,
      customerNotes: 'Bind tightly',
      adminNotes: 'SECRET INTERNAL NOTE',
      cancellationReason: null,
      unpaidPrintOverride: false,
      unpaidOverrideReason: null,
      sourceChannel: null,
      completedAt: null,
      cancelledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      customer: { fullName: 'Ravi', email: 'ravi@example.com', phone: '9876543210' },
      shop: {
        name: 'PrintFlow Shop',
        email: 'shop@example.com',
        phone: '+910000000000',
        address: 'Main Street',
        businessHours: '9-8',
        pickupInstructions: 'Bring ID',
      },
      documents: [
        {
          id: 'doc-1',
          originalFileName: 'report.pdf',
          actualPageCount: 20,
          selectedPageCount: 20,
          pageSelectionType: 'ALL',
          pageRanges: null,
          printSide: 'SINGLE_SIDED',
          printType: 'BLACK_AND_WHITE',
          colourPageRanges: null,
          paperSizeCode: 'A4',
          bindingCode: 'NONE',
          copies: 1,
          documentNotes: null,
          status: DocumentStatus.ATTACHED,
        },
      ],
      activeQuotation: null,
      statusHistory: [],
    } as never);

    const validToken = 'b'.repeat(64);
    const okRes = await request(app).get(`/api/v1/track/${validToken}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.orderNumber).toBe('PF-20261223-123456');
    expect(okRes.body.data.adminNotes).toBeUndefined();
    expect(okRes.body.data.documents[0].storagePath).toBeUndefined();
  });
});
