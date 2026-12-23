import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { createBadRequestError } from './errors';

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

export function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName).replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  const safe = base.length > 0 ? base : 'document.pdf';
  return safe.slice(0, 200);
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) {
    return false;
  }
  // Allow optional UTF-8 BOM or leading whitespace within first 16 bytes
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 64));
  const idx = headerSlice.indexOf(PDF_MAGIC);
  return idx >= 0 && idx <= 16;
}

export async function validateAndCountPdf(
  buffer: Buffer,
  maxBytes: number
): Promise<{ pageCount: number; fileSizeBytes: number }> {
  if (buffer.length === 0) {
    throw createBadRequestError('Uploaded file is empty.', undefined, 'INVALID_PDF');
  }

  if (buffer.length > maxBytes) {
    throw createBadRequestError(
      `PDF exceeds the maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      undefined,
      'FILE_TOO_LARGE'
    );
  }

  if (!hasPdfMagicBytes(buffer)) {
    throw createBadRequestError(
      'Invalid file content. Only genuine PDF documents are accepted.',
      undefined,
      'INVALID_PDF_FORMAT'
    );
  }

  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      ignoreEncryption: false,
      updateMetadata: false,
    });

    if (pdfDoc.isEncrypted) {
      throw createBadRequestError(
        'Password-protected or encrypted PDFs cannot be processed. Please unlock the PDF and upload again.',
        undefined,
        'PDF_ENCRYPTED'
      );
    }

    const pageCount = pdfDoc.getPageCount();
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      throw createBadRequestError(
        'PDF contains no readable pages.',
        undefined,
        'INVALID_PDF_PAGES'
      );
    }

    return {
      pageCount,
      fileSizeBytes: buffer.length,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AppError') {
      throw error;
    }
    const message = error instanceof Error ? error.message : '';
    if (/encrypted|password/i.test(message)) {
      throw createBadRequestError(
        'Password-protected or encrypted PDFs cannot be processed. Please unlock the PDF and upload again.',
        undefined,
        'PDF_ENCRYPTED'
      );
    }
    throw createBadRequestError(
      'The uploaded file is corrupted or not a valid PDF document.',
      undefined,
      'INVALID_PDF'
    );
  }
}
