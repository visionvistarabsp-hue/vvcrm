import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Meeting creation notifications.
 *
 * A TEAM_LEADER creating a meeting must:
 *  - create an in-app ADMIN notification that links to the meeting,
 *  - enqueue one ADMIN email and a separate customer-safe email,
 *  - never email the TEAM_LEADER unless they are the client,
 *  - keep the meeting saved even when the email enqueue fails,
 *  - and still enforce lead ownership.
 */
const h = vi.hoisted(() => ({
  canAccess: true,
  lead: { id: 'lead-1', name: 'Amit Sharma', phone: '9876543210', email: 'amit@example.com' } as Record<string, unknown> | null,
  customer: null as Record<string, unknown> | null,
  project: null as Record<string, unknown> | null,
  assignee: { id: 'tl-1', name: 'Aadarsh Ojha', email: 'aadarsh@example.com' } as Record<string, unknown> | null,
  created: { id: 'meeting-1', type: 'SITE_VISIT', status: 'SCHEDULED', scheduledAt: new Date('2026-11-25T15:00:00.000Z') } as Record<string, unknown>,
  meetingRow: {
    id: 'meeting-1',
    assignedTo: 'tl-1',
    scheduledAt: new Date('2026-11-25T15:00:00.000Z'),
    status: 'SCHEDULED',
    type: 'SITE_VISIT',
    location: 'Whitefield site',
    notes: 'Bring brochure',
    leadId: 'lead-1',
    customerId: null,
    feedback: null,
    nextAction: null,
  } as Record<string, unknown>,
  meetingList: [] as Array<Record<string, unknown>>,
  adminEmails: ['admin@example.com'],
  notifyAdmins: vi.fn(async (_args: Record<string, unknown>) => {}),
  notifyUserOnce: vi.fn(async (_userId: string, _args: Record<string, unknown>) => {}),
  enqueueEmail: vi.fn(async (_to: string, _subject: string, _text: string, _opts: Record<string, unknown>) => ({ status: 'queued', id: 'job-1' })),
  audit: vi.fn(async (_entry: Record<string, unknown>) => {}),
  runAutomations: vi.fn(async (_event: string, _payload: Record<string, unknown>) => {}),
}));

vi.mock('@/lib/notifications', () => ({
  notifyAdmins: h.notifyAdmins,
  notifyUserOnce: h.notifyUserOnce,
  enqueueAdminNotificationEmail: h.enqueueEmail,
  enqueueNotificationEmail: h.enqueueEmail,
  getAdminNotificationEmails: async () => h.adminEmails,
}));

vi.mock('@/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('@/lib/services/automation', () => ({ runAutomations: h.runAutomations }));
vi.mock('@/lib/services/leads', () => ({
  canAccessLead: async () => h.canAccess,
  changeStatus: async () => undefined,
}));

vi.mock('@/lib/db', () => {
  const insertChain = () => {
    const c: any = {
      values() {
        return c;
      },
      onConflictDoNothing() {
        return c;
      },
      returning() {
        return Promise.resolve([h.created]);
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(undefined));
      },
    };
    return c;
  };
  const selectChain = () => {
    const c: any = {
      from() {
        return c;
      },
      where() {
        return c;
      },
      limit() {
        return c;
      },
      offset() {
        return c;
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve([{ count: h.meetingList.length }]));
      },
    };
    return c;
  };
  const updateChain = () => {
    const c: any = {
      set() {
        return c;
      },
      where() {
        return c;
      },
      returning() {
        return Promise.resolve([h.created]);
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(undefined));
      },
    };
    return c;
  };
  return {
    db: {
      query: {
        leads: { findFirst: async () => h.lead, findMany: async () => [] },
        customers: { findFirst: async () => h.customer, findMany: async () => [] },
        projects: { findFirst: async () => h.project, findMany: async () => [] },
        users: { findFirst: async () => h.assignee, findMany: async () => [] },
        meetings: { findFirst: async () => h.meetingRow, findMany: async () => h.meetingList },
      },
      insert: () => insertChain(),
      select: () => selectChain(),
      update: () => updateChain(),
      delete: () => ({ where: () => Promise.resolve(undefined) }),
    },
  };
});

const { createMeeting, listMeetings } = await import('@/lib/services/meetings');

const tlActor = {
  user: {
    id: 'tl-1',
    name: 'Aadarsh Ojha',
    email: 'aadarsh@example.com',
    role: 'TEAM_LEADER',
    permissions: ['meetings.manage'],
    isSuperAdmin: false,
  },
  ip: null,
  userAgent: null,
  path: '/api/meetings',
  method: 'POST',
} as never;

const adminActor = {
  user: {
    id: 'admin-1',
    name: 'Admin',
    email: 'admin@example.com',
    role: 'ADMIN',
    permissions: ['meetings.manage'],
    isSuperAdmin: true,
  },
  ip: null,
  userAgent: null,
  path: '/api/meetings',
  method: 'GET',
} as never;

const payload = {
  leadId: 'lead-1',
  type: 'SITE_VISIT',
  visitNumber: 1,
  scheduledAt: '2026-11-25T15:00:00.000Z',
  location: 'Whitefield site',
  notes: 'Bring brochure',
};

beforeEach(() => {
  h.canAccess = true;
  h.lead = { id: 'lead-1', name: 'Amit Sharma', phone: '9876543210', email: 'amit@example.com' };
  h.customer = null;
  h.project = null;
  h.assignee = { id: 'tl-1', name: 'Aadarsh Ojha', email: 'aadarsh@example.com' };
  h.meetingList = [];
  h.adminEmails = ['admin@example.com'];
  h.notifyAdmins.mockClear();
  h.notifyUserOnce.mockClear();
  h.enqueueEmail.mockClear();
  h.enqueueEmail.mockResolvedValue({ status: 'queued', id: 'job-1' });
  h.audit.mockClear();
  h.runAutomations.mockClear();
});

describe('createMeeting notifications', () => {
  it('creates the meeting and notifies ADMINs in-app with a meeting link', async () => {
    const created = await createMeeting(tlActor, payload);

    expect(created).toMatchObject({ id: 'meeting-1' });
    expect(h.notifyAdmins).toHaveBeenCalledTimes(1);

    const arg = h.notifyAdmins.mock.calls[0][0] as Record<string, any>;
    expect(arg.type).toBe('MEETING_CREATED');
    expect(arg.entityType).toBe('meeting');
    expect(arg.entityId).toBe('meeting-1');
    expect(arg.meta.url).toBe('/meetings');
    // Creator, client, schedule and details all present.
    expect(arg.body).toContain('Aadarsh Ojha');
    expect(arg.body).toContain('Amit Sharma');
    expect(arg.body).toContain('25 Nov');
    expect(arg.body).toContain('2026');
    expect(arg.body).toContain('Whitefield site');
    expect(arg.body).toContain('Bring brochure');
  });

  it('sends an internal ADMIN email and a separate customer-safe copy', async () => {
    await createMeeting(tlActor, payload);

    expect(h.enqueueEmail).toHaveBeenCalledTimes(2);
    const [to, subject, text, opts] = h.enqueueEmail.mock.calls[0] as [string, string, string, Record<string, any>];
    expect(to).toBe('admin@example.com');
    expect(subject).toContain('Amit Sharma');
    // TEAM_LEADER name and email are present in the body.
    expect(text).toContain('Aadarsh Ojha');
    expect(text).toContain('aadarsh@example.com');
    expect(text).toContain('Amit Sharma');
    expect(text).toContain('25 Nov');
    expect(text).toContain('2026');
    expect(text).toContain('SITE_VISIT');
    // Explicit creator identity lines required by the meeting email spec.
    expect(text).toContain('Meeting created by: Aadarsh Ojha');
    expect(text).toContain('Team Leader Email: aadarsh@example.com');
    // Deterministic digest key makes a retried producer idempotent.
    expect(opts.digestKey).toBe('meeting-created:meeting-1:admin@example.com');
    // The envelope sender is left to the transport (verified CRM mailbox); the
    // TEAM_LEADER identity travels in the display name and Reply-To instead of
    // spoofing an unauthorized From address.
    expect(opts.from).toBeUndefined();
    expect(opts.fromName).toBe('Aadarsh Ojha via CRM');
    expect(opts.replyTo).toBe('aadarsh@example.com');
    // Professional HTML body carries the same details.
    expect(typeof opts.html).toBe('string');
    expect(opts.html).toContain('SalesPoint CRM');
    expect(opts.html).toContain('Aadarsh Ojha');
    expect(opts.html).toContain('aadarsh@example.com');
    expect(opts.html).toContain('Amit Sharma');
    expect(opts.html).toContain('Whitefield site');
    expect(opts.html).toContain('Bring brochure');
    expect(opts.html).toContain('25 Nov');

    const [clientTo, clientSubject, clientText, clientOpts] = h.enqueueEmail.mock.calls[1] as [string, string, string, Record<string, any>];
    expect(clientTo).toBe('amit@example.com');
    expect(clientSubject).toContain('site visit');
    expect(clientText).toContain('Amit Sharma');
    expect(clientText).toContain('Whitefield site');
    expect(clientText).toContain('25 Nov');
    expect(clientText).not.toContain('Aadarsh Ojha');
    expect(clientText).not.toContain('admin@example.com');
    expect(clientText).not.toContain('Bring brochure');
    expect(clientOpts.digestKey).toBe('meeting-client-created:meeting-1:amit@example.com');
  });

  it('sends meeting email to the ADMIN and client, never to the TEAM_LEADER', async () => {
    await createMeeting(tlActor, payload);

    expect(h.enqueueEmail).toHaveBeenCalledTimes(2);
    const [to, , , opts] = h.enqueueEmail.mock.calls[0] as [string, string, string, Record<string, any>];
    expect(to).toBe(h.adminEmails[0]);
    expect(to).not.toBe('aadarsh@example.com');
    expect(h.enqueueEmail.mock.calls.map(([recipient]) => recipient)).toEqual([
      'admin@example.com',
      'amit@example.com',
    ]);
    // The TL address is never the envelope sender.
    expect(opts.from).toBeUndefined();
    expect(opts.fromName).not.toContain('aadarsh@example.com');
    expect(opts.replyTo).toBe('aadarsh@example.com');
  });

  it('never emails the TEAM_LEADER as an internal recipient', async () => {
    await createMeeting(tlActor, payload);

    expect(h.enqueueEmail).toHaveBeenCalledTimes(2);
    expect(h.enqueueEmail.mock.calls.every(([recipient]) => recipient !== 'aadarsh@example.com')).toBe(true);
  });

  it('still resolves the meeting as created when the email enqueue fails', async () => {
    h.enqueueEmail.mockRejectedValueOnce(new Error('queue unavailable'));

    await expect(createMeeting(tlActor, payload)).resolves.toMatchObject({ id: 'meeting-1' });
    expect(h.enqueueEmail).toHaveBeenCalledTimes(2);
    expect(h.enqueueEmail.mock.calls[1]?.[0]).toBe('amit@example.com');
  });

  it('rejects when the TEAM_LEADER cannot access the lead', async () => {
    h.canAccess = false;

    await expect(createMeeting(tlActor, payload)).rejects.toMatchObject({ status: 404 });
    expect(h.notifyAdmins).not.toHaveBeenCalled();
    expect(h.enqueueEmail).not.toHaveBeenCalled();
  });
});

describe('ADMIN meeting visibility', () => {
  it('lists a TEAM_LEADER-created meeting for an ADMIN', async () => {
    h.meetingList = [
      {
        id: 'meeting-1',
        type: 'SITE_VISIT',
        status: 'SCHEDULED',
        scheduledAt: new Date('2026-11-25T15:00:00.000Z'),
        title: null,
        lead: { id: 'lead-1', name: 'Amit Sharma', leadNo: 'LD-0001' },
        customer: null,
        project: null,
        assignee: { id: 'tl-1', name: 'Aadarsh Ojha' },
      },
    ];

    const res = await listMeetings(adminActor, { type: 'ALL', page: 1, pageSize: 25 });

    expect(res.total).toBe(1);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      id: 'meeting-1',
      contactName: 'Amit Sharma',
      assigneeName: 'Aadarsh Ojha',
    });
  });
});