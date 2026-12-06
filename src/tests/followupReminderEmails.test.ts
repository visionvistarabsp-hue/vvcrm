import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  handlers: {} as Record<string, (payload: unknown) => Promise<void>>,
  queued: [] as Array<{ to: string; subject: string; text: string; opts: Record<string, unknown> }>,
  row: {
    status: 'PENDING',
    assignedTo: 'tl-1',
    scheduledAt: new Date('2026-11-25T15:00:00.000Z'),
    reminderAt: new Date('2026-11-25T14:50:00.000Z'),
    reminderSent: false,
    leadId: 'lead-1',
    customerId: null,
    notes: 'Internal note',
    type: 'CALL',
  } as Record<string, unknown>,
  lead: { name: 'Amit Sharma', email: 'amit@example.com' } as Record<string, unknown>,
  customer: { name: 'Ananya Sharma', email: 'ananya@example.com' } as Record<string, unknown>,
  assignee: {
    managerId: null,
    email: 'aadarsh@example.com',
    role: 'TEAM_LEADER',
    isActive: true,
  } as Record<string, unknown>,
}));

vi.mock('@/lib/db', () => {
  const selectChain = () => {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain;
    chain.where = () => chain;
    chain.limit = () => Promise.resolve([]);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolve([]));
    return chain;
  };
  const insertChain = () => {
    const chain: Record<string, unknown> = {};
    chain.values = () => chain;
    chain.onConflictDoNothing = () => chain;
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolve(undefined));
    return chain;
  };
  return {
    db: {
      query: {
        followups: { findFirst: async () => h.row },
        leads: { findFirst: async () => h.lead },
        customers: { findFirst: async () => h.customer },
        users: { findFirst: async () => h.assignee },
      },
      select: () => selectChain(),
      insert: () => insertChain(),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: 'followup-1' }],
          }),
        }),
      }),
    },
  };
});

vi.mock('@/lib/queue', () => ({
  enqueueJobOnce: vi.fn(),
  enqueueJobOnceDetailed: async (
    _type: string,
    payload: { to: string; subject: string; text: string },
    opts: Record<string, unknown>,
  ) => {
    h.queued.push({ ...payload, opts });
    return { status: 'queued', id: `job-${h.queued.length}` };
  },
  hasJobHandler: () => false,
  registerJobHandler: (type: string, handler: (payload: unknown) => Promise<void>) => {
    h.handlers[type] = handler;
  },
}));

const { registerReminderHandler } = await import('@/lib/notifications');

beforeEach(() => {
  h.handlers = {};
  h.queued.length = 0;
  h.row = {
    status: 'PENDING',
    assignedTo: 'tl-1',
    scheduledAt: new Date('2026-11-25T15:00:00.000Z'),
    reminderAt: new Date('2026-11-25T14:50:00.000Z'),
    reminderSent: false,
    leadId: 'lead-1',
    customerId: null,
    notes: 'Internal note',
    type: 'CALL',
  };
  h.lead = { name: 'Amit Sharma', email: 'amit@example.com' };
  h.customer = { name: 'Ananya Sharma', email: 'ananya@example.com' };
  h.assignee = {
    managerId: null,
    email: 'aadarsh@example.com',
    role: 'TEAM_LEADER',
    isActive: true,
  };
});

async function fireReminder() {
  await registerReminderHandler();
  await h.handlers.REMINDER({
    followupId: 'followup-1',
    userId: 'tl-1',
    scheduledAt: '2026-11-25T14:50:00.000Z',
  });
}

describe('follow-up reminder emails', () => {
  it('emails the assigned Team Leader and client with separate safe messages', async () => {
    await fireReminder();

    expect(h.queued.map((job) => job.to)).toEqual(['aadarsh@example.com', 'amit@example.com']);
    expect(h.queued[0]?.opts.digestKey).toBe('followup-assignee-reminder:followup-1:tl-1:2026-11-25T14:50:00.000Z');
    expect(h.queued[0]?.text).toContain('Internal note');
    expect(h.queued[1]?.opts.digestKey).toBe('followup-client-reminder:followup-1:amit@example.com:2026-11-25T14:50:00.000Z');
    expect(h.queued[1]?.text).toContain('Amit Sharma');
    expect(h.queued[1]?.text).not.toContain('Internal note');
  });

  it('skips the client email when the stored address is invalid', async () => {
    h.lead.email = 'invalid-address';

    await fireReminder();

    expect(h.queued.map((job) => job.to)).toEqual(['aadarsh@example.com']);
  });

  it('uses the customer record email when the follow-up belongs to a customer', async () => {
    h.row.leadId = null;
    h.row.customerId = 'customer-1';

    await fireReminder();

    expect(h.queued.map((job) => job.to)).toEqual(['aadarsh@example.com', 'ananya@example.com']);
    expect(h.queued[1]?.text).toContain('Ananya Sharma');
  });
});
