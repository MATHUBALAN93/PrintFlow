import { DocumentStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

export async function findShopUploadConfigBySlug(slug: string) {
  return prisma.shop.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      businessHours: true,
      pickupInstructions: true,
      maxFileSizeMb: true,
      maxFilesPerOrder: true,
      supportsMixedPrint: true,
      bindingOptions: {
        where: { isActive: true },
        select: { code: true, label: true },
      },
      pricingRules: {
        where: { isActive: true },
        distinct: ['paperSizeCode'],
        select: { paperSizeCode: true, paperSizeLabel: true },
      },
    },
  });
}

export async function countDraftDocumentsForSession(shopId: string, draftSessionId: string) {
  return prisma.orderDocument.count({
    where: {
      shopId,
      draftSessionId,
      status: DocumentStatus.DRAFT_UPLOADED,
    },
  });
}

export async function createDraftDocument(params: {
  id: string;
  shopId: string;
  draftSessionId: string;
  originalFileName: string;
  storageBucket: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: bigint;
  actualPageCount: number;
}) {
  return prisma.orderDocument.create({
    data: {
      id: params.id,
      shopId: params.shopId,
      draftSessionId: params.draftSessionId,
      originalFileName: params.originalFileName,
      storageBucket: params.storageBucket,
      storagePath: params.storagePath,
      mimeType: params.mimeType,
      fileSizeBytes: params.fileSizeBytes,
      actualPageCount: params.actualPageCount,
      selectedPageCount: params.actualPageCount,
      status: DocumentStatus.DRAFT_UPLOADED,
    },
  });
}

export async function findDraftDocumentById(documentId: string) {
  return prisma.orderDocument.findUnique({
    where: { id: documentId },
  });
}

export async function deleteDraftDocumentRecord(documentId: string) {
  return prisma.orderDocument.delete({
    where: { id: documentId },
  });
}
