import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@/lib/api';

const mocks = vi.hoisted(() => {
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([]),
        })),
      })),
    })),
    insert: vi.fn(),
    update: vi.fn(),
  };

  return {
    tx,
    findBooking: vi.fn(),
    transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
});

vi.mock('@/lib/db', () => ({
  db: {
    query: { bookings: { findFirst: mocks.findBooking } },
    transaction: mocks.transaction,
  },
}));

import { recordPayment } from '@/lib/services/collections';

const actor: Actor = {
  user: {
    id: 'admin-1',
    name: 'Admin',
    email: 'admin@example.test',
    role: 'ADMIN',
    permissions: [],
    isSuperAdmin: true,
  },
  ip: null,
  userAgent: null,
  path: '/',
  method: 'POST',
};

describe('recordPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findBooking.mockResolvedValue({
      id: 'booking-1',
      customerId: 'customer-1',
      salespersonId: 'admin-1',
      status: 'CONFIRMED',
    });
  });

  it('does not insert a payment when the milestone does not belong to the booking', async () => {
    await expect(
      recordPayment(actor, {
        bookingId: 'booking-1',
        amount: 1000,
        method: 'CASH',
        milestoneId: 'other-booking-milestone',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    expect(mocks.tx.insert).not.toHaveBeenCalled();
  });
});
