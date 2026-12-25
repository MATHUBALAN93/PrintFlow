import { test, expect } from '@playwright/test';

const SHOP_CONFIG = {
  name: 'PrintFlow Test Shop',
  email: 'shop@example.com',
  phone: '+91 98765 43210',
  address: '12 Main Bazaar Road',
  businessHours: 'Mon-Sat: 9:00 AM - 8:30 PM',
  pickupInstructions: 'Bring your Order ID when collecting your documents.',
  supportsMixedPrint: true,
  maxFileSizeMb: 50,
  maxFilesPerOrder: 10,
  paperSizes: [
    { code: 'A4', label: 'A4' },
    { code: 'A3', label: 'A3' },
  ],
  bindingOptions: [
    { code: 'NONE', label: 'No Binding' },
    { code: 'SPIRAL', label: 'Spiral Binding' },
  ],
};

test.describe('PrintFlow End-to-End Customer & Admin Flows', () => {
  test('Customer Landing -> Order Wizard (multi-PDF + invalid file/range validation) -> Confirmation -> Token Tracking', async ({
    page,
  }) => {
    const trackingToken = 'a'.repeat(64);
    let uploadCallCount = 0;

    await page.route('**/api/v1/shop/config', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: SHOP_CONFIG }),
      });
    });

    await page.route('**/api/v1/uploads/session', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            draftSessionToken: 'draft-session-jwt-token',
            maxFileSizeMb: 50,
            maxFilesPerOrder: 10,
          },
        }),
      });
    });

    await page.route('**/api/v1/uploads/signed-url', async (route) => {
      uploadCallCount++;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            signedUrl: `https://storage.mock.local/upload-${uploadCallCount}`,
            token: 'tok',
            storagePath: `shops/s/quarantine/d/doc-${uploadCallCount}.pdf`,
            maxFileSizeMb: 50,
          },
        }),
      });
    });

    await page.route('https://storage.mock.local/**', async (route) => {
      await route.fulfill({ status: 200, body: 'ok' });
    });

    await page.route('**/api/v1/uploads/finalize', async (route) => {
      const idx = uploadCallCount;
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            documentId:
              idx === 1
                ? '11111111-1111-1111-1111-111111111111'
                : '22222222-2222-2222-2222-222222222222',
            originalFileName: idx === 1 ? 'thesis.pdf' : 'slides.pdf',
            fileSizeBytes: 2048,
            actualPageCount: idx === 1 ? 50 : 12,
          },
        }),
      });
    });

    await page.route('**/api/v1/orders', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            orderId: '33333333-3333-3333-3333-333333333333',
            orderNumber: 'PF-20261225-E2E001',
            trackingToken,
            trackingUrl: `http://127.0.0.1:3100/track/${trackingToken}`,
            totalEstimatedPages: 32,
          },
        }),
      });
    });

    await page.route(`**/api/v1/track/${trackingToken}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            orderNumber: 'PF-20261225-E2E001',
            orderStatus: 'QUOTATION_SENT',
            paymentStatus: 'NOT_INITIATED',
            totalEstimatedPages: 32,
            customerNotes: 'Spiral bind the thesis',
            cancellationReason: null,
            createdAt: new Date().toISOString(),
            completedAt: null,
            customer: {
              fullName: 'Arjun Mehta',
              email: 'arjun@example.com',
              phone: '+91 9876543210',
            },
            shop: SHOP_CONFIG,
            documents: [
              {
                id: '11111111-1111-1111-1111-111111111111',
                originalFileName: 'thesis.pdf',
                actualPageCount: 50,
                selectedPageCount: 10,
                pageSelectionType: 'CUSTOM',
                pageRanges: '1-10',
                printSide: 'DOUBLE_SIDED',
                printType: 'BLACK_AND_WHITE',
                colourPageRanges: null,
                paperSizeCode: 'A4',
                bindingCode: 'SPIRAL',
                copies: 2,
                documentNotes: null,
                status: 'ATTACHED',
              },
            ],
            activeQuotation: {
              id: '44444444-4444-4444-4444-444444444444',
              version: 1,
              status: 'SENT',
              subtotalPaise: 3000,
              discountPaise: 0,
              bindingTotalPaise: 6000,
              extraChargesPaise: 0,
              totalAmountPaise: 9000,
              adminAdjustmentNote: null,
              validUntil: new Date(Date.now() + 72 * 3600_000).toISOString(),
              sentAt: new Date().toISOString(),
              isExpired: false,
              lineItems: [
                {
                  id: 'li-1',
                  description: 'thesis.pdf (A4, DOUBLE_SIDED, BLACK_AND_WHITE)',
                  pageCount: 10,
                  copies: 2,
                  unitPricePaise: 150,
                  bindingFeePaise: 6000,
                  lineTotalPaise: 9000,
                },
              ],
            },
            canPay: true,
            statusHistory: [
              {
                id: 'h-1',
                fromStatus: null,
                toStatus: 'NEW',
                reason: 'Order submitted by customer',
                createdAt: new Date().toISOString(),
              },
            ],
          },
        }),
      });
    });

    // 1. Landing Page
    await page.goto('/');
    await expect(page.getByText('PrintFlow Test Shop').first()).toBeVisible();
    await page.getByRole('link', { name: 'Start Printing Order' }).click();
    await expect(page).toHaveURL(/\/order/);

    // 2. Step 1: Customer Details
    await page.getByLabel('Full Name').fill('Arjun Mehta');
    await page.getByLabel('Email Address').fill('arjun@example.com');
    await page.getByLabel('Phone Number').fill('+91 9876543210');
    await page.getByRole('button', { name: /Continue to Upload PDFs/i }).click();

    // 3. Step 2: Reject unsupported file + upload 2 genuine PDFs
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles([
      {
        name: 'bad.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not a pdf'),
      },
      {
        name: 'thesis.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%%EOF'),
      },
      {
        name: 'slides.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%%EOF'),
      },
    ]);

    await expect(page.getByText('Unsupported file format. Only PDF files are accepted.')).toBeVisible();
    await expect(page.getByText('50 pages')).toBeVisible();
    await expect(page.getByText('12 pages')).toBeVisible();
    await page.getByRole('button', { name: /Configure Printing Preferences/i }).click();

    // 4. Step 3: Validate invalid page range then valid custom range on first document (index 4 = Page Selection)
    const pageSelectionDropdowns = page.locator('select').nth(4);
    await pageSelectionDropdowns.selectOption('CUSTOM');
    const customRangeInput = page.getByPlaceholder('1-50');
    await customRangeInput.fill('1-99');
    await expect(page.getByText(/exceeds the document's 50 pages/i)).toBeVisible();
    await customRangeInput.fill('1-10');
    await expect(page.getByText('10 page(s) selected out of 50.')).toBeVisible();
    await page.getByRole('button', { name: /Review Order/i }).click();

    // 5. Step 4: Review & Submit
    await expect(
      page.getByText(/Final price will be confirmed by the shop owner/i)
    ).toBeVisible();
    await page.getByRole('button', { name: /Submit Order/i }).click();

    await expect(page.getByText('Order Submitted Successfully')).toBeVisible();
    await expect(page.getByText('PF-20261225-E2E001')).toBeVisible();

    // 6. Navigate to Tokenized Tracking
    await page.getByRole('link', { name: /Track Order Now/i }).click();
    await expect(page).toHaveURL(new RegExp(`/track/${trackingToken}`));
    await expect(page.getByText('PF-20261225-E2E001')).toBeVisible();
    await expect(page.getByRole('button', { name: /Pay ₹90\.00 Online/i })).toBeVisible();
  });

  test('Admin Auth Redirect, Login, Dashboard Summary & Order Detail', async ({ page }) => {
    let loggedIn = false;

    await page.route('**/api/v1/admin/auth/me', async (route) => {
      if (!loggedIn) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Auth required' },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            admin: {
              id: 'admin-1',
              shopId: 'shop-1',
              name: 'Shop Owner',
              email: 'owner@example.com',
              role: 'OWNER',
              shop: { id: 'shop-1', slug: 'main-shop', name: 'PrintFlow Test Shop' },
            },
          },
        }),
      });
    });

    await page.route('**/api/v1/admin/auth/login', async (route) => {
      loggedIn = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            admin: {
              id: 'admin-1',
              shopId: 'shop-1',
              name: 'Shop Owner',
              email: 'owner@example.com',
              role: 'OWNER',
              shop: { id: 'shop-1', slug: 'main-shop', name: 'PrintFlow Test Shop' },
            },
          },
        }),
      });
    });

    await page.route('**/api/v1/admin/dashboard/summary', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            cards: {
              totalToday: 4,
              newCount: 1,
              quotationsPending: 2,
              paymentsPending: 1,
              paidCount: 1,
              processingCount: 1,
              readyForPickupCount: 0,
              completedCount: 5,
            },
            recentOrders: [
              {
                id: '55555555-5555-5555-5555-555555555555',
                orderNumber: 'PF-20261225-ADMIN1',
                orderStatus: 'NEW',
                paymentStatus: 'NOT_INITIATED',
                totalEstimatedPages: 150,
                createdAt: new Date().toISOString(),
                customer: {
                  fullName: 'Meera Nair',
                  phone: '+91 9811122233',
                  email: 'meera@example.com',
                },
                activeQuotation: null,
                _count: { documents: 1 },
              },
            ],
          },
        }),
      });
    });

    // Unauthenticated /admin redirects to /admin/login
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/login/);

    // Log in
    await page.getByLabel('Email Address').fill('owner@example.com');
    await page.getByLabel('Password').fill('ChangeMeBeforeUse!123');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByText('Total Orders Today')).toBeVisible();
    await expect(page.getByText('PF-20261225-ADMIN1')).toBeVisible();
  });
});
