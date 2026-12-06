import { describe, it, expect } from 'vitest';
import { projectCreateSchema, projectUpdateSchema, unitCreateSchema, unitUpdateSchema, targetUpsertSchema, targetBulkSchema } from '@/lib/validators';

// ------------------------------------------------------------------
// Project validators: salespersonId + price range refinement
// ------------------------------------------------------------------
describe('projectCreateSchema', () => {
  it('accepts a project without optional fields', () => {
    const r = projectCreateSchema.safeParse({ code: 'P-1', name: 'Sky', location: 'Pune' });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.code).toBe('P-1');
      expect(r.data.salespersonId).toBeUndefined();
    }
  });

  it('accepts an explicit salespersonId', () => {
    const r = projectCreateSchema.safeParse({ code: 'P-2', name: 'Sky2', location: 'Pune', salespersonId: 'user-abc' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.salespersonId).toBe('user-abc');
  });

  it('accepts null salespersonId', () => {
    const r = projectCreateSchema.safeParse({ code: 'P-3', name: 'Sky3', location: 'Pune', salespersonId: null });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.salespersonId).toBeNull();
  });

  it('rejects priceRangeMax below priceRangeMin', () => {
    const r = projectCreateSchema.safeParse({
      code: 'P-4', name: 'Sky4', location: 'Pune',
      priceRangeMin: 5_000_000, priceRangeMax: 3_000_000,
    });
    expect(r.success).toBe(false);
  });

  it('accepts priceRangeMax >= priceRangeMin', () => {
    const r = projectCreateSchema.safeParse({
      code: 'P-5', name: 'Sky5', location: 'Pune',
      priceRangeMin: 3_000_000, priceRangeMax: 5_000_000,
    });
    expect(r.success).toBe(true);
  });

  it('accepts a missing price range', () => {
    const r = projectCreateSchema.safeParse({ code: 'P-6', name: 'Sky6', location: 'Pune' });
    expect(r.success).toBe(true);
  });
});

describe('projectUpdateSchema', () => {
  it('is a partial of the create schema', () => {
    const r = projectUpdateSchema.partial().safeParse({ name: 'Renamed' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.name).toBe('Renamed');
  });

  it('allows updating salespersonId alone', () => {
    const r = projectUpdateSchema.partial().safeParse({ salespersonId: 'user-xyz' });
    expect(r.success).toBe(true);
  });
});

// ------------------------------------------------------------------
// Unit validators: minSizeSqft/maxSizeSqft, minPrice/maxPrice
// ------------------------------------------------------------------
describe('unitCreateSchema', () => {
  const base = { projectId: 'proj-1', unitNo: 'A-101', price: 4_000_000 };

  it('accepts a unit without optional ranges', () => {
    const r = unitCreateSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.unitNo).toBe('A-101');
      expect(r.data.minSizeSqft).toBeUndefined();
    }
  });

  it('accepts matching size range', () => {
    const r = unitCreateSchema.safeParse({ ...base, minSizeSqft: 1200, maxSizeSqft: 1500 });
    expect(r.success).toBe(true);
  });

  it('rejects maxSizeSqft below minSizeSqft', () => {
    const r = unitCreateSchema.safeParse({ ...base, minSizeSqft: 1500, maxSizeSqft: 1200 });
    expect(r.success).toBe(false);
  });

  it('accepts matching price range', () => {
    const r = unitCreateSchema.safeParse({ ...base, minPrice: 3_500_000, maxPrice: 4_500_000 });
    expect(r.success).toBe(true);
  });

  it('rejects maxPrice below minPrice', () => {
    const r = unitCreateSchema.safeParse({ ...base, minPrice: 4_500_000, maxPrice: 3_500_000 });
    expect(r.success).toBe(false);
  });

  it('accepts equal min and max', () => {
    const r = unitCreateSchema.safeParse({ ...base, minSizeSqft: 1000, maxSizeSqft: 1000 });
    expect(r.success).toBe(true);
  });
});

describe('unitUpdateSchema', () => {
  it('is a partial of the create schema', () => {
    const r = unitUpdateSchema.partial().safeParse({ facing: 'EAST' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.facing).toBe('EAST');
  });

  it('allows updating only minPrice', () => {
    const r = unitUpdateSchema.partial().safeParse({ minPrice: 3_000_000 });
    expect(r.success).toBe(true);
  });
});

// ------------------------------------------------------------------
// Targets: quarterly + monthly period support
// ------------------------------------------------------------------
describe('targetUpsertSchema period', () => {
  const validRow = { userId: 'u1', bookingValueTarget: 500_000 };

  it('accepts monthly period YYYY-MM via bulk schema', () => {
    const r = targetBulkSchema.safeParse({ period: '2026-11', rows: [validRow] });
    expect(r.success).toBe(true);
  });

  it('accepts quarterly period YYYY-Qn via bulk schema', () => {
    const r = targetBulkSchema.safeParse({ period: '2026-Q4', rows: [validRow] });
    expect(r.success).toBe(true);
  });

  it('rejects malformed periods via bulk schema', () => {
    expect(targetBulkSchema.safeParse({ period: '2026-13', rows: [validRow] }).success).toBe(false);
    expect(targetBulkSchema.safeParse({ period: '2026-Q5', rows: [validRow] }).success).toBe(false);
    expect(targetBulkSchema.safeParse({ period: 'nov-2026', rows: [validRow] }).success).toBe(false);
  });

  it('rejects a row with no target metric', () => {
    const r = targetUpsertSchema.safeParse({ userId: 'u1' });
    expect(r.success).toBe(false);
  });

  it('accepts each individual metric', () => {
    expect(targetUpsertSchema.safeParse({ userId: 'u1', leadCountTarget: 50 }).success).toBe(true);
    expect(targetUpsertSchema.safeParse({ userId: 'u1', bookingCountTarget: 3 }).success).toBe(true);
    expect(targetUpsertSchema.safeParse({ userId: 'u1', plotBookingCountTarget: 2 }).success).toBe(true);
    expect(targetUpsertSchema.safeParse({ userId: 'u1', apartmentBookingCountTarget: 4 }).success).toBe(true);
    expect(targetUpsertSchema.safeParse({ userId: 'u1', collectionTarget: 2_000_000 }).success).toBe(true);
  });

  it('rejects negative property-type booking targets', () => {
    expect(targetUpsertSchema.safeParse({ userId: 'u1', plotBookingCountTarget: -1 }).success).toBe(false);
    expect(targetUpsertSchema.safeParse({ userId: 'u1', apartmentBookingCountTarget: -1 }).success).toBe(false);
  });
});

describe('targetBulkSchema', () => {
  it('accepts a quarterly bulk upload', () => {
    const r = targetBulkSchema.safeParse({
      period: '2026-Q1',
      rows: [{ userId: 'u1', bookingValueTarget: 1_000_000 }],
    });
    expect(r.success).toBe(true);
  });

  it('rejects an empty rows array', () => {
    const r = targetBulkSchema.safeParse({ period: '2026-11', rows: [] });
    expect(r.success).toBe(false);
  });
});