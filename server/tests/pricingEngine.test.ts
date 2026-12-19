import { describe, it, expect } from 'vitest';
import {
  calculateSuggestedPricing,
  type BindingOptionRecord,
  type BulkDiscountSlabRecord,
  type PricingRuleRecord,
} from '../src/services/pricingEngine';

// Test-fixture rates only (not used by application code)
const sampleRules: PricingRuleRecord[] = [
  {
    id: 'r-bw-ss',
    paperSizeCode: 'A4',
    paperSizeLabel: 'A4',
    printType: 'BLACK_AND_WHITE',
    printSide: 'SINGLE_SIDED',
    pricePerPagePaise: 200,
    minPages: 1,
    maxPages: null,
    isActive: true,
  },
  {
    id: 'r-bw-ds',
    paperSizeCode: 'A4',
    paperSizeLabel: 'A4',
    printType: 'BLACK_AND_WHITE',
    printSide: 'DOUBLE_SIDED',
    pricePerPagePaise: 150,
    minPages: 1,
    maxPages: null,
    isActive: true,
  },
  {
    id: 'r-col-ss',
    paperSizeCode: 'A4',
    paperSizeLabel: 'A4',
    printType: 'COLOUR',
    printSide: 'SINGLE_SIDED',
    pricePerPagePaise: 1000,
    minPages: 1,
    maxPages: null,
    isActive: true,
  },
];

const sampleBindings: BindingOptionRecord[] = [
  { id: 'b-none', code: 'NONE', label: 'No Binding', pricePerCopyPaise: 0, isActive: true },
  { id: 'b-spiral', code: 'SPIRAL', label: 'Spiral Binding', pricePerCopyPaise: 3000, isActive: true },
];

const sampleSlabs: BulkDiscountSlabRecord[] = [
  {
    id: 's-1',
    name: 'Standard (1-100 pages)',
    minTotalPages: 1,
    maxTotalPages: 100,
    discountPercent: 0,
    requiresAdminApproval: false,
    isActive: true,
  },
  {
    id: 's-2',
    name: 'Bulk (101+ pages)',
    minTotalPages: 101,
    maxTotalPages: null,
    discountPercent: 10,
    requiresAdminApproval: true,
    isActive: true,
  },
];

describe('pricingEngine', () => {
  it('calculates multi-copy print and binding totals under standard slab', () => {
    const result = calculateSuggestedPricing({
      documents: [
        {
          id: 'doc-1',
          originalFileName: 'notes.pdf',
          actualPageCount: 25,
          selectedPageCount: 25,
          pageSelectionType: 'ALL',
          printSide: 'SINGLE_SIDED',
          printType: 'BLACK_AND_WHITE',
          paperSizeCode: 'A4',
          bindingCode: 'SPIRAL',
          copies: 2,
        },
      ],
      pricingRules: sampleRules,
      bindingOptions: sampleBindings,
      bulkDiscountSlabs: sampleSlabs,
    });

    expect(result.isComplete).toBe(true);
    expect(result.totalPrintablePages).toBe(50);
    expect(result.suggestedPrintSubtotalPaise).toBe(50 * 200);
    expect(result.suggestedBindingTotalPaise).toBe(2 * 3000);
    expect(result.suggestedDiscountPaise).toBe(0);
    expect(result.suggestedTotalPaise).toBe(16000);
  });

  it('applies bulk discount slab when total printable pages exceed 100', () => {
    const result = calculateSuggestedPricing({
      documents: [
        {
          id: 'doc-1',
          originalFileName: 'thesis.pdf',
          actualPageCount: 150,
          selectedPageCount: 150,
          pageSelectionType: 'ALL',
          printSide: 'DOUBLE_SIDED',
          printType: 'BLACK_AND_WHITE',
          paperSizeCode: 'A4',
          bindingCode: 'NONE',
          copies: 1,
        },
      ],
      pricingRules: sampleRules,
      bindingOptions: sampleBindings,
      bulkDiscountSlabs: sampleSlabs,
    });

    expect(result.isComplete).toBe(true);
    expect(result.suggestedPrintSubtotalPaise).toBe(150 * 150); // 22500
    expect(result.matchedDiscountSlab?.discountPercent).toBe(10);
    expect(result.matchedDiscountSlab?.requiresAdminApproval).toBe(true);
    expect(result.suggestedDiscountPaise).toBe(2250);
    expect(result.suggestedTotalPaise).toBe(20250);
  });

  it('splits MIXED colour and B&W pages accurately when colourPageRanges are given', () => {
    const result = calculateSuggestedPricing({
      documents: [
        {
          id: 'doc-mix',
          originalFileName: 'report.pdf',
          actualPageCount: 20,
          selectedPageCount: 10,
          pageSelectionType: 'CUSTOM',
          pageRanges: '1-10',
          printSide: 'SINGLE_SIDED',
          printType: 'MIXED',
          colourPageRanges: '1-2, 15-20', // only pages 1-2 fall inside selected 1-10
          paperSizeCode: 'A4',
          bindingCode: 'NONE',
          copies: 1,
        },
      ],
      pricingRules: sampleRules,
      bindingOptions: sampleBindings,
      bulkDiscountSlabs: sampleSlabs,
    });

    expect(result.isComplete).toBe(true);
    // 2 colour pages * 1000 + 8 B&W pages * 200 = 2000 + 1600 = 3600
    expect(result.suggestedPrintSubtotalPaise).toBe(3600);
    expect(result.suggestedTotalPaise).toBe(3600);
  });

  it('flags missing rules and manual MIXED splits without inventing fallback prices', () => {
    const result = calculateSuggestedPricing({
      documents: [
        {
          id: 'doc-missing',
          originalFileName: 'poster.pdf',
          actualPageCount: 5,
          selectedPageCount: 5,
          pageSelectionType: 'ALL',
          printSide: 'SINGLE_SIDED',
          printType: 'COLOUR',
          paperSizeCode: 'A3',
          bindingCode: 'NONE',
          copies: 1,
        },
        {
          id: 'doc-mixed-no-range',
          originalFileName: 'slides.pdf',
          actualPageCount: 10,
          selectedPageCount: 10,
          pageSelectionType: 'ALL',
          printSide: 'SINGLE_SIDED',
          printType: 'MIXED',
          paperSizeCode: 'A4',
          bindingCode: 'NONE',
          copies: 1,
        },
      ],
      pricingRules: sampleRules,
      bindingOptions: sampleBindings,
      bulkDiscountSlabs: sampleSlabs,
    });

    expect(result.isComplete).toBe(false);
    expect(result.missingRules.length).toBe(2);
    expect(result.suggestedTotalPaise).toBe(0);
  });
});
