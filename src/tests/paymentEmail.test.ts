import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bookingCreateSchema } from '@/lib/validators';

/**
 * Payment & schedule email flows + booking unit manual entry.
 *
 * A TEAM_LEADER (with bookings.manage) can:
 *  - preview the ADMIN email for a payment without writing anything,
 *  - create the payment and send the ADMIN email in one idempotent step,
 *  - read the real provider outcome (SENT / FAILED / QUEUED),
 *  - and never bypass the required email step.
 *
 * The same applies to payment schedules.
 *
 * The booking unit is now a free-text field (unitNo), not a dropdown.
 */

const h = vi.hoisted(() => ({
  booking: {
    id: 'booking-1',
    bookingNo: 'BK-0001',
    customerId: 'cust-1',
    leadId: null,
    projectId: 'proj-1',
    salespersonId: 'tl-1',
    unitNo: 'A-1204',
    unitId: null,
    saleValue: '5000000',
    status: 'CONFIRMED',
    createdById: 'tl-1',
  } as Record<string, unknown>,
  customer: { name: 'Ananya Sharma', phone: '9800000000', email: 'ananya@example.com' } as Record<string, unknown>,
  project: { name: 'Yuvraj Park', code: 'PROP-YUVRAJ' } as Record<string, unknown>,
  sender: { name: 'Riya Team', email: 'riya@example.com' } as Record<string, unknown>,
  adminEmails: ['admin@example.com'],
  createdPayment: { id: 'pay-1', amount: '50000', method: 'CASH', status: 'RECEIVED' } as Record<string, unknown>,
  existingPayment: null as Record<string, unknown> | null,
  jobStatuses: ['DONE'] as string[],
  enqueueOutcome: { status: 'queued' as 'queued' | 'duplicate' | 'failed', id: 'job-1' },
  clientQueueFail: false,
  clientEmail: vi.fn(async (_to: string, _subject: string, _text: string, _opts: Record<string, unknown>) =>
    h.clientQueueFail
      ? { status: 'failed' as const, id: 'client-job-failed', error: new Error('client queue unavailable') }
      : { status: 'queued' as const, id: 'client-job-1' }),
  selectQueue: [] as unknown[][],
  insertedPayments: [] as Array<Record<string, unknown>>,
  processDueJobs: vi.fn(async (_max?: number) => 1),
  audit: vi.fn(async (_entry: Record<string, unknown>) => {}),
  notifyUser: vi.fn(async (_id: string, _args: Record<string, unknown>) => {}),
}));

vi.mock('@/lib/db', () => {
  const selectChain = () => {
    const c: any = {
      from() { return c; },
      where() { return c; },
      orderBy() { return c; },
      limit() { return c; },
      then(resolve: (v: unknown) => unknown) {
        const rows = h.selectQueue.shift() ?? [];
        return Promise.resolve(resolve(rows));
      },
    };
    return c;
  };
  const insertChain = () => {
    const c: any = {
      values(v: Record<string, unknown>) {
        h.insertedPayments.push(v);
        return c;
      },
      returning() { return Promise.resolve([h.createdPayment]); },
      then(resolve: (v: unknown) => unknown) { return Promise.resolve(resolve(undefined)); },
    };
    return c;
  };
  const updateChain = () => {
    const c: any = {
      set() { return c; },
      where() { return c; },
      then(resolve: (v: unknown) => unknown) { return Promise.resolve(resolve(undefined)); },
    };
    return c;
  };
  const deleteChain = () => {
    const c: any = {
      where() { return c; },
      then(resolve: (v: unknown) => unknown) { return Promise.resolve(resolve(undefined)); },
    };
    return c;
  };
  return {
    db: {
      select: () => selectChain(),
      insert: () => insertChain(),
      update: () => updateChain(),
      delete: () => deleteChain(),
      transaction: async (fn: (tx: any) => Promise<unknown>) => {
        const tx = {
          delete: () => deleteChain(),
          insert: () => insertChain(),
          update: () => updateChain(),
          select: () => selectChain(),
        };
        return fn(tx);
      },
      query: {
        bookings: { findFirst: async () => h.booking },
        customers: { findFirst: async () => h.customer },
        projects: { findFirst: async () => h.project },
        users: { findFirst: async () => h.sender },
        backgroundJobs: {
          findFirst: async () => null,
        },
      },
    },
  };
});

vi.mock('@/lib/notifications', () => ({
  notifyUser: h.notifyUser,
  notifyUserOnce: h.notifyUser,
  enqueueAdminNotificationEmail: async () => h.enqueueOutcome,
  enqueueNotificationEmail: h.clientEmail,
  getAdminNotificationEmails: async () => h.adminEmails,
}));

vi.mock('@/lib/queue', () => ({ processDueJobs: h.processDueJobs }));
vi.mock('@/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('@/lib/services/automation', () => ({ runAutomations: vi.fn(async () => undefined) }));
vi.mock('@/lib/services/customers', () => ({
  convertLeadToCustomer: vi.fn(async () => null),
  createCustomer: vi.fn(async () => null),
}));
vi.mock('@/lib/services/commissions', () => ({
  createBookingCommissions: vi.fn(async () => undefined),
  reverseBookingCommissions: vi.fn(async () => undefined),
}));
vi.mock('@/lib/services/leads', () => ({
  canAccessLead: async () => true,
}));
vi.mock('@/lib/resend', () => ({
  senderDisplayName: (name: string | null) => name ? `${name} via CRM` : 'CRM',
  isValidEmail: (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim()),
  resolveEmailConfig: async () => null,
  sendEmail: vi.fn(async () => ({ id: 'sent' })),
  providerAllowsPerUserSender: () => false,
}));

const { buildPaymentEmailPreview, sendPaymentEmail, sendBookingEmail } = await import('@/lib/services/bookings');
const { buildScheduleEmailPreview: buildSchedPreview, sendScheduleEmail: sendSchedEmail } =
  await import('@/lib/services/collections');

const ACTOR = {
  user: { id: 'tl-1', name: 'Riya Team', email: 'riya@example.com', role: 'TEAM_LEADER' as const, permissions: ['bookings.manage'], isSuperAdmin: false },
  ip: null,
  userAgent: null,
  path: '/api/test',
  method: 'POST',
};

const PAYMENT_INPUT = {
  amount: 50000,
  method: 'CASH' as const,
  paymentDate: '2026-11-24T10:00:00.000Z',
  reference: 'CHQ-001',
  notes: 'First instalment',
};

beforeEach(() => {
  h.existingPayment = null;
  h.customer.email = 'ananya@example.com';
  h.jobStatuses = ['DONE'];
  h.enqueueOutcome = { status: 'queued', id: 'job-1' };
  h.selectQueue.length = 0;
  h.insertedPayments.length = 0;
  h.processDueJobs.mockClear();
  h.audit.mockClear();
  h.clientEmail.mockClear();
  h.clientQueueFail = false;
});

describe('booking unit manual entry validator', () => {
  it('accepts a unitNo text field', () => {
    const result = bookingCreateSchema.parse({
      projectId: 'proj-1',
      unitNo: 'A-1204',
      saleValue: 5000000,
      bookingDate: '2026-11-24T00:00:00.000Z',
      newCustomer: { name: 'Ananya', phone: '9800000000' },
    });
    expect(result.unitNo).toBe('A-1204');
  });

  it('trims whitespace from unitNo', () => {
    const result = bookingCreateSchema.parse({
      projectId: 'proj-1',
      unitNo: '  A-1204  ',
      saleValue: 5000000,
      bookingDate: '2026-11-24T00:00:00.000Z',
      newCustomer: { name: 'Ananya', phone: '9800000000' },
    });
    expect(result.unitNo).toBe('A-1204');
  });

  it('allows omitting unitNo (optional for backward compat)', () => {
    const result = bookingCreateSchema.parse({
      projectId: 'proj-1',
      saleValue: 5000000,
      bookingDate: '2026-11-24T00:00:00.000Z',
      newCustomer: { name: 'Ananya', phone: '9800000000' },
    });
    expect(result.unitNo).toBeUndefined();
  });
});

describe('buildPaymentEmailPreview', () => {
  it('includes booking, customer, project, unit, amount, method, and date', async () => {
    const preview = await buildPaymentEmailPreview(ACTOR, 'booking-1', PAYMENT_INPUT);
    expect(preview.to).toBe('admin@example.com');
    expect(preview.subject).toContain('Payment Received');
    expect(preview.subject).toContain('BK-0001');
    expect(preview.text).toContain('Ananya Sharma');
    expect(preview.text).toContain('Yuvraj Park');
    expect(preview.text).toContain('A-1204');
    expect(preview.text).toContain('50,000');
    expect(preview.text).toContain('CASH');
    expect(preview.payment.amount).toBe('50000');
    expect(preview.payment.method).toBe('CASH');
    expect(preview.clientEmail).toBe('ananya@example.com');
  });

  it('includes admin recipients in the body', async () => {
    const preview = await buildPaymentEmailPreview(ACTOR, 'booking-1', PAYMENT_INPUT);
    expect(preview.text).toContain('admin@example.com');
    expect(preview.adminEmails).toEqual(['admin@example.com']);
  });
});

describe('sendPaymentEmail', () => {
  it('creates a payment and returns SENT when jobs succeed', async () => {
    h.jobStatuses = ['DONE'];
    h.selectQueue.push([]); // existing payment check (none)
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null }))); // job statuses

    const result = await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);
    expect(result.status).toBe('SENT');
    expect(result.payment).toBeDefined();
    expect(h.insertedPayments.length).toBe(1);
    expect(h.clientEmail).toHaveBeenCalledWith(
      'ananya@example.com',
      expect.stringContaining('BK-0001'),
      expect.stringContaining('50,000'),
      expect.objectContaining({ digestKey: 'payment-client-created:pay-1:ananya@example.com', skipDrain: true }),
    );
    const clientBody = h.clientEmail.mock.calls[0][2];
    expect(clientBody).not.toContain('admin@example.com');
    expect(clientBody).not.toContain('Riya Team');
  });

  it('does not queue a payment email to a missing or invalid customer address', async () => {
    h.customer.email = 'not-an-email';
    h.selectQueue.push([]); // existing payment check
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null })));

    await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);

    expect(h.clientEmail).not.toHaveBeenCalled();
  });

  it('reports failure if the customer email cannot be queued', async () => {
    h.clientQueueFail = true;
    h.selectQueue.push([]); // existing payment check
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null })));

    const result = await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);

    expect(result.status).toBe('FAILED');
    expect(result.error).toContain('client queue unavailable');
  });

  it('returns FAILED when jobs fail', async () => {
    h.jobStatuses = ['FAILED'];
    h.selectQueue.push([]); // existing payment check
    h.selectQueue.push([{ status: 'FAILED', lastError: 'SMTP connection refused' }]);

    const result = await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);
    expect(result.status).toBe('FAILED');
    expect(result.error).toContain('SMTP connection refused');
  });

  it('returns QUEUED when jobs are still pending', async () => {
    h.jobStatuses = ['PENDING'];
    h.selectQueue.push([]); // existing payment check
    h.selectQueue.push([{ status: 'PENDING', lastError: null }]);

    const result = await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);
    expect(result.status).toBe('QUEUED');
    expect(result.error).toBeNull();
  });

  it('is idempotent: returns existing payment on retry with same requestKey', async () => {
    const existing = { ...h.createdPayment, id: 'pay-existing', receivedById: 'tl-1' };
    h.existingPayment = existing;
    h.selectQueue.push([existing]); // existing payment found
    h.jobStatuses = ['DONE'];
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null }))); // job statuses

    const result = await sendPaymentEmail(ACTOR, 'booking-1', 'req_key_12345678', PAYMENT_INPUT);
    expect(result.payment).toEqual(existing);
    expect(h.insertedPayments.length).toBe(0); // no new insert
  });
});

describe('sendBookingEmail', () => {
  it('sends a customer-safe booking confirmation when the customer has a valid email', async () => {
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null })));

    const result = await sendBookingEmail(ACTOR, 'booking-1');

    expect(result.status).toBe('SENT');
    expect(h.clientEmail).toHaveBeenCalledWith(
      'ananya@example.com',
      expect.stringContaining('BK-0001'),
      expect.stringContaining('Yuvraj Park'),
      expect.objectContaining({ digestKey: 'booking-client-created:booking-1:ananya@example.com' }),
    );
    const clientBody = h.clientEmail.mock.calls[0][2];
    expect(clientBody).not.toContain('admin@example.com');
    expect(clientBody).not.toContain('Riya Team');
  });
});

describe('buildScheduleEmailPreview', () => {
  const plan = [
    { name: 'Booking amount', dueDate: '2026-12-01', percentage: 20 },
    { name: 'Agreement', dueDate: '2027-01-15', percentage: 30 },
    { name: 'Possession', dueDate: '2027-06-30', percentage: 50 },
  ];

  it('includes booking, customer, property, unit, and all milestones', async () => {
    const preview = await buildSchedPreview(ACTOR, 'booking-1', plan);
    expect(preview.to).toBe('admin@example.com');
    expect(preview.subject).toContain('Payment Schedule');
    expect(preview.subject).toContain('BK-0001');
    expect(preview.text).toContain('Ananya Sharma');
    expect(preview.text).toContain('Yuvraj Park');
    expect(preview.text).toContain('A-1204');
    expect(preview.text).toContain('Booking amount');
    expect(preview.text).toContain('Agreement');
    expect(preview.text).toContain('Possession');
    expect(preview.schedule.totalPlanned).toBeGreaterThan(0);
    expect(preview.schedule.milestones).toHaveLength(3);
  });

  it('includes due dates and amounts for each milestone', async () => {
    const preview = await buildSchedPreview(ACTOR, 'booking-1', plan);
    for (const m of preview.schedule.milestones) {
      expect(m.dueDate).toBeTruthy();
      expect(parseFloat(m.amount)).toBeGreaterThan(0);
    }
  });
});

describe('sendScheduleEmail', () => {
  const plan = [
    { name: 'Booking amount', dueDate: '2026-12-01', percentage: 20 },
    { name: 'Possession', dueDate: '2027-06-30', percentage: 80 },
  ];

  it('saves the schedule and returns SENT when jobs succeed', async () => {
    h.jobStatuses = ['DONE'];
    h.selectQueue.push([]); // keyed schedule check (none)
    h.selectQueue.push([]); // existing milestones (none)
    h.selectQueue.push([]); // getSchedule milestones
    h.selectQueue.push([]); // getSchedule payments
    h.selectQueue.push(h.jobStatuses.map((s) => ({ status: s, lastError: null }))); // job statuses

    const result = await sendSchedEmail(ACTOR, 'booking-1', 'sched_key_123456', plan);
    expect(result.status).toBe('SENT');
    expect(h.clientEmail).toHaveBeenCalledWith(
      'ananya@example.com',
      expect.stringContaining('BK-0001'),
      expect.stringContaining('Booking amount'),
      expect.objectContaining({ digestKey: 'schedule-client-created:booking-1:sched_key_123456:ananya@example.com' }),
    );
    const clientBody = h.clientEmail.mock.calls[0][2];
    expect(clientBody).not.toContain('admin@example.com');
    expect(clientBody).not.toContain('Riya Team');
  });

  it('returns FAILED when jobs fail', async () => {
    h.jobStatuses = ['FAILED'];
    h.selectQueue.push([]); // keyed schedule check
    h.selectQueue.push([]); // existing milestones
    h.selectQueue.push([]); // getSchedule milestones
    h.selectQueue.push([]); // getSchedule payments
    h.selectQueue.push([{ status: 'FAILED', lastError: 'Email bounced' }]); // job statuses

    const result = await sendSchedEmail(ACTOR, 'booking-1', 'sched_key_123456', plan);
    expect(result.status).toBe('FAILED');
    expect(result.error).toContain('Email bounced');
  });
});