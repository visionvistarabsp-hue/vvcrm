import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  resolveVisibleUserIds: vi.fn(),
}));
vi.mock('@/lib/audit', () => ({ writeAudit: vi.fn() }));
vi.mock('@/lib/services/users', () => ({ assertAssignableTarget: vi.fn() }));

const { incrementPropertyBookingCount } = await import('@/lib/services/targets');

describe('property-type booking targets', () => {
  it('counts plot and apartment bookings separately', () => {
    const actual = { plotBookingCount: 0, apartmentBookingCount: 0 };

    incrementPropertyBookingCount(actual, 'PLOT');
    incrementPropertyBookingCount(actual, 'APARTMENT');
    incrementPropertyBookingCount(actual, 'PLOT');

    expect(actual).toEqual({ plotBookingCount: 2, apartmentBookingCount: 1 });
  });

  it('does not classify other project types as plot or apartment', () => {
    const actual = { plotBookingCount: 0, apartmentBookingCount: 0 };

    incrementPropertyBookingCount(actual, 'VILLA');
    incrementPropertyBookingCount(actual, null);

    expect(actual).toEqual({ plotBookingCount: 0, apartmentBookingCount: 0 });
  });
});
