import { describe, expect, it } from 'vitest';
import { calculateBusinessDays, formatCurrency, formatCurrencyCompact, getEmploymentTypeConfig } from './utils';
import { DEPARTMENT_COLOR_OPTIONS } from './department-colors';

describe('employee money formatting', () => {
  it('shows small budgets instead of rounding them to $0k', () => {
    expect(formatCurrencyCompact(400)).toBe('$400');
    expect(formatCurrencyCompact(0)).toBe('$0');
    expect(formatCurrencyCompact(12000)).toBe('$12K');
  });

  it('uses Canadian dollars', () => {
    const parts = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).formatToParts(1);
    const symbol = parts.find((part) => part.type === 'currency')?.value;
    expect(formatCurrency(1500)).toContain(symbol);
    expect(formatCurrency(1500)).not.toContain('US');
  });
});

describe('leave business days', () => {
  it('counts a weekend-only range as zero days', () => {
    expect(calculateBusinessDays(new Date(2026, 11, 19), new Date(2026, 11, 20))).toBe(0);
    expect(calculateBusinessDays(new Date(2026, 11, 19), new Date(2026, 11, 19))).toBe(0);
  });

  it('counts weekdays inclusively', () => {
    expect(calculateBusinessDays(new Date(2026, 11, 18), new Date(2026, 11, 21))).toBe(2);
  });
});

describe('department colours', () => {
  it('gives every swatch its own value', () => {
    const values = DEPARTMENT_COLOR_OPTIONS.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
    values.forEach((value) => expect(value.length).toBeLessThanOrEqual(20));
  });
});

describe('employment type badge contrast (UX-650)', () => {
  it('uses a deeper blue for Full Time text in light mode and keeps text-info in dark', () => {
    const { color } = getEmploymentTypeConfig('full-time');
    // #1d4ed8 on a 15% tint of the info blue over white is about 5.7:1 (text-info was 2.9:1).
    expect(color).toContain('text-[#1d4ed8]');
    expect(color).toContain('dark:text-info');
    expect(color).not.toMatch(/(^|\s)text-info(\s|$)/);
  });
});
