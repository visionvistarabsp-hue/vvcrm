import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * `notifyAdmins` fans an in-app notification out to every active ADMIN and must
 * be safe to call twice for the same entity (retried request). The db is mocked
 * so the select order is explicit: first the ADMIN list, then one "already
 * notified?" lookup per admin.
 */
const h = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  inserted: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/db', () => {
  const selectChain = () => {
    const rows = h.selectQueue.shift() ?? [];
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
        return Promise.resolve(resolve(rows));
      },
    };
    return c;
  };
  const insertChain = () => {
    const c: any = {
      values(v: Record<string, unknown>) {
        h.inserted.push(v);
        return c;
      },
      onConflictDoNothing() {
        return c;
      },
      returning() {
        return Promise.resolve([]);
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(undefined));
      },
    };
    return c;
  };
  return { db: { select: () => selectChain(), insert: () => insertChain() } };
});

const { notifyAdmins } = await import('@/lib/notifications');

beforeEach(() => {
  h.selectQueue.length = 0;
  h.inserted.length = 0;
});

describe('notifyAdmins', () => {
  it('creates one in-app notification per active ADMIN', async () => {
    h.selectQueue.push([{ id: 'admin-1' }, { id: 'admin-2' }]);
    h.selectQueue.push([]); // admin-1 has no existing notification
    h.selectQueue.push([]); // admin-2 has no existing notification

    await notifyAdmins({
      type: 'MEETING_CREATED',
      title: 'New meeting scheduled',
      body: 'Aadarsh Ojha created a new site visit with Amit Sharma.',
      entityType: 'meeting',
      entityId: 'meeting-1',
      meta: { url: '/meetings' },
    });

    expect(h.inserted).toHaveLength(2);
    expect(h.inserted.map((n) => n.userId)).toEqual(['admin-1', 'admin-2']);
    expect(h.inserted[0]).toMatchObject({
      type: 'MEETING_CREATED',
      entityType: 'meeting',
      entityId: 'meeting-1',
    });
  });

  it('skips an admin who already has the notification (retry-safe)', async () => {
    h.selectQueue.push([{ id: 'admin-1' }]);
    h.selectQueue.push([{ id: 'existing-notification' }]);

    await notifyAdmins({
      type: 'MEETING_CREATED',
      title: 'New meeting scheduled',
      body: 'Aadarsh Ojha created a new site visit with Amit Sharma.',
      entityType: 'meeting',
      entityId: 'meeting-1',
    });

    expect(h.inserted).toHaveLength(0);
  });

  it('does nothing when there are no active ADMINs', async () => {
    h.selectQueue.push([]);

    await notifyAdmins({ type: 'MEETING_CREATED', title: 't', body: 'b', entityType: 'meeting', entityId: 'm1' });

    expect(h.inserted).toHaveLength(0);
  });
});