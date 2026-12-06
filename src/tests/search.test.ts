import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * `globalSearch` is exercised against a mocked db. The mock records the WHERE
 * clause built for each table so the tests can assert that name, lead number,
 * phone and whatsapp are all searched, that formatted phone input is
 * normalised, and that Team Leader ownership scoping is applied.
 */
const h = vi.hoisted(() => {
  const rowsByTable = new Map<unknown, unknown[]>();
  const whereByTable = new Map<unknown, unknown>();
  return { rowsByTable, whereByTable };
});

vi.mock('@/lib/db', () => {
  function makeSelect() {
    let table: unknown;
    const chain: any = {
      from(t: unknown) {
        table = t;
        return chain;
      },
      leftJoin() {
        return chain;
      },
      where(w: unknown) {
        h.whereByTable.set(table, w);
        return chain;
      },
      limit() {
        return chain;
      },
      orderBy() {
        return chain;
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(h.rowsByTable.get(table) ?? []));
      },
    };
    return chain;
  }
  return { db: { select: () => makeSelect() }, pool: {} };
});

import { globalSearch, leadSearchCondition, rankLeads, normalizeDigits } from '@/lib/services/search';
import { leads, customers, bookings, documents, projects } from '@/lib/db/schema';
import type { Actor } from '@/lib/api';

function actor(role: 'ADMIN' | 'TEAM_LEADER', id = 'tl-a'): Actor {
  return {
    user: { id, name: id, email: `${id}@example.test`, role, permissions: [], isSuperAdmin: role === 'ADMIN' },
    ip: null,
    userAgent: null,
    path: '/',
    method: 'GET',
  };
}

import { PgDialect } from 'drizzle-orm/pg-core';

/** Compile a drizzle condition to SQL text + bound parameters. */
function compile(node: unknown): { sql: string; params: unknown[] } {
  const { sql, params } = new PgDialect().sqlToQuery(node as never);
  return { sql, params };
}

function resetRows() {
  h.rowsByTable.clear();
  h.whereByTable.clear();
  h.rowsByTable.set(leads, []);
  h.rowsByTable.set(customers, []);
  h.rowsByTable.set(bookings, []);
  h.rowsByTable.set(documents, []);
  h.rowsByTable.set(projects, []);
}

beforeEach(resetRows);

describe('normalizeDigits', () => {
  it('strips spaces, hyphens and country-code formatting', () => {
    expect(normalizeDigits('+91 98765-43210')).toBe('919876543210');
    expect(normalizeDigits('(98765) 43210')).toBe('9876543210');
    expect(normalizeDigits('LD-02')).toBe('02');
    expect(normalizeDigits(null)).toBe('');
  });
});

describe('rankLeads', () => {
  it('sorts an exact lead-number match ahead of partial matches', () => {
    const rows = [{ leadNo: 'LD-0205' }, { leadNo: 'LD-02' }, { leadNo: 'LD-0208' }, { leadNo: 'LD-0300' }];
    expect(rankLeads(rows, 'LD-02').map((r) => r.leadNo)).toEqual(['LD-02', 'LD-0205', 'LD-0208', 'LD-0300']);
  });

  it('is case-insensitive and stable for equal scores', () => {
    const rows = [{ leadNo: 'LD-0205' }, { leadNo: 'ld-02' }, { leadNo: 'LD-0208' }];
    expect(rankLeads(rows, 'ld-02').map((r) => r.leadNo)).toEqual(['ld-02', 'LD-0205', 'LD-0208']);
  });
});

describe('leadSearchCondition', () => {
  it('searches name, lead number, phone and whatsapp for partial text', () => {
    const { sql, params } = compile(leadSearchCondition('LD-02', null));

    expect(sql).toContain('name');
    expect(sql).toContain('lead_no');
    expect(sql).toContain('phone');
    expect(sql).toContain('whatsapp');
    expect(params).toContain('%LD-02%');
  });

  it('normalises formatted phone input before partial matching', () => {
    const { params } = compile(leadSearchCondition('+91 98765-43210', null));

    expect(params).toContain('%919876543210%');
  });

  it('restricts Team Leaders to their own records and leaves Admins unscoped', () => {
    const tl = compile(leadSearchCondition('Riya', ['tl-a']));
    expect(tl.sql).toContain('owner_id');
    expect(tl.params).toContain('tl-a');

    const admin = compile(leadSearchCondition('Riya', null));
    expect(admin.sql).not.toContain('owner_id');
  });
});

describe('globalSearch', () => {
  it('returns the rich lead shape both consumers expect', async () => {
    h.rowsByTable.set(leads, [
      { id: 'l1', name: 'Riya Shah', leadNo: 'LD-0205', phone: '9876543210', status: 'NEW', ownerName: 'Alice' },
    ]);

    const res = await globalSearch(actor('ADMIN'), 'Riya', 6);

    expect(res.leads[0]).toEqual({
      id: 'l1',
      name: 'Riya Shah',
      leadNo: 'LD-0205',
      phone: '9876543210',
      status: 'NEW',
      ownerName: 'Alice',
    });
  });

  it('sorts an exact lead-number match first and keeps partial matches', async () => {
    h.rowsByTable.set(leads, [
      { id: 'l1', name: 'A', leadNo: 'LD-0205', phone: null, status: 'NEW', ownerName: null },
      { id: 'l2', name: 'B', leadNo: 'LD-02', phone: null, status: 'NEW', ownerName: null },
      { id: 'l3', name: 'C', leadNo: 'LD-0208', phone: null, status: 'NEW', ownerName: null },
    ]);

    const res = await globalSearch(actor('ADMIN'), 'LD-02', 6);

    expect(res.leads.map((l) => l.leadNo)).toEqual(['LD-02', 'LD-0205', 'LD-0208']);
  });

  it('returns the rich customer shape', async () => {
    h.rowsByTable.set(customers, [{ id: 'c1', name: 'Priya', phone: '9000000000', customerNo: 'CUST-1' }]);

    const res = await globalSearch(actor('ADMIN'), 'Priya', 6);

    expect(res.customers[0]).toEqual({ id: 'c1', name: 'Priya', phone: '9000000000', customerNo: 'CUST-1' });
  });

  it('returns empty groups when nothing matches', async () => {
    const res = await globalSearch(actor('ADMIN'), 'zzz-no-match', 6);

    expect(res.leads).toEqual([]);
    expect(res.customers).toEqual([]);
  });

  it('does not query every entity when the picker only needs people', async () => {
    await globalSearch(actor('ADMIN'), 'Riya', 6, 'people');

    expect(h.whereByTable.has(leads)).toBe(true);
    expect(h.whereByTable.has(customers)).toBe(true);
    expect(h.whereByTable.has(bookings)).toBe(false);
    expect(h.whereByTable.has(documents)).toBe(false);
    expect(h.whereByTable.has(projects)).toBe(false);
  });

  it('does not query the database for a blank search', async () => {
    const res = await globalSearch(actor('ADMIN'), '   ');

    expect(res).toEqual({ leads: [], customers: [], bookings: [], documents: [], projects: [] });
    expect(h.whereByTable.size).toBe(0);
  });

  it('scopes Team Leader lead search to their own records', async () => {
    await globalSearch(actor('TEAM_LEADER', 'tl-a'), 'Riya', 6);

    const { sql, params } = compile(h.whereByTable.get(leads));
    expect(sql).toContain('owner_id');
    expect(params).toContain('tl-a');
  });

  it('does not scope Admin lead search by owner', async () => {
    await globalSearch(actor('ADMIN'), 'Riya', 6);

    const { sql } = compile(h.whereByTable.get(leads));
    expect(sql).not.toContain('owner_id');
  });
});