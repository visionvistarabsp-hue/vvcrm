import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  insertValues: [] as unknown[],
  meetingRows: [] as Record<string, unknown>[],
  meetingRow: null as Record<string, unknown> | null,
  total: 0,
}));

vi.mock('@/lib/db', () => {
  const selectChain = () => {
    const chain: any = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      innerJoin: () => chain,
      groupBy: () => chain,
      limit: () => Promise.resolve([]),
      then: (resolve: any, reject?: any) =>
        Promise.resolve([{ count: h.total }]).then(resolve, reject),
    };
    return chain;
  };

  const insertChain = () => {
    const chain: any = {
      values: (value: unknown) => {
        h.insertValues.push(value);
        return chain;
      },
      onConflictDoNothing: () => chain,
      returning: () => Promise.resolve([{ id: 'meeting-1' }]),
      then: (resolve: any, reject?: any) => Promise.resolve(undefined).then(resolve, reject),
    };
    return chain;
  };

  return {
    db: {
      select: selectChain,
      insert: insertChain,
      query: {
        meetings: {
          findFirst: async () => h.meetingRow,
          findMany: async () => h.meetingRows,
        },
        leads: { findFirst: async () => null },
        customers: { findFirst: async () => null },
        projects: { findFirst: async () => null },
        users: { findMany: async () => [], findFirst: async () => null },
      },
    },
  };
});

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual };
});

vi.mock('@/lib/audit', () => ({ writeAudit: vi.fn(async () => {}) }));
vi.mock('@/lib/notifications', () => ({
  enqueueAdminNotificationEmail: vi.fn(async () => {}),
  enqueueNotificationEmail: vi.fn(async () => ({ status: 'queued', id: 'job-1' })),
  getAdminNotificationEmails: vi.fn(async () => []),
  notifyAdmins: vi.fn(async () => {}),
  notifyUserOnce: vi.fn(async () => {}),
}));
vi.mock('@/lib/resend', () => ({ senderDisplayName: () => 'Test User' }));
vi.mock('@/lib/services/leads', () => ({ canAccessLead: async () => true, changeStatus: vi.fn() }));
vi.mock('@/lib/services/automation', () => ({ runAutomations: vi.fn(async () => {}) }));
vi.mock('@/lib/queue', () => ({ processDueJobs: vi.fn(async () => {}) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/useApi', () => ({
  useApi: () => ({ data: { items: [] } }),
}));

const { meetingCreateSchema } = await import('@/lib/validators');
const { createMeeting, createMeetingForEmail, listMeetings } = await import('@/lib/services/meetings');
const { buildMeetingPayload } = await import('@/lib/meetingPayload');
const meetingNewPage = await import('@/app/(app)/meetings/new/page');

const actor = {
  user: { id: 'user-1', name: 'Test User', role: 'ADMIN' },
} as never;

function meetingInsert(): Record<string, unknown> {
  const row = h.insertValues.find(
    (value) => typeof value === 'object' && value !== null && 'scheduledAt' in value && 'createdById' in value,
  );
  if (!row) throw new Error('No meeting insert captured');
  return row as Record<string, unknown>;
}

describe('meeting unit number', () => {
  beforeEach(() => {
    h.insertValues.length = 0;
    h.meetingRows = [];
    h.meetingRow = null;
    h.total = 0;
  });

  it('meetingCreateSchema trims the optional unit number', () => {
    const parsed = meetingCreateSchema.parse({
      leadId: 'lead-1',
      type: 'MEETING',
      scheduledAt: '2026-12-01T10:00:00.000Z',
      unitNo: '  A-1203  ',
    });

    expect(parsed.unitNo).toBe('A-1203');
  });

  it('createMeeting persists the unit number on the meeting insert', async () => {
    await createMeeting(actor, {
      leadId: 'lead-1',
      type: 'MEETING',
      scheduledAt: '2026-12-01T10:00:00.000Z',
      unitNo: 'A-1203',
    });

    expect(meetingInsert().unitNo).toBe('A-1203');
  });

  it('createMeetingForEmail persists the trimmed unit number on the meeting insert', async () => {
    await createMeetingForEmail(actor, {
      leadId: 'lead-1',
      type: 'MEETING',
      scheduledAt: '2026-12-01T10:00:00.000Z',
      unitNo: '  A-1203  ',
    }, 'req_key_0001');

    expect(meetingInsert().unitNo).toBe('A-1203');
  });

  it('listMeetings returns the stored unit number to the meetings page', async () => {
    h.meetingRows = [{ id: 'meeting-1', unitNo: 'A-1203' }];
    h.total = 1;

    const result = await listMeetings(actor, { type: 'ALL', page: 1, pageSize: 20 });

    expect(result.items[0]?.unitNo).toBe('A-1203');
  });

  it('the new meeting form exposes a unit number field', () => {
    const NewMeetingPage = (meetingNewPage as { default: ComponentType }).default;

    const html = renderToStaticMarkup(createElement(NewMeetingPage));

    expect(html).toContain('Unit');
    expect(html).toContain('Optional — e.g. A-1203');
  });

  it('the new meeting payload includes the entered unit number', () => {
    const payload = buildMeetingPayload({
      type: 'MEETING',
      projectId: '',
      visitNumber: '1',
      title: 'Walkthrough',
      scheduledAt: '2026-12-01T10:00',
      location: 'Site',
      notes: '',
      unitNo: '  A-1203  ',
    }, { kind: 'lead', id: 'lead-1', label: 'Lead One' });

    expect(payload).toEqual(expect.objectContaining({ leadId: 'lead-1', unitNo: '  A-1203  ' }));
  });
});
