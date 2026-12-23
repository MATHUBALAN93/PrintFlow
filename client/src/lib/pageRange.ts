export interface ClientPageRangeValidation {
  valid: boolean;
  totalSelectedPages: number;
  error?: string;
}

export function validatePageRangesClient(
  rawInput: string,
  actualPageCount: number
): ClientPageRangeValidation {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, totalSelectedPages: 0, error: 'Enter page ranges (e.g. 1-10, 20-30).' };
  }

  const parts = trimmed.split(',').map((p) => p.trim());
  if (parts.some((p) => p.length === 0)) {
    return { valid: false, totalSelectedPages: 0, error: 'Remove extra commas in page range.' };
  }

  const ranges: Array<{ start: number; end: number }> = [];

  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      return {
        valid: false,
        totalSelectedPages: 0,
        error: `Invalid segment "${part}". Use formats like "1-20" or "1-10, 20-30".`,
      };
    }

    const start = Number(match[1]);
    const end = match[2] !== undefined ? Number(match[2]) : start;

    if (start < 1) {
      return { valid: false, totalSelectedPages: 0, error: 'Page numbers must start at 1 or above.' };
    }
    if (start > end) {
      return {
        valid: false,
        totalSelectedPages: 0,
        error: `Start page (${start}) cannot exceed end page (${end}).`,
      };
    }
    if (end > actualPageCount) {
      return {
        valid: false,
        totalSelectedPages: 0,
        error: `Page ${end} exceeds the document's ${actualPageCount} pages.`,
      };
    }
    ranges.push({ start, end });
  }

  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start <= sorted[i - 1].end) {
      return {
        valid: false,
        totalSelectedPages: 0,
        error: 'Overlapping or duplicate page ranges are not allowed.',
      };
    }
  }

  const totalSelectedPages = sorted.reduce((sum, r) => sum + (r.end - r.start + 1), 0);
  return { valid: true, totalSelectedPages };
}
