import { describe, it, expect } from 'vitest';
import { parsePageRanges } from '../src/utils/pageRange';

describe('parsePageRanges', () => {
  it('parses single and multiple ranges accurately', () => {
    const res1 = parsePageRanges('1-20', 50);
    expect(res1.totalSelectedPages).toBe(20);
    expect(res1.normalized).toBe('1-20');

    const res2 = parsePageRanges('1-10, 20-30, 45-50', 60);
    expect(res2.totalSelectedPages).toBe(10 + 11 + 6);
    expect(res2.normalized).toBe('1-10, 20-30, 45-50');

    const res3 = parsePageRanges('3, 7-9', 10);
    expect(res3.totalSelectedPages).toBe(4);
    expect(res3.normalized).toBe('3, 7-9');
  });

  it('rejects ranges exceeding PDF page count', () => {
    expect(() => parsePageRanges('1-55', 50)).toThrow(/exceeds/i);
  });

  it('rejects inverted, zero, overlapping, and malformed ranges', () => {
    expect(() => parsePageRanges('20-10', 50)).toThrow(/greater than/i);
    expect(() => parsePageRanges('0-5', 50)).toThrow(/positive integers/i);
    expect(() => parsePageRanges('1-10, 8-15', 50)).toThrow(/overlapping/i);
    expect(() => parsePageRanges('5, 5', 50)).toThrow(/overlapping/i);
    expect(() => parsePageRanges('1-abc', 50)).toThrow(/invalid page range/i);
    expect(() => parsePageRanges('1-5, ', 50)).toThrow(/empty segment/i);
  });
});
