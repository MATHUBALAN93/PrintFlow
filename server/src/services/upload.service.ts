import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { DocumentStatus } from '@prisma/client';
import { env } from '../config/env';
import * as uploadRepository from '../repositories/upload.repository';
import * as storageService from './storage.service';
import { AppError, createBadRequestError, createForbiddenError, createNotFoundError } from '../utils/errors';
import { sanitizeFileName, validateAndCountPdf } from '../utils/pdfValidator';
import type { CreateSignedUploadInput, FinalizeUploadInput } from '../schemas/upload.schema';

interface DraftSessionJwt {
  purpose: 'draft-upload';
  draftSessionId: string;
  shopId: string;
}

export function createDraftUploadSessionToken(shopId: string, draftSessionId: string): string {
  const payload: DraftSessionJwt = {
    purpose: 'draft-upload',
    draftSessionId,
    shopId,
  };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '24h' });
}

export function verifyDraftUploadSessionToken(token: string): DraftSessionJwt {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as Partial<DraftSessionJwt>;
    if (
      decoded.purpose !== 'draft-upload' ||
      typeof decoded.draftSessionId !== 'string' ||
      typeof decoded.shopId !== 'string'
    ) {
      throw new Error('Invalid token claims');
    }
    return decoded as DraftSessionJwt;
  } catch {
    throw createBadRequestError(
      'Upload session expired or invalid. Please refresh and upload your PDFs again.',
      undefined,
      'INVALID_UPLOAD_SESSION'
    );
  }
}

export async function issueUploadSession() {
  const shop = await uploadRepository.findShopUploadConfigBySlug(env.SHOP_SLUG);
  if (!shop) {
    throw new AppError(503, 'SHOP_NOT_CONFIGURED', 'Shop configuration not found.');
  }

  const draftSessionId = crypto.randomUUID();
  const draftSessionToken = createDraftUploadSessionToken(shop.id, draftSessionId);

  return {
    draftSessionToken,
    maxFileSizeMb: shop.maxFileSizeMb,
    maxFilesPerOrder: shop.maxFilesPerOrder,
  };
}

export async function requestSignedUploadUrl(input: CreateSignedUploadInput) {
  const session = verifyDraftUploadSessionToken(input.draftSessionToken);
  const shop = await uploadRepository.findShopUploadConfigBySlug(env.SHOP_SLUG);
  if (!shop || shop.id !== session.shopId) {
    throw createNotFoundError('Shop configuration not found.', 'SHOP_NOT_CONFIGURED');
  }

  const maxBytes = shop.maxFileSizeMb * 1024 * 1024;
  if (input.fileSizeBytes > maxBytes) {
    throw createBadRequestError(
      `File exceeds the maximum limit of ${shop.maxFileSizeMb} MB.`,
      undefined,
      'FILE_TOO_LARGE'
    );
  }

  const currentCount = await uploadRepository.countDraftDocumentsForSession(
    shop.id,
    session.draftSessionId
  );
  if (currentCount >= shop.maxFilesPerOrder) {
    throw createBadRequestError(
      `Maximum of ${shop.maxFilesPerOrder} PDF files allowed per order.`,
      undefined,
      'MAX_FILES_EXCEEDED'
    );
  }

  const docUuid = crypto.randomUUID();
  const storagePath = storageService.buildQuarantinePath(
    shop.id,
    session.draftSessionId,
    docUuid
  );

  const signed = await storageService.createSignedUploadUrl(storagePath);

  return {
    signedUrl: signed.signedUrl,
    token: signed.token,
    storagePath,
    maxFileSizeMb: shop.maxFileSizeMb,
  };
}

export async function finalizeUploadedPdf(input: FinalizeUploadInput) {
  const session = verifyDraftUploadSessionToken(input.draftSessionToken);
  const shop = await uploadRepository.findShopUploadConfigBySlug(env.SHOP_SLUG);
  if (!shop || shop.id !== session.shopId) {
    throw createNotFoundError('Shop configuration not found.', 'SHOP_NOT_CONFIGURED');
  }

  const expectedPrefix = `shops/${session.shopId}/quarantine/${session.draftSessionId}/`;
  if (!input.storagePath.startsWith(expectedPrefix) || input.storagePath.includes('..')) {
    throw createForbiddenError('Invalid storage path for this upload session.');
  }

  const currentCount = await uploadRepository.countDraftDocumentsForSession(
    shop.id,
    session.draftSessionId
  );
  if (currentCount >= shop.maxFilesPerOrder) {
    await storageService.deleteObject(input.storagePath).catch(() => undefined);
    throw createBadRequestError(
      `Maximum of ${shop.maxFilesPerOrder} PDF files allowed per order.`,
      undefined,
      'MAX_FILES_EXCEEDED'
    );
  }

  const buffer = await storageService.downloadObjectBuffer(input.storagePath);
  const maxBytes = shop.maxFileSizeMb * 1024 * 1024;

  let validated: { pageCount: number; fileSizeBytes: number };
  try {
    validated = await validateAndCountPdf(buffer, maxBytes);
  } catch (validationError) {
    // Always purge unverified/invalid files from quarantine immediately
    await storageService.deleteObject(input.storagePath).catch(() => undefined);
    throw validationError;
  }

  const docId = crypto.randomUUID();
  const draftPath = storageService.buildDraftPath(shop.id, session.draftSessionId, docId);
  await storageService.moveObject(input.storagePath, draftPath);

  const safeName = sanitizeFileName(input.originalFileName);
  const created = await uploadRepository.createDraftDocument({
    id: docId,
    shopId: shop.id,
    draftSessionId: session.draftSessionId,
    originalFileName: safeName,
    storageBucket: env.SUPABASE_STORAGE_BUCKET,
    storagePath: draftPath,
    mimeType: 'application/pdf',
    fileSizeBytes: BigInt(validated.fileSizeBytes),
    actualPageCount: validated.pageCount,
  });

  return {
    documentId: created.id,
    originalFileName: created.originalFileName,
    fileSizeBytes: Number(created.fileSizeBytes),
    actualPageCount: created.actualPageCount,
  };
}

export async function deleteDraftUpload(documentId: string, draftSessionToken: string) {
  const session = verifyDraftUploadSessionToken(draftSessionToken);
  const doc = await uploadRepository.findDraftDocumentById(documentId);

  if (!doc || doc.shopId !== session.shopId || doc.draftSessionId !== session.draftSessionId) {
    throw createNotFoundError('Uploaded draft document not found.');
  }

  if (doc.status !== DocumentStatus.DRAFT_UPLOADED || doc.orderId !== null) {
    throw createBadRequestError('Cannot remove a document already attached to an order.');
  }

  await storageService.deleteObject(doc.storagePath).catch(() => undefined);
  await uploadRepository.deleteDraftDocumentRecord(doc.id);

  return { deleted: true, documentId: doc.id };
}
