import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * "Send Email to Admin" flow for meetings.
 *
 * A TEAM_LEADER can:
 *  - preview the ADMIN email without writing anything,
 *  - create the meeting and send the ADMIN email in one idempotent step,
 *  - read the real provider outcome (SENT / FAILED) instead of only "enqueued",
 *  - send a separate, customer-safe copy when the lead has an email,
 *  - and never email the TEAM_LEADER as an internal recipient.
 */
const h = vi.hoisted(() => ({
  canAccess: true,
  lead: { id: 'lead-1', name: 'Amit Sharma', phone: '9876543210', email: 'amit@example.com' } as Record<string, unknown> | null,
  customer: null as Record<string, unknown> | null,
  project: null as Record<string, unknown> | null,
  assignee: { id: 'tl-1', name: 'Aadarsh Ojha', email: 'aadarsh@example.com', role: 'TEAM_LEADER' } as Record<string, unknown> | null,
  created: { id: 'meeting-1', type: 'SITE_VISIT', status: 'SCHEDULED' } as Record<string, unknown>,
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
    createdAt: new Date('2026-11-24T09:00:00.000Z'),
    createdById: 'tl-1',
  } as Record<string, unknown>,
  adminEmails: ['admin@example.com'],
  selectResult: [] as Array<Record<string, unknown>>,
  existingJob: null as Record<string, unknown> | null,
  updateSet: vi.fn((_values: Record<string, unknown>) => undefined),
  insertCount: 0,
  notifyAdmins: vi.fn(async (_args: Record<string, unknown>) => {}),
  notifyUserOnce: vi.fn(async (_userId: string, _args: Record<string, unknown>) => {}),
  enqueueEmail: vi.fn(async (_to: string, _subject: string, _text: string, _opts: Record<string, unknown>) => ({ status: 'queued', id: 'job-1' })),
  processDueJobs: vi.fn(async (_max?: number) => 1),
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

vi.mock('@/lib/queue', () => ({ processDueJobs: h.processDueJobs }));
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
        h.insertCount += 1;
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
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(h.selectResult));
      },
    };
    return c;
  };
  const updateChain = () => {
    const c: any = {
      set(values: Record<string, unknown>) {
        h.updateSet(values);
        return c;
      },
      where() {
        return c;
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
        leads: { findFirst: async () => h.lead },
        customers: { findFirst: async () => h.customer },
        projects: { findFirst: async () => h.project },
        users: { findFirst: async () => h.assignee },
        meetings: { findFirst: async () => h.meetingRow },
        backgroundJobs: { findFirst: async () => h.existingJob },
      },
      insert: () => insertChain(),
      select: () => selectChain(),
      update: () => updateChain(),
      delete: () => ({ where: () => Promise.resolve(undefined) }),
    },
  };
});

const { buildMeetingEmailPreview, createMeetingForEmail, sendMeetingEmail, createMeeting } = await import('@/lib/services/meetings');

function makeActor(id: string, name: string, email: string) {
  return {
    user: {
      id,
      name,
      email,
      role: 'TEAM_LEADER',
      permissions: ['meetings.manage'],
      isSuperAdmin: false,
    },
    ip: null,
    userAgent: null,
    path: '/api/meetings',
    method: 'POST',
  } as never;
}

const tlActor = makeActor('tl-1', 'Aadarsh Ojha', 'aadarsh@example.com');

const draft = {
  leadId: 'lead-1',
  type: 'SITE_VISIT',
  visitNumber: 1,
  scheduledAt: '2026-11-25T15:00:00.000Z',
  location: 'Whitefield site',
  notes: 'Bring brochure',
};

beforeEach(() => {
  h.canAccess = true;
  h.selectResult = [];
  h.existingJob = null;
  h.lead = { id: 'lead-1', name: 'Amit Sharma', phone: '9876543210', email: 'amit@example.com' };
  h.customer = null;
  h.insertCount = 0;
  h.assignee = { id: 'tl-1', name: 'Aadarsh Ojha', email: 'aadarsh@example.com', role: 'TEAM_LEADER' };
  h.meetingRow.assignedTo = 'tl-1';
  h.meetingRow.customerId = null;
  h.meetingRow.createdById = 'tl-1';
  h.adminEmails = ['admin@example.com'];
  h.notifyAdmins.mockClear();
  h.notifyUserOnce.mockClear();
  h.updateSet.mockClear();
  h.enqueueEmail.mockClear();
  h.enqueueEmail.mockResolvedValue({ status: 'queued', id: 'job-1' });
  h.processDueJobs.mockClear();
  h.audit.mockClear();
});

describe('buildMeetingEmailPreview', () => {
  it('returns the ADMIN recipient and the same body the send uses, without writing', async () => {
    const preview = await buildMeetingEmailPreview(tlActor, draft);

    expect(preview.to).toBe('admin@example.com');
    expect(preview.adminEmails).toEqual(['admin@example.com']);
    expect(preview.clientEmail).toBe('amit@example.com');
    expect(preview.subject).toContain('Amit Sharma');
    expect(preview.text).toContain('Aadarsh Ojha');
    expect(preview.text).toContain('Amit Sharma');
    expect(preview.text).toContain('Whitefield site');
    expect(preview.html).toContain('Amit Sharma');
    // The preview carries the same sender identity the real send will use.
    expect(preview.fromName).toBe('Aadarsh Ojha via CRM');
    expect(preview.replyTo).toBe('aadarsh@example.com');
    expect(preview.text).toContain('Meeting created by: Aadarsh Ojha');
    expect(preview.text).toContain('Team Leader Email: aadarsh@example.com');
    expect(h.insertCount).toBe(0);
  });

  it('identifies TEAM_LEADER B when B creates the meeting', async () => {
    h.assignee = { id: 'tl-2', name: 'Fatima Sheikh', email: 'fatima@example.com', role: 'TEAM_LEADER' };
    const actorB = makeActor('tl-2', 'Fatima Sheikh', 'fatima@example.com');

    const preview = await buildMeetingEmailPreview(actorB, draft);

    expect(preview.fromName).toBe('Fatima Sheikh via CRM');
    expect(preview.replyTo).toBe('fatima@example.com');
    expect(preview.text).toContain('Meeting created by: Fatima Sheikh');
    expect(preview.text).toContain('Team Leader Email: fatima@example.com');
    expect(preview.text).not.toContain('Aadarsh Ojha');
  });

  it('ignores a sender email supplied by the browser and uses the DB user', async () => {
    const spoofed = { ...draft, from: 'ceo@evil.example', senderEmail: 'ceo@evil.example', replyTo: 'ceo@evil.example' };

    const preview = await buildMeetingEmailPreview(tlActor, spoofed);

    expect(preview.replyTo).toBe('aadarsh@example.com');
    expect(preview.fromName).toBe('Aadarsh Ojha via CRM');
    expect(preview.text).not.toContain('evil.example');
  });

  it('rejects a draft the TEAM_LEADER cannot own', async () => {
    h.canAccess = false;
    await expect(buildMeetingEmailPreview(tlActor, draft)).rejects.toMatchObject({ status: 404 });
  });
});

describe('createMeetingForEmail', () => {
  it('creates the meeting without sending the email inline', async () => {
    const meeting = await createMeetingForEmail(tlActor, draft, 'req_key_0001');

    expect(meeting).toMatchObject({ id: 'meeting-1' });
    // One insert for the meeting plus one for the lead activity row.
    expect(h.insertCount).toBeGreaterThanOrEqual(1);
    expect(h.enqueueEmail).not.toHaveBeenCalled();
  });

  it('returns the existing meeting on a retried requestKey', async () => {
    h.selectResult = [{ ...h.meetingRow, id: 'meeting-existing' }];
    const meeting = await createMeetingForEmail(tlActor, draft, 'req_key_0001');

    expect(meeting).toMatchObject({ id: 'meeting-existing' });
    expect(h.insertCount).toBe(0);
  });

  it('rejects a malformed requestKey', async () => {
    await expect(createMeetingForEmail(tlActor, draft, 'short')).rejects.toMatchObject({ status: 422 });
  });
});

describe('sendMeetingEmail', () => {
  it('reports SENT when the drained email job succeeded', async () => {
    h.selectResult = [{ status: 'DONE', lastError: null }];
    const result = await sendMeetingEmail(tlActor, 'meeting-1');

    expect(result.status).toBe('SENT');
    expect(result.to).toBe('admin@example.com');
    expect(result.error).toBeNull();
    expect(h.enqueueEmail).toHaveBeenCalledTimes(2);
    const [to, , , opts] = h.enqueueEmail.mock.calls[0] as [string, string, string, Record<string, any>];
    expect(to).toBe('admin@example.com');
    expect(opts.skipDrain).toBe(true);
    // Sender identity for the retry comes from the stored creator, not the caller.
    expect(opts.from).toBeUndefined();
    expect(opts.fromName).toBe('Aadarsh Ojha via CRM');
    expect(opts.replyTo).toBe('aadarsh@example.com');
    const [clientTo, , clientText, clientOpts] = h.enqueueEmail.mock.calls[1] as [string, string, string, Record<string, any>];
    expect(clientTo).toBe('amit@example.com');
    expect(clientText).not.toContain('Bring brochure');
    expect(clientText).not.toContain('admin@example.com');
    expect(clientOpts.digestKey).toBe('meeting-client-created:meeting-1:amit@example.com');
    expect(h.processDueJobs).toHaveBeenCalledTimes(1);
  });

  it('uses the linked customer email when the lead email is missing', async () => {
    h.lead = { ...h.lead!, email: null };
    h.customer = {
      id: 'customer-1',
      name: 'Amit Sharma',
      phone: '9876543210',
      email: 'customer@example.com',
      ownerId: 'tl-1',
      leadId: 'lead-1',
    };
    h.meetingRow.customerId = 'customer-1';
    h.selectResult = [{ status: 'DONE', lastError: null }];

    await sendMeetingEmail(tlActor, 'meeting-1');

    expect(h.enqueueEmail.mock.calls.map(([recipient]) => recipient)).toEqual([
      'admin@example.com',
      'customer@example.com',
    ]);
  });

  it('uses TEAM_LEADER B identity on retry when B created the meeting', async () => {
    h.assignee = { id: 'tl-2', name: 'Fatima Sheikh', email: 'fatima@example.com', role: 'TEAM_LEADER' };
    h.meetingRow.assignedTo = 'tl-2';
    h.meetingRow.createdById = 'tl-2';
    h.selectResult = [{ status: 'DONE', lastError: null }];
    const actorB = makeActor('tl-2', 'Fatima Sheikh', 'fatima@example.com');

    await sendMeetingEmail(actorB, 'meeting-1');

    const [, , , opts] = h.enqueueEmail.mock.calls[0] as [string, string, string, Record<string, any>];
    expect(opts.fromName).toBe('Fatima Sheikh via CRM');
    expect(opts.replyTo).toBe('fatima@example.com');
  });

  it('reports FAILED and surfaces the provider error', async () => {
    h.selectResult = [{ status: 'FAILED', lastError: 'smtp timeout' }];
    const result = await sendMeetingEmail(tlActor, 'meeting-1');

    expect(result.status).toBe('FAILED');
    expect(result.error).toBe('smtp timeout');
  });

  it('re-enqueues a previously failed job so an explicit retry can run', async () => {
    h.existingJob = { id: 'job-1', status: 'FAILED' };
    h.enqueueEmail.mockResolvedValue({ status: 'duplicate', id: 'job-1' });
    h.selectResult = [{ status: 'DONE', lastError: null }];

    const result = await sendMeetingEmail(tlActor, 'meeting-1');

    expect(result.status).toBe('SENT');
    expect(h.updateSet).toHaveBeenCalledTimes(2);
    expect(h.updateSet.mock.calls[0][0]).toMatchObject({ status: 'PENDING', attempts: 0 });
  });

  it('throws 404 when the meeting does not exist', async () => {
    const { db } = await import('@/lib/db');
    const original = db.query.meetings.findFirst;
    (db.query.meetings as any).findFirst = async () => undefined;
    await expect(sendMeetingEmail(tlActor, 'missing')).rejects.toMatchObject({ status: 404 });
    (db.query.meetings as any).findFirst = original;
  });
});

describe('createMeeting with explicit email opt-out', () => {
  it('does not enqueue the ADMIN email when skipEmail is set', async () => {
    await createMeeting(tlActor, draft, { skipEmail: true, requestKey: 'req_key_0002' });
    expect(h.enqueueEmail).not.toHaveBeenCalled();
  });
});