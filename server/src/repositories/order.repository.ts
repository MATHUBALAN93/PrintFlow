import {
  DocumentStatus,
  OrderStatus,
  PageSelectionType,
  PaymentStatus,
  PrintSide,
  PrintType,
  StatusActorType,
} from '@prisma/client';
import { prisma } from '../config/prisma';

export async function findDraftDocumentsByIds(
  shopId: string,
  draftSessionId: string,
  documentIds: string[]
) {
  return prisma.orderDocument.findMany({
    where: {
      shopId,
      draftSessionId,
      status: DocumentStatus.DRAFT_UPLOADED,
      id: { in: documentIds },
    },
  });
}

export interface CreateOrderDocumentUpdate {
  documentId: string;
  finalStoragePath: string;
  printSide: PrintSide;
  printType: PrintType;
  paperSizeCode: string;
  bindingCode: string;
  copies: number;
  pageSelectionType: PageSelectionType;
  pageRanges: string | null;
  colourPageRanges: string | null;
  selectedPageCount: number;
  documentNotes: string | null;
}

export async function createOrderAtomic(params: {
  orderId: string;
  shopId: string;
  orderNumber: string;
  trackingTokenHash: string;
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  totalEstimatedPages: number;
  customerNotes: string | null;
  sourceChannel: string | null;
  documents: CreateOrderDocumentUpdate[];
}) {
  return prisma.$transaction(async (tx) => {
    const normalizedEmail = params.customer.email.toLowerCase();
    let customer = await tx.customer.findFirst({
      where: {
        shopId: params.shopId,
        email: normalizedEmail,
        phone: params.customer.phone,
      },
    });

    if (!customer) {
      customer = await tx.customer.create({
        data: {
          shopId: params.shopId,
          fullName: params.customer.fullName,
          email: normalizedEmail,
          phone: params.customer.phone,
        },
      });
    } else if (customer.fullName !== params.customer.fullName) {
      customer = await tx.customer.update({
        where: { id: customer.id },
        data: { fullName: params.customer.fullName },
      });
    }

    const order = await tx.order.create({
      data: {
        id: params.orderId,
        shopId: params.shopId,
        customerId: customer.id,
        orderNumber: params.orderNumber,
        trackingTokenHash: params.trackingTokenHash,
        orderStatus: OrderStatus.NEW,
        paymentStatus: PaymentStatus.NOT_INITIATED,
        totalEstimatedPages: params.totalEstimatedPages,
        customerNotes: params.customerNotes,
        sourceChannel: params.sourceChannel,
      },
    });

    for (const doc of params.documents) {
      await tx.orderDocument.update({
        where: { id: doc.documentId },
        data: {
          orderId: order.id,
          storagePath: doc.finalStoragePath,
          status: DocumentStatus.ATTACHED,
          printSide: doc.printSide,
          printType: doc.printType,
          paperSizeCode: doc.paperSizeCode,
          bindingCode: doc.bindingCode,
          copies: doc.copies,
          pageSelectionType: doc.pageSelectionType,
          pageRanges: doc.pageRanges,
          colourPageRanges: doc.colourPageRanges,
          selectedPageCount: doc.selectedPageCount,
          documentNotes: doc.documentNotes,
        },
      });
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: null,
        toStatus: OrderStatus.NEW,
        changedByType: StatusActorType.SYSTEM,
        reason: 'Order submitted by customer',
      },
    });

    return order;
  });
}

export async function findOrderByTrackingTokenHash(trackingTokenHash: string) {
  return prisma.order.findUnique({
    where: { trackingTokenHash },
    include: {
      customer: {
        select: {
          fullName: true,
          email: true,
          phone: true,
        },
      },
      shop: {
        select: {
          name: true,
          email: true,
          phone: true,
          address: true,
          businessHours: true,
          pickupInstructions: true,
        },
      },
      documents: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          originalFileName: true,
          actualPageCount: true,
          selectedPageCount: true,
          pageSelectionType: true,
          pageRanges: true,
          printSide: true,
          printType: true,
          colourPageRanges: true,
          paperSizeCode: true,
          bindingCode: true,
          copies: true,
          documentNotes: true,
          status: true,
        },
      },
      activeQuotation: {
        include: {
          lineItems: {
            orderBy: { id: 'asc' },
            select: {
              id: true,
              description: true,
              pageCount: true,
              copies: true,
              unitPricePaise: true,
              bindingFeePaise: true,
              lineTotalPaise: true,
            },
          },
        },
      },
      statusHistory: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          reason: true,
          createdAt: true,
        },
      },
    },
  });
}
