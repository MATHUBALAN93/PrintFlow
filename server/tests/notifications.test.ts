import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { AdminRole, NotificationStatus } from '@prisma/client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import * as resendConfig from '../src/config/resend';
import { signAdminSessionToken } from '../src/utils/crypto';
import * as adminRepository from '../src/repositories/admin.repository';
import * as notificationRepository from '../src/repositories/notification.repository';
import {
  renderEmailTemplate,
  type EmailTemplateKey,
} from '../src/templates/emailTemplates';
import * as notificationService from '../src/services/notification.service';

vi.mock('../src/repositories/admin.repository');
vi.mock('../src/repositories/notification.repository');

describe('Phase 6 Email Templates, Notification Logs & Retry', () => {
  const app = createApp();
  const shopId = '11111111-1111-1111-1111-111111111111';
  const ownerId = '22222222-2222-2222-2222-222222222222';
  const notifId = '99999999-9999-9999-9999-999999999999';

  const baseShop = {
    name: 'PrintFlow Shop',
    email: 'shop@example.com',
    phone: '+91 9876543210',
    address: '42 Station Road',
    businessHours: 'Mon-Sat 9 AM - 8 PM',
    pickupInstructions: 'Bring your Order ID',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all 8 required HTML email templates with branding, order ID, contact details, and escaped HTML', () => {
    const keys: EmailTemplateKey[] = [
      'ORDER_RECEIVED',
      'QUOTATION_GENERATED',
      'PAYMENT_RECEIVED',
      'ORDER_ACCEPTED_UNDER_PROCESS',
      'PRINTING_STARTED',
      'ORDER_READY_FOR_PICKUP',
      'ORDER_CANCELLED',
      'REFUND_INFORMATION',
    ];

    for (const key of keys) {
      const rendered = renderEmailTemplate(key, {
        shop: baseShop,
        customerName: '<script>alert("xss")</script> Meera',
        orderNumber: 'PF-20261225-0001',
        trackingUrl: 'https://print.example.com/track/abc',
        documentCount: 2,
        totalEstimatedPages: 120,
        quotationVersion: 1,
        totalAmountPaise: 25000,
        validUntil: new Date('2026-12-28T10:00:00Z'),
        gatewayPaymentId: 'pay_123',
        cancellationReason: 'Corrupt file',
        refundId: 'rfnd_123',
        refundReason: 'Order cancelled',
      });

      expect(rendered.subject).toContain('PF-20261225-0001');
      expect(rendered.html).toContain('PrintFlow Shop');
      expect(rendered.html).toContain('42 Station Road');
      expect(rendered.html).toContain('+91 9876543210');
      expect(rendered.html).not.toContain('<script>');
      expect(rendered.html).toContain('&lt;script&gt;');

      if (key === 'ORDER_READY_FOR_PICKUP') {
        expect(rendered.html).toContain(
          'Your print order is ready! You can collect your documents from our shop during business hours.'
        );
      }
    }
  });

  it('logs SENT on Resend success and FAILED gracefully on provider failure without throwing', async () => {
    vi.mocked(notificationRepository.createNotificationLog).mockResolvedValue({
      id: notifId,
    } as never);
    vi.mocked(notificationRepository.markNotificationSent).mockResolvedValue({} as never);
    vi.mocked(notificationRepository.markNotificationFailed).mockResolvedValue({} as never);

    // 1. Success
    vi.spyOn(resendConfig, 'getResendClient').mockReturnValueOnce({
      emails: {
        send: vi.fn().mockResolvedValue({ data: { id: 're_msg_123' }, error: null }),
      },
    } as never);

    const okResult = await notificationService.sendOrderEmailNotification({
      shopId,
      orderId: 'ord-1',
      recipientEmail: 'cust@example.com',
      templateKey: 'ORDER_RECEIVED',
      context: {
        shop: baseShop,
        customerName: 'Meera',
        orderNumber: 'PF-1',
      },
    });
    expect(okResult.status).toBe(NotificationStatus.SENT);
    expect(notificationRepository.markNotificationSent).toHaveBeenCalledWith(
      notifId,
      're_msg_123'
    );

    // 2. Failure does not throw
    vi.spyOn(resendConfig, 'getResendClient').mockReturnValueOnce({
      emails: {
        send: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'Resend rate limit exceeded' },
        }),
      },
    } as never);

    const failResult = await notificationService.sendOrderEmailNotification({
      shopId,
      orderId: 'ord-1',
      recipientEmail: 'cust@example.com',
      templateKey: 'ORDER_RECEIVED',
      context: {
        shop: baseShop,
        customerName: 'Meera',
        orderNumber: 'PF-1',
      },
    });
    expect(failResult.status).toBe(NotificationStatus.FAILED);
    expect(notificationRepository.markNotificationFailed).toHaveBeenCalledWith(
      notifId,
      'Resend rate limit exceeded'
    );
  });

  it('allows authenticated admin to retry FAILED email without changing order or payment state', async () => {
    const token = signAdminSessionToken({
      sub: ownerId,
      shopId,
      role: AdminRole.OWNER,
      jti: 'jti-1',
    });
    const cookie = `${env.COOKIE_NAME}=${token}`;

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

    vi.mocked(notificationRepository.findNotificationByIdForShop).mockResolvedValueOnce({
      id: notifId,
      shopId,
      orderId: 'ord-1',
      templateKey: 'ORDER_READY_FOR_PICKUP',
      recipientEmail: 'cust@example.com',
      subject: 'Ready',
      htmlBody: '<p>Ready</p>',
      status: NotificationStatus.FAILED,
      retryCount: 0,
      order: {
        shop: baseShop,
        customer: { fullName: 'Meera' },
        orderNumber: 'PF-1',
        totalEstimatedPages: 10,
        activeQuotation: null,
        cancellationReason: null,
      },
    } as never);
    vi.mocked(notificationRepository.incrementNotificationRetry).mockResolvedValueOnce({} as never);
    vi.mocked(notificationRepository.markNotificationSent).mockResolvedValueOnce({} as never);
    vi.mocked(notificationRepository.recordNotificationRetryAudit).mockResolvedValueOnce({} as never);
    vi.spyOn(resendConfig, 'getResendClient').mockReturnValueOnce({
      emails: {
        send: vi.fn().mockResolvedValue({ data: { id: 're_retry_ok' }, error: null }),
      },
    } as never);

    const retryRes = await request(app)
      .post(`/api/v1/admin/notifications/${notifId}/retry`)
      .set('Cookie', cookie);

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe(NotificationStatus.SENT);
    expect(notificationRepository.incrementNotificationRetry).toHaveBeenCalledWith(notifId);
  });
});
