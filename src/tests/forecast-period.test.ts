import { describe, it, expect } from 'vitest';
import { isPeriod, periodRange, quarterKey } from '@/lib/services/forecast';

describe('isPeriod', () => {
  it('accepts monthly YYYY-MM', () => {
    expect(isPeriod('2026-11')).toBe(true);
    expect(isPeriod('2026-01')).toBe(true);
    expect(isPeriod('2026-12')).toBe(true);
  });

  it('accepts quarterly YYYY-Qn', () => {
    expect(isPeriod('2026-Q1')).toBe(true);
    expect(isPeriod('2026-Q4')).toBe(true);
  });

  it('rejects invalid months and quarters', () => {
    expect(isPeriod('2026-13')).toBe(false);
    expect(isPeriod('2026-00')).toBe(false);
    expect(isPeriod('2026-Q0')).toBe(false);
    expect(isPeriod('2026-Q5')).toBe(false);
  });

  it('rejects non-strings and malformed input', () => {
    expect(isPeriod(undefined)).toBe(false);
    expect(isPeriod(null)).toBe(false);
    expect(isPeriod('nov-2026')).toBe(false);
    expect(isPeriod('')).toBe(false);
  });
});

describe('quarterKey', () => {
  it('maps each month to its quarter', () => {
    expect(quarterKey(new Date(Date.UTC(2026, 0, 15)))).toBe('2026-Q1');
    expect(quarterKey(new Date(Date.UTC(2026, 1, 15)))).toBe('2026-Q1');
    expect(quarterKey(new Date(Date.UTC(2026, 2, 15)))).toBe('2026-Q1');
    expect(quarterKey(new Date(Date.UTC(2026, 3, 15)))).toBe('2026-Q2');
    expect(quarterKey(new Date(Date.UTC(2026, 5, 15)))).toBe('2026-Q2');
    expect(quarterKey(new Date(Date.UTC(2026, 6, 15)))).toBe('2026-Q3');
    expect(quarterKey(new Date(Date.UTC(2026, 8, 15)))).toBe('2026-Q3');
    expect(quarterKey(new Date(Date.UTC(2026, 9, 15)))).toBe('2026-Q4');
    expect(quarterKey(new Date(Date.UTC(2026, 11, 15)))).toBe('2026-Q4');
  });
});

describe('periodRange', () => {
  it('returns a half-open month window for monthly periods', () => {
    const { from, to } = periodRange('2026-11');
    expect(from.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('returns a half-open quarter window for quarterly periods', () => {
    const { from, to } = periodRange('2026-Q4');
    expect(from.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('handles Q1 spanning a year boundary', () => {
    const { from, to } = periodRange('2026-Q1');
    expect(from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });

  it('throws on invalid periods', () => {
    expect(() => periodRange('2026-13')).toThrow();
    expect(() => periodRange('2026-Q5')).toThrow();
  });
});