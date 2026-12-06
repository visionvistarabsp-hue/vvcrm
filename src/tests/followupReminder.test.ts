import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Two guarantees added with the notification rework:
 *
 *  1. `computeReminderAt` turns "2:00 PM, remind me 10 minutes before" into
 *     1:50 PM, and falls back to the 60 minute default for null/invalid input.
 *  2. The notifications read API scopes every write to the authenticated user,
 *     accepts `{ id }` for one row and `{ all: true }` for everything, and
 *     rejects a request with neither. Before the fix the id was read from the
 *     route context (always empty), so a single-row mark silently updated
 *     nothing and `{ all: true }` was the only thing that ever worked.
 *
 * `src/lib/db` is mocked so no Postgres connection is opened; the assertions
 * are about the decision the route makes, not about SQL execution.
 */

const h = vi.hoisted(() => ({
  updates: [] as Array<{ set?: Record<string, unknown>; whereCalled: number }>,
  returning: [] as unknown[][],
}));

vi.mock('@/lib/db', () => {
  const update = () => {
    const entry: { set?: Record<string, unknown>; whereCalled: number } = { whereCalled: 0 };
    const chain: Record<string, unknown> = {};
    chain.set = (v: Record<string, unknown>) => {
      entry.set = v;
      return chain;
    };
    chain.where = () => {
      entry.whereCalled += 1;
      return chain;
    };
    chain.returning = () => {
      h.updates.push(entry);
      return Promise.resolve(h.returning.shift() ?? []);
    };
    return chain;
  };
  return { db: { update } };
});

beforeAll(() => {
  process.env.AUTH_DEMO_MODE = 'true';
});
afterAll(() => {
  delete process.env.AUTH_DEMO_MODE;
});
beforeEach(() => {
  h.updates.length = 0;
  h.returning.length = 0;
});

const { computeReminderAt } = await import('@/lib/services/followups');
const { POST } = await import('@/app/api/notifications/read/route');

function callPost(body: unknown) {
  const req = new NextRequest('https://example.test/api/notifications/read', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
  return (POST as (r: NextRequest, c: unknown) => Promise<Response>)(req, { params: Promise.resolve({}) });
}

describe('computeReminderAt', () => {
  const at = (iso: string) => new Date(iso);

  it('subtracts the remind-before minutes from the scheduled time', () => {
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), 10).toISOString()).toBe('2026-01-01T13:50:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), 0).toISOString()).toBe('2026-01-01T14:00:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), 60).toISOString()).toBe('2026-01-01T13:00:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), 1440).toISOString()).toBe('2025-12-31T14:00:00.000Z');
  });

  it('defaults to 60 minutes for null, negative or non-finite input', () => {
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), null).toISOString()).toBe('2026-01-01T13:00:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), undefined).toISOString()).toBe('2026-01-01T13:00:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), -5).toISOString()).toBe('2026-01-01T13:00:00.000Z');
    expect(computeReminderAt(at('2026-01-01T14:00:00.000Z'), Number.NaN).toISOString()).toBe('2026-01-01T13:00:00.000Z');
  });

  it('does not mutate the scheduled date', () => {
    const scheduled = at('2026-01-01T14:00:00.000Z');
    computeReminderAt(scheduled, 10);
    expect(scheduled.toISOString()).toBe('2026-01-01T14:00:00.000Z');
  });
});

describe('notifications read API', () => {
  it('marks everything read for the caller and reports the count', async () => {
    h.returning.push([{ id: 'n1' }, { id: 'n2' }]);

    const res = await callPost({ all: true });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, all: true, updated: 2 });
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]!.set!.readAt).toBeInstanceOf(Date);
    expect(h.updates[0]!.whereCalled).toBe(1);
  });

  it('marks a single notification read by id', async () => {
    h.returning.push([{ id: 'n1' }]);

    const res = await callPost({ id: 'n1' });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, id: 'n1', updated: 1 });
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]!.whereCalled).toBe(1);
  });

  it('reports zero when the id is already read', async () => {
    h.returning.push([]);

    const res = await callPost({ id: 'n1' });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, id: 'n1', updated: 0 });
    expect(h.updates).toHaveLength(1);
  });

  it('rejects a request with neither id nor all', async () => {
    const res = await callPost({});

    expect(res.status).toBe(400);
    expect(h.updates).toHaveLength(0);
  });

  it('treats the literal id "all" as mark-all', async () => {
    h.returning.push([{ id: 'n1' }]);

    const res = await callPost({ id: 'all' });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, all: true, updated: 1 });
  });
});