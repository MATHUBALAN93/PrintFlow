import { NotificationStatus } from '@prisma/client';
import { env } from '../config/env';
import { getResendClient } from '../config/resend';
import * as notificationRepository from '../repositories/notification.repository';
import {
  renderEmailTemplate,
  type EmailTemplateContext,
  type EmailTemplateKey,
} from '../templates/emailTemplates';
import { createBadRequestError, createNotFoundError } from '../utils/errors';

async function dispatchHtmlEmail(params: {
  logId: string;
  recipientEmail: string;
  subject: string;
  html: string;
}) {
  const resend = getResendClient();
  if (!resend) {
    const msg = 'RESEND_API_KEY is not configured.';
    await notificationRepository.markNotificationFailed(params.logId, msg);
    return { status: NotificationStatus.FAILED, errorMessage: msg };
  }

  try {
    const response = await resend.emails.send({
      from: env.EMAIL_FROM,
      to: [params.recipientEmail],
      subject: params.subject,
      html: params.html,
    });

    if (response.error) {
      const msg = response.error.message || 'Resend rejected the email request.';
      await notificationRepository.markNotificationFailed(params.logId, msg);
      return { status: NotificationStatus.FAILED, errorMessage: msg };
    }

    const messageId = response.data?.id ?? null;
    await notificationRepository.markNotificationSent(params.logId, messageId);
    return { status: NotificationStatus.SENT, providerMessageId: messageId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected email delivery failure.';
    await notificationRepository.markNotificationFailed(params.logId, msg);
    return { status: NotificationStatus.FAILED, errorMessage: msg };
  }
}

/**
 * Renders, logs, and dispatches an order email notification.
 * Never throws on email provider failures so core order/payment transactions stay intact.
 */
export async function sendOrderEmailNotification(params: {
  shopId: string;
  orderId: string;
  recipientEmail: string;
  templateKey: EmailTemplateKey;
  context: EmailTemplateContext;
}) {
  const { subject, html } = renderEmailTemplate(params.templateKey, params.context);

  const log = await notificationRepository.createNotificationLog({
    shopId: params.shopId,
    orderId: params.orderId,
    templateKey: params.templateKey,
    recipientEmail: params.recipientEmail,
    subject,
    htmlBody: html,
  });

  const delivery = await dispatchHtmlEmail({
    logId: log.id,
    recipientEmail: params.recipientEmail,
    subject,
    html,
  });

  return {
    logId: log.id,
    ...delivery,
  };
}

/**
 * Sends a notification using orderId lookup (used by quotation/status/payment hooks).
 * Best-effort: never propagates delivery errors to caller.
 */
export async function sendNotificationByOrderId(params: {
  orderId: string;
  templateKey: EmailTemplateKey;
  overrides?: Partial<EmailTemplateContext>;
}) {
  try {
    const order = await notificationRepository.findOrderContextForNotification(params.orderId);
    if (!order) return null;

    const context: EmailTemplateContext = {
      shop: {
        name: order.shop.name,
        email: order.shop.email,
        phone: order.shop.phone,
        address: order.shop.address,
        businessHours: order.shop.businessHours,
        pickupInstructions: order.shop.pickupInstructions,
      },
      customerName: order.customer.fullName,
      orderNumber: order.orderNumber,
      documentCount: order._count.documents,
      totalEstimatedPages: order.totalEstimatedPages,
      quotationVersion: order.activeQuotation?.version,
      totalAmountPaise: order.activeQuotation?.totalAmountPaise,
      validUntil: order.activeQuotation?.validUntil,
      cancellationReason: order.cancellationReason ?? undefined,
      trackingUrl: `${env.APP_BASE_URL}/track`,
      ...params.overrides,
    };

    return await sendOrderEmailNotification({
      shopId: order.shopId,
      orderId: order.id,
      recipientEmail: order.customer.email,
      templateKey: params.templateKey,
      context,
    });
  } catch {
    return null;
  }
}

/**
 * Retries a FAILED email notification without altering order status or payments.
 */
export async function retryFailedNotification(
  shopId: string,
  notificationId: string,
  adminUserId: string,
  ipAddress?: string
) {
  const existing = await notificationRepository.findNotificationByIdForShop(
    shopId,
    notificationId
  );

  if (!existing) {
    throw createNotFoundError('Notification log not found.', 'NOTIFICATION_NOT_FOUND');
  }

  if (existing.status === NotificationStatus.SENT) {
    throw createBadRequestError(
      'This email has already been delivered successfully.',
      undefined,
      'ALREADY_SENT'
    );
  }

  await notificationRepository.incrementNotificationRetry(existing.id);

  let subject = existing.subject;
  let html = existing.htmlBody;

  if (!html) {
    const rendered = renderEmailTemplate(existing.templateKey as EmailTemplateKey, {
      shop: existing.order.shop,
      customerName: existing.order.customer.fullName,
      orderNumber: existing.order.orderNumber,
      totalEstimatedPages: existing.order.totalEstimatedPages,
      totalAmountPaise: existing.order.activeQuotation?.totalAmountPaise,
      quotationVersion: existing.order.activeQuotation?.version,
      validUntil: existing.order.activeQuotation?.validUntil,
      cancellationReason: existing.order.cancellationReason ?? undefined,
      trackingUrl: `${env.APP_BASE_URL}/track`,
    });
    subject = rendered.subject;
    html = rendered.html;
  }

  const delivery = await dispatchHtmlEmail({
    logId: existing.id,
    recipientEmail: existing.recipientEmail,
    subject,
    html,
  });

  try {
    await notificationRepository.recordNotificationRetryAudit({
      shopId,
      adminUserId,
      notificationId: existing.id,
      orderId: existing.orderId,
      templateKey: existing.templateKey,
      outcome: delivery.status,
      ipAddress,
    });
  } catch {
    // Audit write is best-effort
  }

  return {
    notificationId: existing.id,
    ...delivery,
  };
}
