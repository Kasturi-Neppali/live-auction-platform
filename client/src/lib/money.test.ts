import { describe, expect, it } from 'vitest';
import { formatINR, parseRupeeInput, rupeesToPaise } from './money';

describe('money helpers', () => {
  it('formats paise as rupees with Indian digit grouping', () => {
    expect(formatINR(12_345_600)).toBe('₹1,23,456');
    expect(formatINR(0)).toBe('₹0');
  });

  it('shows paise only when the amount has them', () => {
    expect(formatINR(150)).toBe('₹1.50');
    expect(formatINR(100)).toBe('₹1');
  });

  it('parses user input into integer paise', () => {
    expect(parseRupeeInput('1,25,000')).toBe(12_500_000);
    expect(parseRupeeInput('₹ 74000')).toBe(7_400_000);
    expect(parseRupeeInput('19.99')).toBe(1999);
    expect(parseRupeeInput('0.1')).toBe(10);
  });

  it('rejects malformed amounts instead of guessing', () => {
    for (const bad of ['', 'abc', '1.234', '-5', '1e5', '12..3']) expect(parseRupeeInput(bad)).toBeNull();
  });

  it('avoids floating point drift when converting', () => {
    expect(rupeesToPaise(0.29)).toBe(29);
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(Number.isInteger(rupeesToPaise(1234.567))).toBe(true);
  });
});
