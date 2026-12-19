import { createBadRequestError } from './errors';

export interface ParsedPageRangeResult {
  normalized: string;
  totalSelectedPages: number;
  ranges: Array<{ start: number; end: number }>;
}

/**
 * Parses and validates comma-separated page ranges (e.g. "1-10, 20-30, 45-50" or "3, 7-9")
 * against a PDF's actual page count. Rejects invalid syntax, out-of-bounds pages,
 * inverted ranges, and overlapping/duplicate page ranges.
 */
export function parsePageRanges(rawInput: string, actualPageCount: number): ParsedPageRangeResult {
  if (!Number.isInteger(actualPageCount) || actualPageCount < 1) {
    throw createBadRequestError('PDF page count must be at least 1.', undefined, 'INVALID_PDF_PAGES');
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw createBadRequestError('Page ranges cannot be empty.', undefined, 'INVALID_PAGE_RANGE');
  }

  const parts = trimmed.split(',').map((part) => part.trim());
  if (parts.some((part) => part.length === 0)) {
    throw createBadRequestError(
      'Page range contains an empty segment (check trailing or double commas).',
      undefined,
      'INVALID_PAGE_RANGE'
    );
  }

  const parsedRanges: Array<{ start: number; end: number }> = [];

  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      throw createBadRequestError(
        `Invalid page range segment "${part}". Use formats like "1-20" or "1-10, 20-30".`,
        undefined,
        'INVALID_PAGE_RANGE'
      );
    }

    const start = Number(match[1]);
    const end = match[2] !== undefined ? Number(match[2]) : start;

    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1) {
      throw createBadRequestError(
        `Page numbers must be positive integers (>= 1): "${part}".`,
        undefined,
        'INVALID_PAGE_RANGE'
      );
    }

    if (start > end) {
      throw createBadRequestError(
        `Start page cannot be greater than end page in "${part}".`,
        undefined,
        'INVALID_PAGE_RANGE'
      );
    }

    if (end > actualPageCount) {
      throw createBadRequestError(
        `Page range "${part}" exceeds the document's ${actualPageCount} pages.`,
        undefined,
        'INVALID_PAGE_RANGE'
      );
    }

    parsedRanges.push({ start, end });
  }

  // Sort to detect overlaps cleanly
  const sorted = [...parsedRanges].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end) {
      throw createBadRequestError(
        `Overlapping or duplicate page ranges detected between ${prev.start}-${prev.end} and ${curr.start}-${curr.end}.`,
        undefined,
        'INVALID_PAGE_RANGE'
      );
    }
  }

  const totalSelectedPages = sorted.reduce((sum, range) => sum + (range.end - range.start + 1), 0);
  const normalized = sorted
    .map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`))
    .join(', ');

  return {
    normalized,
    totalSelectedPages,
    ranges: sorted,
  };
}
