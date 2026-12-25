import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';

export async function createNotificationLog(params: {
  shopId: string;
  orderId: string;
  templateKey: string;
  recipientEmail: string;
  subject: string;
  htmlBody: string;
}) {
  return prisma.notificationLog.create({
    data: {
      shopId: params.shopId,
      orderId: params.orderId,
      channel: NotificationChannel.EMAIL,
      templateKey: params.templateKey,
      recipientEmail: params.recipientEmail,
      subject: params.subject,
      htmlBody: params.htmlBody,
      status: NotificationStatus.PENDING,
    },
  });
}

export async function markNotificationSent(logId: string, providerMessageId: string | null) {
  return prisma.notificationLog.update({
    where: { id: logId },
    data: {
      status: NotificationStatus.SENT,
      providerMessageId,
      errorMessage: null,
      sentAt: new Date(),
    },
  });
}

export async function markNotificationFailed(logId: string, errorMessage: string) {
  return prisma.notificationLog.update({
    where: { id: logId },
    data: {
      status: NotificationStatus.FAILED,
      errorMessage: errorMessage.slice(0, 1000),
    },
  });
}

export async function findNotificationByIdForShop(shopId: string, notificationId: string) {
  return prisma.notificationLog.findFirst({
    where: { id: notificationId, shopId },
    include: {
      order: {
        include: {
          customer: true,
          shop: true,
          activeQuotation: true,
        },
      },
    },
  });
}

export async function incrementNotificationRetry(logId: string) {
  return prisma.notificationLog.update({
    where: { id: logId },
    data: {
      retryCount: { increment: 1 },
      status: NotificationStatus.PENDING,
      errorMessage: null,
    },
  });
}

export async function findOrderContextForNotification(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      shop: true,
      activeQuotation: true,
      _count: { select: { documents: true } },
    },
  });
}

export async function recordNotificationRetryAudit(params: {
  shopId: string;
  adminUserId: string;
  notificationId: string;
  orderId: string;
  templateKey: string;
  outcome: NotificationStatus;
  ipAddress?: string;
}) {
  return prisma.auditLog.create({
    data: {
      shopId: params.shopId,
      actorAdminId: params.adminUserId,
      action: 'NOTIFICATION_RETRIED',
      entityType: 'NotificationLog',
      entityId: params.notificationId,
      metadata: {
        orderId: params.orderId,
        templateKey: params.templateKey,
        outcome: params.outcome,
      } as Prisma.InputJsonValue,
      ipAddress: params.ipAddress,
    },
  });
}
