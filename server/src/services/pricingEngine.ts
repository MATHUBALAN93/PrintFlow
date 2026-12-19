import type { PrintSide, PrintType } from '@prisma/client';
import { parsePageRanges } from '../utils/pageRange';

export interface PricingDocumentInput {
  id: string;
  originalFileName: string;
  actualPageCount: number;
  selectedPageCount: number;
  pageSelectionType: 'ALL' | 'CUSTOM';
  pageRanges?: string | null;
  printSide: PrintSide;
  printType: PrintType;
  colourPageRanges?: string | null;
  paperSizeCode: string;
  bindingCode: string;
  copies: number;
}

export interface PricingRuleRecord {
  id: string;
  paperSizeCode: string;
  paperSizeLabel: string;
  printType: PrintType;
  printSide: PrintSide;
  pricePerPagePaise: number;
  minPages: number;
  maxPages: number | null;
  isActive: boolean;
}

export interface BindingOptionRecord {
  id: string;
  code: string;
  label: string;
  pricePerCopyPaise: number;
  isActive: boolean;
}

export interface BulkDiscountSlabRecord {
  id: string;
  name: string;
  minTotalPages: number;
  maxTotalPages: number | null;
  discountPercent: number | string;
  requiresAdminApproval: boolean;
  isActive: boolean;
}

export interface SuggestedLineItem {
  orderDocumentId: string;
  description: string;
  pageCount: number;
  copies: number;
  unitPricePaise: number;
  bindingFeePaise: number;
  lineTotalPaise: number;
  requiresManualReview: boolean;
  missingRuleReason?: string;
}

export interface PricingSuggestionResult {
  isComplete: boolean;
  missingRules: string[];
  totalPrintablePages: number;
  suggestedPrintSubtotalPaise: number;
  suggestedBindingTotalPaise: number;
  suggestedDiscountPaise: number;
  suggestedTotalPaise: number;
  matchedDiscountSlab: {
    id: string;
    name: string;
    discountPercent: number;
    requiresAdminApproval: boolean;
  } | null;
  lineItems: SuggestedLineItem[];
  pricingSnapshot: {
    calculatedAt: string;
    rulesUsed: PricingRuleRecord[];
    bindingsUsed: BindingOptionRecord[];
    discountSlabUsed: BulkDiscountSlabRecord | null;
  };
}

function findMatchingRule(
  rules: PricingRuleRecord[],
  paperSizeCode: string,
  printType: 'BLACK_AND_WHITE' | 'COLOUR',
  printSide: PrintSide,
  pageVolume: number
): PricingRuleRecord | null {
  const candidates = rules.filter(
    (r) =>
      r.isActive &&
      r.paperSizeCode.toUpperCase() === paperSizeCode.toUpperCase() &&
      r.printType === printType &&
      r.printSide === printSide &&
      pageVolume >= r.minPages &&
      (r.maxPages === null || pageVolume <= r.maxPages)
  );

  if (candidates.length === 0) {
    return null;
  }

  // Prefer the narrowest/highest minPages threshold rule when multiple match
  candidates.sort((a, b) => b.minPages - a.minPages);
  return candidates[0];
}

function countPagesInRanges(ranges: Array<{ start: number; end: number }>): Set<number> {
  const pages = new Set<number>();
  for (const r of ranges) {
    for (let p = r.start; p <= r.end; p++) {
      pages.add(p);
    }
  }
  return pages;
}

function splitMixedPages(doc: PricingDocumentInput): {
  bwPages: number;
  colourPages: number;
  hasExplicitSplit: boolean;
} {
  if (!doc.colourPageRanges || !doc.colourPageRanges.trim()) {
    return { bwPages: 0, colourPages: 0, hasExplicitSplit: false };
  }

  const colourParsed = parsePageRanges(doc.colourPageRanges, doc.actualPageCount);
  const colourSet = countPagesInRanges(colourParsed.ranges);

  if (doc.pageSelectionType === 'CUSTOM' && doc.pageRanges) {
    const selectedParsed = parsePageRanges(doc.pageRanges, doc.actualPageCount);
    const selectedSet = countPagesInRanges(selectedParsed.ranges);
    let colourCount = 0;
    for (const p of selectedSet) {
      if (colourSet.has(p)) {
        colourCount++;
      }
    }
    return {
      colourPages: colourCount,
      bwPages: selectedSet.size - colourCount,
      hasExplicitSplit: true,
    };
  }

  const colourCount = colourSet.size;
  return {
    colourPages: colourCount,
    bwPages: Math.max(0, doc.selectedPageCount - colourCount),
    hasExplicitSplit: true,
  };
}

/**
 * Pure deterministic pricing engine.
 * Never invents or falls back to hardcoded prices when rules are missing.
 */
export function calculateSuggestedPricing(params: {
  documents: PricingDocumentInput[];
  pricingRules: PricingRuleRecord[];
  bindingOptions: BindingOptionRecord[];
  bulkDiscountSlabs: BulkDiscountSlabRecord[];
}): PricingSuggestionResult {
  const missingRules: string[] = [];
  const rulesUsedMap = new Map<string, PricingRuleRecord>();
  const bindingsUsedMap = new Map<string, BindingOptionRecord>();
  const lineItems: SuggestedLineItem[] = [];

  const totalPrintablePages = params.documents.reduce(
    (sum, doc) => sum + doc.selectedPageCount * doc.copies,
    0
  );

  let suggestedPrintSubtotalPaise = 0;
  let suggestedBindingTotalPaise = 0;

  for (const doc of params.documents) {
    const docPrintablePages = doc.selectedPageCount * doc.copies;

    // Binding calculation
    const binding = params.bindingOptions.find(
      (b) => b.isActive && b.code.toUpperCase() === doc.bindingCode.toUpperCase()
    );
    let bindingFeePaise = 0;
    let docMissingReason: string | undefined;

    if (!binding) {
      const reason = `Missing active binding option "${doc.bindingCode}" for ${doc.originalFileName}`;
      missingRules.push(reason);
      docMissingReason = reason;
    } else {
      bindingsUsedMap.set(binding.id, binding);
      bindingFeePaise = binding.pricePerCopyPaise * doc.copies;
      suggestedBindingTotalPaise += bindingFeePaise;
    }

    if (doc.printType === 'MIXED') {
      const split = splitMixedPages(doc);
      if (!split.hasExplicitSplit) {
        const reason = `Mixed print selected for ${doc.originalFileName} without colour page ranges (requires manual admin split)`;
        missingRules.push(reason);
        lineItems.push({
          orderDocumentId: doc.id,
          description: `${doc.originalFileName} (${doc.paperSizeCode}, ${doc.printSide}, MIXED — manual split required)`,
          pageCount: doc.selectedPageCount,
          copies: doc.copies,
          unitPricePaise: 0,
          bindingFeePaise,
          lineTotalPaise: bindingFeePaise,
          requiresManualReview: true,
          missingRuleReason: reason,
        });
        continue;
      }

      const bwRule =
        split.bwPages > 0
          ? findMatchingRule(
              params.pricingRules,
              doc.paperSizeCode,
              'BLACK_AND_WHITE',
              doc.printSide,
              docPrintablePages
            )
          : null;
      const colourRule =
        split.colourPages > 0
          ? findMatchingRule(
              params.pricingRules,
              doc.paperSizeCode,
              'COLOUR',
              doc.printSide,
              docPrintablePages
            )
          : null;

      let missing = false;
      if (split.bwPages > 0 && !bwRule) {
        const reason = `Missing pricing rule: ${doc.paperSizeCode} BLACK_AND_WHITE ${doc.printSide}`;
        missingRules.push(reason);
        docMissingReason = reason;
        missing = true;
      }
      if (split.colourPages > 0 && !colourRule) {
        const reason = `Missing pricing rule: ${doc.paperSizeCode} COLOUR ${doc.printSide}`;
        missingRules.push(reason);
        docMissingReason = docMissingReason ? `${docMissingReason}; ${reason}` : reason;
        missing = true;
      }

      if (bwRule) rulesUsedMap.set(bwRule.id, bwRule);
      if (colourRule) rulesUsedMap.set(colourRule.id, colourRule);

      const bwTotal = bwRule ? split.bwPages * doc.copies * bwRule.pricePerPagePaise : 0;
      const colourTotal = colourRule
        ? split.colourPages * doc.copies * colourRule.pricePerPagePaise
        : 0;
      const printTotal = bwTotal + colourTotal;
      suggestedPrintSubtotalPaise += printTotal;

      const avgUnitPricePaise =
        docPrintablePages > 0 ? Math.round(printTotal / docPrintablePages) : 0;

      lineItems.push({
        orderDocumentId: doc.id,
        description: `${doc.originalFileName} (${doc.paperSizeCode}, ${doc.printSide}, MIXED: ${split.bwPages} B&W + ${split.colourPages} Colour pages)`,
        pageCount: doc.selectedPageCount,
        copies: doc.copies,
        unitPricePaise: avgUnitPricePaise,
        bindingFeePaise,
        lineTotalPaise: printTotal + bindingFeePaise,
        requiresManualReview: missing || Boolean(docMissingReason),
        ...(docMissingReason ? { missingRuleReason: docMissingReason } : {}),
      });
      continue;
    }

    // Standard BLACK_AND_WHITE or COLOUR
    const rule = findMatchingRule(
      params.pricingRules,
      doc.paperSizeCode,
      doc.printType,
      doc.printSide,
      docPrintablePages
    );

    if (!rule) {
      const reason = `Missing pricing rule: ${doc.paperSizeCode} ${doc.printType} ${doc.printSide}`;
      missingRules.push(reason);
      lineItems.push({
        orderDocumentId: doc.id,
        description: `${doc.originalFileName} (${doc.paperSizeCode}, ${doc.printSide}, ${doc.printType})`,
        pageCount: doc.selectedPageCount,
        copies: doc.copies,
        unitPricePaise: 0,
        bindingFeePaise,
        lineTotalPaise: bindingFeePaise,
        requiresManualReview: true,
        missingRuleReason: docMissingReason ? `${docMissingReason}; ${reason}` : reason,
      });
      continue;
    }

    rulesUsedMap.set(rule.id, rule);
    const printTotal = docPrintablePages * rule.pricePerPagePaise;
    suggestedPrintSubtotalPaise += printTotal;

    lineItems.push({
      orderDocumentId: doc.id,
      description: `${doc.originalFileName} (${doc.paperSizeCode}, ${doc.printSide}, ${doc.printType})`,
      pageCount: doc.selectedPageCount,
      copies: doc.copies,
      unitPricePaise: rule.pricePerPagePaise,
      bindingFeePaise,
      lineTotalPaise: printTotal + bindingFeePaise,
      requiresManualReview: Boolean(docMissingReason),
      ...(docMissingReason ? { missingRuleReason: docMissingReason } : {}),
    });
  }

  // Evaluate bulk discount slab on total printable pages across the order
  const matchingSlabs = params.bulkDiscountSlabs
    .filter(
      (slab) =>
        slab.isActive &&
        totalPrintablePages >= slab.minTotalPages &&
        (slab.maxTotalPages === null || totalPrintablePages <= slab.maxTotalPages)
    )
    .sort((a, b) => b.minTotalPages - a.minTotalPages);

  const matchedSlab = matchingSlabs[0] ?? null;
  const discountPercent = matchedSlab ? Number(matchedSlab.discountPercent) : 0;
  const suggestedDiscountPaise =
    discountPercent > 0
      ? Math.round((suggestedPrintSubtotalPaise * discountPercent) / 100)
      : 0;

  const suggestedTotalPaise = Math.max(
    0,
    suggestedPrintSubtotalPaise + suggestedBindingTotalPaise - suggestedDiscountPaise
  );

  return {
    isComplete: missingRules.length === 0,
    missingRules: Array.from(new Set(missingRules)),
    totalPrintablePages,
    suggestedPrintSubtotalPaise,
    suggestedBindingTotalPaise,
    suggestedDiscountPaise,
    suggestedTotalPaise,
    matchedDiscountSlab: matchedSlab
      ? {
          id: matchedSlab.id,
          name: matchedSlab.name,
          discountPercent,
          requiresAdminApproval: matchedSlab.requiresAdminApproval,
        }
      : null,
    lineItems,
    pricingSnapshot: {
      calculatedAt: new Date().toISOString(),
      rulesUsed: Array.from(rulesUsedMap.values()),
      bindingsUsed: Array.from(bindingsUsedMap.values()),
      discountSlabUsed: matchedSlab,
    },
  };
}
