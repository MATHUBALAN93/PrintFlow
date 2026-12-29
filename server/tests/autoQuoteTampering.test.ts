import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

const saved = vi.hoisted(() => vi.fn());
vi.mock('../src/config/prisma', () => ({ prisma: { adminUser: { findFirst: async () => ({ id: 'owner' }) } } }));
vi.mock('../src/repositories/adminOrder.repository', () => ({
  findOrderDetailById: async () => ({
    orderStatus: 'NEW',
    documents: [{ id: 'doc', originalFileName: 'a.pdf', actualPageCount: 10, selectedPageCount: 10, pageSelectionType: 'ALL', printSide: 'SINGLE_SIDED', printType: 'BLACK_AND_WHITE', paperSizeCode: 'A4', bindingCode: 'NONE', copies: 3 }],
  }),
  createQuotationVersionAtomic: saved,
}));
vi.mock('../src/repositories/upload.repository', () => ({
  findShopUploadConfigBySlug: async () => ({ id: 's1' }),
}));
vi.mock('../src/services/upload.service', async (original) => ({
  ...(await original<object>()),
  verifyDraftUploadSessionToken: () => ({ shopId: 's1', draftSessionId: 'd' }),
}));
vi.mock('../src/repositories/order.repository', () => ({
  findDraftDocumentsByIds: async () => [
    { id: '11111111-1111-4111-8111-111111111111', originalFileName: 'a.pdf', actualPageCount: 10 },
  ],
}));
vi.mock('../src/repositories/pricing.repository', () => ({
  getPricingConfiguration: async () => ({
    shop: {},
    pricingRules: [{ id: 'r', paperSizeCode: 'A4', printType: 'BLACK_AND_WHITE', printSide: 'SINGLE_SIDED', pricePerPagePaise: 200, minPages: 1, maxPages: null, isActive: true }],
    bindingOptions: [{ id: 'b', code: 'NONE', pricePerCopyPaise: 0, isActive: true }],
    bulkDiscountSlabs: [],
  }),
}));

import { createApp } from '../src/app';
import { createAutomaticQuotation } from '../src/services/autoQuote.service';

describe('estimate tampering', () => {
  it('ignores client-sent price and page counts', async () => {
    const res = await request(createApp()).post('/api/v1/orders/estimate').send({
      draftSessionToken: 'x'.repeat(40),
      totalAmountPaise: 1,
      documents: [{
        documentId: '11111111-1111-4111-8111-111111111111', printSide: 'SINGLE_SIDED',
        printType: 'BLACK_AND_WHITE', paperSizeCode: 'A4', bindingCode: 'NONE', copies: 2,
        pageSelectionType: 'ALL', actualPageCount: 1, selectedPageCount: 1, pricePerPagePaise: 1,
      }],
    });
    expect(res.body.data).toMatchObject({ payable: true, totalAmountPaise: 4000 });
  });
});

describe('automatic quotation', () => {
  it('saves a sent quotation at the shop rate', async () => {
    expect(await createAutomaticQuotation('s1', 'o1')).toBe(true);
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ totalAmountPaise: 6000, sendImmediately: true })
    );
  });
});
