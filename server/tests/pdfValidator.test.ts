import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { sanitizeFileName, validateAndCountPdf } from '../src/utils/pdfValidator';

async function createSamplePdfBuffer(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([595, 842]);
  }
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

describe('pdfValidator', () => {
  it('validates genuine PDFs and extracts exact page count', async () => {
    const pdf3 = await createSamplePdfBuffer(3);
    const res3 = await validateAndCountPdf(pdf3, 10 * 1024 * 1024);
    expect(res3.pageCount).toBe(3);
    expect(res3.fileSizeBytes).toBe(pdf3.length);

    const pdf12 = await createSamplePdfBuffer(12);
    const res12 = await validateAndCountPdf(pdf12, 10 * 1024 * 1024);
    expect(res12.pageCount).toBe(12);
  });

  it('rejects non-PDF files spoofed with .pdf extension', async () => {
    const fakePdf = Buffer.from('PNG\r\n\x1a\nfake image content', 'utf8');
    await expect(validateAndCountPdf(fakePdf, 1024 * 1024)).rejects.toThrow(/genuine PDF/i);
  });

  it('rejects corrupted PDFs even when magic header matches', async () => {
    const corrupt = Buffer.from('%PDF-1.7\nnot valid pdf objects %%EOF', 'utf8');
    await expect(validateAndCountPdf(corrupt, 1024 * 1024)).rejects.toThrow(/corrupted/i);
  });

  it('rejects PDFs exceeding configured max size', async () => {
    const pdf = await createSamplePdfBuffer(2);
    await expect(validateAndCountPdf(pdf, 50)).rejects.toThrow(/maximum allowed size/i);
  });

  it('sanitizes filenames against path traversal', () => {
    expect(sanitizeFileName('../../etc/passwd?.pdf')).toBe('passwd_.pdf');
  });
});
