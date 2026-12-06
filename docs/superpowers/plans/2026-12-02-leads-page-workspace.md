# Leads Page Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `/leads` into a complete daily workspace for Admin and Team Leader: full filters, sorting, page size, quick views, row/bulk actions, filter-parity export, safe assignee picker, and a closed Team Leader scope leak.

**Architecture:** Keep list state in `src/app/(app)/leads/page.tsx`. Add pure client helpers in `src/lib/leadUi.ts` and CSV/date helpers in `src/lib/utils.ts`. Share one server-side filter builder between list and export in `src/lib/services/leads.ts`. Add one small `/api/users/assignable` route and one reusable `LeadActionsDialog` for row/bulk status and assignment.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Tailwind with existing clay tokens, Drizzle ORM, Vitest, existing local UI primitives (`Button`, `Select`, `Menu`, `Dialog`, etc.).

## Global Constraints

- Do not implement until this plan is explicitly approved.
- Do not commit; the working tree is already dirty and the user has not asked for a commit.
- Do not add code comments unless asked.
- Do not add placeholder words or temporary markers.
- Do not change `src/components/ui.tsx`, `src/app/globals.css`, or `tailwind.config.ts`.
- Do not change database schema, migrations, dependencies, the minimal new-lead form, or `src/lib/lead-form.ts`.
- Do not add CSV import.
- Do not add bulk delete, soft delete, undo, saved views, shareable filter URLs, column preferences, or inline scheduling.
- Do not import `hasPermission` from `src/lib/api.ts` into client code.
- Hide permission-gated actions while `/api/auth/me` is loading or failed.
- Server routes stay authoritative; stale UI must still show server errors.
- Keep values in the forms the API already returns; do not add state-shape conversions beyond the documented filter state.
- Verification commands must run one at a time. Do not run `typecheck` and `build` concurrently.
- Do not print or share `.env` values, credentials, tokens, Meta token values, or admin login details.
- Do not run `npm run check:meta`; it is expected to fail with empty Meta token values and is out of scope.
- `rg` is unavailable; use `grep` with `include` when searching.

---

## File Structure

- `src/lib/utils.ts`: add `csvCell`, `toCsv`, `parseDateBound`.
- `src/lib/leadUi.ts` (new): client-safe permission check, overdue detection, sort parsing, quick-view mapping, list/export query builder, WhatsApp URL, status options.
- `src/lib/services/leads.ts`: shared `leadFilterWhere`, list sort, `exportLeads`, `ownerId`/`duplicate` filters, scope-first fix, date-bound fix.
- `src/lib/services/users.ts`: add `listAssignableUsersForPicker`.
- `src/app/api/leads/route.ts`: pass `ownerId`, `duplicate`, `sort`.
- `src/app/api/users/assignable/route.ts` (new): safe picker endpoint.
- `src/app/api/leads/[id]/status/route.ts`: require `leads.update`.
- `src/app/api/export/leads/route.ts`: permission, filter parity, safe CSV.
- `src/components/LeadActionsDialog.tsx` (new): row/bulk status, assign, single delete confirmation.
- `src/app/(app)/leads/page.tsx`: list workspace.
- `src/app/(app)/leads/[id]/page.tsx`: permission-gated actions, safe assignee picker, valid status choices.
- `src/tests/leadWorkspace.test.ts` (new): pure helper tests.
- `src/tests/leadExport.test.ts` (new): CSV/date/query tests.
- `src/tests/integration/auth-workflow.test.ts`: DB-gated scope/owner filter coverage.

---

### Task 1: Add pure client and CSV helpers with tests

**Files:**
- Create: `src/tests/leadWorkspace.test.ts`
- Create: `src/tests/leadExport.test.ts`
- Modify: `src/lib/utils.ts`
- Create: `src/lib/leadUi.ts`

**Interfaces:**
- Produces: `csvCell(value: unknown): string`, `toCsv(headers: string[], rows: unknown[][]): string`, `parseDateBound(value: string | null | undefined, end: boolean): Date | undefined`.
- Produces: `Me`, `LeadSort`, `LeadQuickView`, `LeadQuery`, `LEAD_SORT_OPTIONS`, `canLeadAction`, `isOverdueFollowup`, `normalizeLeadSort`, `quickViewFilters`, `buildLeadSearchParams`, `whatsappHref`, `leadStatusOptions`.

- [ ] **Step 1: Create `src/tests/leadWorkspace.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  canLeadAction,
  isOverdueFollowup,
  leadStatusOptions,
  normalizeLeadSort,
  quickViewFilters,
  whatsappHref,
} from '@/lib/leadUi';

describe('canLeadAction', () => {
  it('allows super admins', () => {
    expect(canLeadAction({ user: { isSuperAdmin: true, permissions: [] } }, 'leads.delete')).toBe(true);
  });

  it('uses explicit permissions', () => {
    expect(canLeadAction({ user: { isSuperAdmin: false, permissions: ['leads.update'] } }, 'leads.update')).toBe(true);
    expect(canLeadAction({ user: { isSuperAdmin: false, permissions: ['leads.update'] } }, 'leads.delete')).toBe(false);
  });

  it('hides actions without usable auth data', () => {
    expect(canLeadAction(null, 'leads.update')).toBe(false);
    expect(canLeadAction({ user: null }, 'leads.update')).toBe(false);
    expect(canLeadAction({ user: { isSuperAdmin: false } }, 'leads.update')).toBe(false);
  });
});

describe('isOverdueFollowup', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');

  it('flags past pending follow-ups', () => {
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'NEW', now)).toBe(true);
  });

  it('does not flag future or missing follow-ups', () => {
    expect(isOverdueFollowup('2026-12-03T12:00:00.000Z', 'NEW', now)).toBe(false);
    expect(isOverdueFollowup(null, 'NEW', now)).toBe(false);
  });

  it('does not flag closed leads', () => {
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'DEAL_COMPLETED', now)).toBe(false);
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'CANCELLED', now)).toBe(false);
  });
});

describe('normalizeLeadSort', () => {
  it('accepts the whitelist', () => {
    expect(normalizeLeadSort('oldest')).toBe('oldest');
    expect(normalizeLeadSort('name')).toBe('name');
    expect(normalizeLeadSort('updated')).toBe('updated');
    expect(normalizeLeadSort('newest')).toBe('newest');
  });

  it('falls back to newest for unknown or missing values', () => {
    expect(normalizeLeadSort('created')).toBe('newest');
    expect(normalizeLeadSort('')).toBe('newest');
    expect(normalizeLeadSort(null)).toBe('newest');
    expect(normalizeLeadSort(undefined)).toBe('newest');
  });
});

describe('quickViewFilters', () => {
  it('maps duplicates to isDuplicate, not status', () => {
    expect(quickViewFilters('duplicates')).toEqual({ status: '', owner: '', ownerId: '', duplicate: true });
  });

  it('maps the remaining chips', () => {
    expect(quickViewFilters('all')).toEqual({ status: '', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('open')).toEqual({ status: 'OPEN', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('closed')).toEqual({ status: 'CLOSED', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('mine')).toEqual({ status: '', owner: 'mine', ownerId: '', duplicate: false });
    expect(quickViewFilters('unassigned')).toEqual({ status: '', owner: 'unassigned', ownerId: '', duplicate: false });
  });
});

describe('whatsappHref', () => {
  it('prefers stored WhatsApp and prefixes 10-digit numbers', () => {
    expect(whatsappHref('9876500001', null)).toBe('https://wa.me/919876500001');
  });

  it('falls back to phone', () => {
    expect(whatsappHref(null, '9876500002')).toBe('https://wa.me/919876500002');
    expect(whatsappHref('', '9876500002')).toBe('https://wa.me/919876500002');
  });

  it('keeps already-prefixed numbers untouched', () => {
    expect(whatsappHref('919876500003', null)).toBe('https://wa.me/919876500003');
  });

  it('returns null without a usable number', () => {
    expect(whatsappHref(null, null)).toBe(null);
    expect(whatsappHref('', '')).toBe(null);
  });
});

describe('leadStatusOptions', () => {
  it('excludes the current status and filters invalid transitions', () => {
    const options = leadStatusOptions('NEW', 'TEAM_LEADER');
    expect(options).toContain('CONTACTED');
    expect(options).not.toContain('NEW');
  });

  it('lets Admin reopen a terminal lead to NEW', () => {
    expect(leadStatusOptions('DEAL_COMPLETED', 'ADMIN')).toContain('NEW');
    expect(leadStatusOptions('DEAL_COMPLETED', 'TEAM_LEADER')).not.toContain('NEW');
  });

  it('returns every known status when there is no current status', () => {
    expect(leadStatusOptions(undefined, 'TEAM_LEADER')).toHaveLength(19);
  });
});
```

- [ ] **Step 2: Create `src/tests/leadExport.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { csvCell, parseDateBound, toCsv } from '@/lib/utils';
import { buildLeadSearchParams, type LeadQuery } from '@/lib/leadUi';

const BASE: LeadQuery = {
  page: 1,
  pageSize: 25,
  status: '',
  owner: '',
  ownerId: '',
  duplicate: false,
  q: '',
  source: '',
  priority: '',
  projectId: '',
  from: '',
  to: '',
  sort: 'newest',
};

describe('csvCell', () => {
  it('quotes commas, quotes, and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('prefixes formula-like cells', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+91')).toBe("'+91");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('-2')).toBe("'-2");
  });

  it('renders null and undefined as empty', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('toCsv', () => {
  it('joins a header and escaped rows', () => {
    expect(toCsv(['a', 'b'], [['1', '2'], ['x,y', 'z"w']])).toBe('a,b\n1,2\n"x,y","z""w"');
  });
});

describe('parseDateBound', () => {
  it('expands date-only bounds to start and end of day', () => {
    expect(parseDateBound('2026-12-02', false)?.toISOString()).toBe(new Date('2026-12-02T00:00:00.000').toISOString());
    expect(parseDateBound('2026-12-02', true)?.toISOString()).toBe(new Date('2026-12-02T23:59:59.999').toISOString());
  });

  it('passes ISO datetimes through unchanged', () => {
    const iso = '2026-12-02T10:30:00.000Z';
    expect(parseDateBound(iso, true)?.toISOString()).toBe(iso);
  });

  it('returns undefined for empty or invalid text', () => {
    expect(parseDateBound('', true)).toBeUndefined();
    expect(parseDateBound(null, true)).toBeUndefined();
    expect(parseDateBound('not-a-date', false)).toBeUndefined();
  });
});

describe('buildLeadSearchParams', () => {
  it('builds the same parameters for list and export', () => {
    const sp = buildLeadSearchParams({
      ...BASE,
      page: 2,
      pageSize: 50,
      status: 'OPEN',
      owner: 'mine',
      ownerId: 'user-1',
      duplicate: true,
      q: 'riya',
      source: 'MANUAL',
      priority: 'HIGH',
      projectId: 'project-1',
      from: '2026-01-01',
      to: '2026-01-31',
      sort: 'name',
    });

    expect(sp.get('page')).toBe('2');
    expect(sp.get('pageSize')).toBe('50');
    expect(sp.get('status')).toBe('OPEN');
    expect(sp.get('owner')).toBe('mine');
    expect(sp.get('ownerId')).toBe('user-1');
    expect(sp.get('duplicate')).toBe('true');
    expect(sp.get('q')).toBe('riya');
    expect(sp.get('source')).toBe('MANUAL');
    expect(sp.get('priority')).toBe('HIGH');
    expect(sp.get('projectId')).toBe('project-1');
    expect(sp.get('from')).toBe('2026-01-01');
    expect(sp.get('to')).toBe('2026-01-31');
    expect(sp.get('sort')).toBe('name');
  });

  it('normalizes unknown sort values', () => {
    expect(buildLeadSearchParams({ ...BASE, sort: 'bad' }).get('sort')).toBe('newest');
  });
});
```

- [ ] **Step 3: Run the new tests to verify they fail**

Run: `npm test -- src/tests/leadWorkspace.test.ts src/tests/leadExport.test.ts`

Expected: FAIL because `@/lib/leadUi` does not exist and `csvCell`/`toCsv`/`parseDateBound` are not exported.

- [ ] **Step 4: Add CSV and date helpers to `src/lib/utils.ts`**

Append after `endOfDay`:

```ts
export function parseDateBound(value: string | null | undefined, end: boolean): Date | undefined {
  if (!value) return undefined;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = dateOnly ? new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}`) : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\n');
}
```

- [ ] **Step 5: Create `src/lib/leadUi.ts`**

```ts
import { CLOSED_STATUSES, LEAD_STATUSES, type LeadStatus, type Permission } from './constants';
import { canReopen, validateStatusChange } from './services/statusMachine';

export type Me = {
  user?: {
    id?: string;
    role?: string;
    permissions?: string[];
    isSuperAdmin?: boolean;
  } | null;
} | null;

export type LeadSort = 'newest' | 'oldest' | 'name' | 'updated';
export type LeadQuickView = 'all' | 'open' | 'closed' | 'mine' | 'unassigned' | 'duplicates';

export type LeadQuery = {
  page: number;
  pageSize: number;
  status: string;
  owner: string;
  ownerId: string;
  duplicate: boolean;
  q: string;
  source: string;
  priority: string;
  projectId: string;
  from: string;
  to: string;
  sort: string;
};

export const LEAD_SORT_OPTIONS: Array<{ value: LeadSort; label: string }> = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'name', label: 'Name A-Z' },
  { value: 'updated', label: 'Recently updated' },
];

const LEAD_SORTS: LeadSort[] = ['newest', 'oldest', 'name', 'updated'];

export function canLeadAction(me: Me | null | undefined, permission: Permission): boolean {
  return Boolean(me?.user?.isSuperAdmin || me?.user?.permissions?.includes(permission));
}

export function isOverdueFollowup(
  next: string | Date | null | undefined,
  status?: string | null,
  now: Date = new Date(),
): boolean {
  if (!next) return false;
  if (status && CLOSED_STATUSES.includes(status as LeadStatus)) return false;
  const date = typeof next === 'string' ? new Date(next) : next;
  return !Number.isNaN(date.getTime()) && date.getTime() < now.getTime();
}

export function normalizeLeadSort(sort?: string | null): LeadSort {
  return LEAD_SORTS.includes(sort as LeadSort) ? (sort as LeadSort) : 'newest';
}

export function quickViewFilters(view: LeadQuickView): Partial<LeadQuery> {
  switch (view) {
    case 'open':
      return { status: 'OPEN', owner: '', ownerId: '', duplicate: false };
    case 'closed':
      return { status: 'CLOSED', owner: '', ownerId: '', duplicate: false };
    case 'mine':
      return { status: '', owner: 'mine', ownerId: '', duplicate: false };
    case 'unassigned':
      return { status: '', owner: 'unassigned', ownerId: '', duplicate: false };
    case 'duplicates':
      return { status: '', owner: '', ownerId: '', duplicate: true };
    case 'all':
    default:
      return { status: '', owner: '', ownerId: '', duplicate: false };
  }
}

export function buildLeadSearchParams(f: LeadQuery): URLSearchParams {
  const sp = new URLSearchParams({
    page: String(f.page),
    pageSize: String(f.pageSize),
    sort: normalizeLeadSort(f.sort),
  });
  const keys = ['status', 'owner', 'ownerId', 'q', 'source', 'priority', 'projectId', 'from', 'to'] as const;
  for (const key of keys) {
    const value = f[key];
    if (value) sp.set(key, value);
  }
  if (f.duplicate) sp.set('duplicate', 'true');
  return sp;
}

export function whatsappHref(whatsapp?: string | null, phone?: string | null): string | null {
  const raw = whatsapp?.trim() || phone?.trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

export function leadStatusOptions(currentStatus: string | null | undefined, role?: string | null): string[] {
  return LEAD_STATUSES.filter((status) => {
    if (status === currentStatus) return false;
    if (!currentStatus) return true;
    return validateStatusChange(currentStatus, status).ok || (canReopen(role ?? '') && status === 'NEW');
  });
}
```

- [ ] **Step 6: Run the new tests and the protected status tests**

Run: `npm test -- src/tests/leadWorkspace.test.ts src/tests/leadExport.test.ts src/tests/statusMachine.test.ts src/tests/utils.test.ts`

Expected: PASS.

---

### Task 2: Fix service filters, scope-first ordering, sorting, and add export query

**Files:**
- Modify: `src/lib/services/leads.ts:1-133`
- Test: `src/tests/integration/auth-workflow.test.ts`

**Interfaces:**
- Consumes: `parseDateBound` from `@/lib/utils`.
- Produces: `LeadFilters`, `LeadListFilters extends LeadFilters`, `leadOrderBy(sort?: string): SQL[]`, `listLeads(actor, filters)`, `exportLeads(actor, filters: LeadFilters): Promise<LeadWithExtras[]>`.

- [ ] **Step 1: Add DB-gated integration coverage**

In `src/tests/integration/auth-workflow.test.ts`, after the existing test `Lead list scoping: Team Member A sees only own leads`, add:

```ts
  it('Lead list scoping: owner=unassigned cannot escape Team Member scope', async () => {
    const tmA = tm(TM_A_ID);
    const leads = await listLeads(tmA, { page: 1, pageSize: 50, ownerFilter: 'unassigned' });
    expect(leads.items.every((l) => l.ownerId === TM_A_ID)).toBe(true);
  });

  it('Lead list: Admin can filter by a specific ownerId', async () => {
    const a = adminActor(ADMIN_ID);
    const leads = await listLeads(a, { page: 1, pageSize: 50, ownerId: TM_A_ID });
    expect(leads.items.length).toBeGreaterThan(0);
    expect(leads.items.every((l) => l.ownerId === TM_A_ID)).toBe(true);
  });
```

- [ ] **Step 2: Run the integration tests**

Run: `npm test -- src/tests/integration/auth-workflow.test.ts`

Expected: the new `owner=unassigned` test fails when a test database is configured because the scoped branch currently adds `isNull(leads.ownerId)`. Without a test database, the DB block is skipped; continue.

- [ ] **Step 3: Replace the imports and filter/list section in `src/lib/services/leads.ts`**

Replace these imports at the top:

```ts
import { and, asc, desc, eq, gte, lte, or, ilike, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
```

Keep the existing `type Actor` and `ApiError` imports. Add `parseDateBound` to the existing `@/lib/utils` import:

```ts
import { normalizePhone, normalizeEmail, parseDateBound } from '../utils';
```

Replace `export interface LeadListFilters` through the end of `listLeads` with:

```ts
export interface LeadFilters {
  status?: string;
  source?: string;
  priority?: string;
  projectId?: string;
  ownerFilter?: 'mine' | 'unassigned' | 'all';
  ownerId?: string;
  duplicate?: boolean;
  sort?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface LeadListFilters extends LeadFilters {
  page: number;
  pageSize: number;
}

export interface LeadWithExtras extends Lead {
  ownerName: string | null;
  projectName: string | null;
  nextFollowupAt: Date | null;
  activities?: unknown[];
  statusHistory?: unknown[];
  followupsList?: unknown[];
  /** Customer record generated from this lead, when one exists. */
  customer?: { id: string; customerNo: string; name: string } | null;
}

const LEAD_SELECT = {
  id: true, leadNo: true, name: true, phone: true, whatsapp: true, email: true,
  source: true, campaign: true, adName: true, projectId: true, budget: true,
  preferredLocation: true, propertyType: true, requirement: true, ownerId: true,
  priority: true, status: true, tags: true, isDuplicate: true, duplicateOfId: true,
  notes: true, sourceRef: true, metadata: true, createdById: true, firstSeenAt: true,
  createdAt: true, updatedAt: true, assignedAt: true,
} as const;

const OPEN_STATUS_SET = ['NEW','CONTACT_PENDING','CONTACTED','QUALIFIED','FOLLOW_UP','MEETING','SITE_VISIT_1','SITE_VISIT_2','SITE_VISIT_3','NEGOTIATION','BOOKING','DOCUMENT_COLLECTION'];
const CLOSED_STATUS_SET = ['DEAL_COMPLETED','NOT_INTERESTED','CALL_BACK_LATER','WRONG_NUMBER','DUPLICATE','LOST','CANCELLED'];

export function leadOrderBy(sort?: string): SQL[] {
  switch (sort) {
    case 'oldest':
      return [asc(leads.createdAt)];
    case 'name':
      return [asc(leads.name)];
    case 'updated':
      return [desc(leads.updatedAt)];
    default:
      return [desc(leads.createdAt)];
  }
}

async function leadFilterWhere(actor: Actor, filters: LeadFilters): Promise<SQL | undefined> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: SQL[] = [];

  if (ownerIds) {
    conds.push(inArray(leads.ownerId, ownerIds));
  } else if (filters.ownerId) {
    conds.push(eq(leads.ownerId, filters.ownerId));
  } else if (filters.ownerFilter === 'mine') {
    conds.push(eq(leads.ownerId, actor.user.id));
  } else if (filters.ownerFilter === 'unassigned') {
    conds.push(isNull(leads.ownerId));
  }

  if (filters.status) {
    if (filters.status === 'OPEN') conds.push(inArray(leads.status, OPEN_STATUS_SET));
    else if (filters.status === 'CLOSED') conds.push(inArray(leads.status, CLOSED_STATUS_SET));
    else conds.push(eq(leads.status, filters.status));
  }
  if (filters.source) conds.push(eq(leads.source, filters.source));
  if (filters.priority) conds.push(eq(leads.priority, filters.priority));
  if (filters.projectId) conds.push(eq(leads.projectId, filters.projectId));
  if (filters.duplicate) conds.push(eq(leads.isDuplicate, true));

  const from = parseDateBound(filters.from, false);
  const to = parseDateBound(filters.to, true);
  if (from) conds.push(gte(leads.createdAt, from));
  if (to) conds.push(lte(leads.createdAt, to));

  if (filters.search) {
    const q = `%${filters.search}%`;
    conds.push(
      or(ilike(leads.name, q), ilike(leads.phone, q), ilike(leads.email, q), ilike(leads.leadNo, q), ilike(leads.preferredLocation, q))!,
    );
  }

  return conds.length ? and(...conds) : undefined;
}

export async function listLeads(actor: Actor, filters: LeadListFilters): Promise<{ items: LeadWithExtras[]; total: number }> {
  const where = await leadFilterWhere(actor, filters);

  const rows = await db.query.leads.findMany({
    where,
    with: { owner: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
    orderBy: leadOrderBy(filters.sort),
    limit: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  });

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where ?? sql`true`);

  const items: LeadWithExtras[] = rows.map((r) => ({
    ...(r as unknown as Lead),
    ownerName: r.owner?.name ?? null,
    projectName: r.project?.name ?? null,
    nextFollowupAt: null,
  }));

  await attachNextFollowups(items);
  return { items, total: count };
}

async function attachNextFollowups(items: LeadWithExtras[]): Promise<void> {
  if (!items.length) return;
  const fups = await db
    .select({ leadId: followups.leadId, scheduledAt: followups.scheduledAt })
    .from(followups)
    .where(and(inArray(followups.leadId, items.map((i) => i.id)), eq(followups.status, 'PENDING'), gte(followups.scheduledAt, new Date(0))))
    .orderBy(asc(followups.scheduledAt));
  const firstByLead = new Map<string, Date>();
  for (const f of fups) {
    if (!firstByLead.has(f.leadId!)) firstByLead.set(f.leadId!, f.scheduledAt);
  }
  for (const item of items) item.nextFollowupAt = firstByLead.get(item.id) ?? null;
}

export async function exportLeads(actor: Actor, filters: LeadFilters): Promise<LeadWithExtras[]> {
  const where = await leadFilterWhere(actor, filters);
  const rows = await db.query.leads.findMany({
    where,
    with: { owner: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
    orderBy: leadOrderBy(filters.sort),
  });
  const items: LeadWithExtras[] = rows.map((r) => ({
    ...(r as unknown as Lead),
    ownerName: r.owner?.name ?? null,
    projectName: r.project?.name ?? null,
    nextFollowupAt: null,
  }));
  await attachNextFollowups(items);
  return items;
}
```

- [ ] **Step 4: Run the service-adjacent tests**

Run: `npm test -- src/tests/integration/auth-workflow.test.ts src/tests/leadOperations.test.ts src/tests/leadIdempotency.test.ts src/tests/newLeadForm.test.ts`

Expected: PASS, or DB-gated tests skipped when no test database is configured.

---

### Task 3: Add safe assignable users, list query pass-through, and status permission

**Files:**
- Modify: `src/lib/services/users.ts`
- Create: `src/app/api/users/assignable/route.ts`
- Modify: `src/app/api/leads/route.ts`
- Modify: `src/app/api/leads/[id]/status/route.ts`

**Interfaces:**
- Consumes: `LeadFilters` from Task 2.
- Produces: `listAssignableUsersForPicker(actor: CurrentUser): Promise<Array<{ id: string; name: string; role: Role }>>`.
- Produces: `GET /api/users/assignable` returning `{ items: Array<{ id, name, role }> }`.
- Produces: `GET /api/leads` accepting `ownerId`, `duplicate`, `sort`.

- [ ] **Step 1: Add the service helper**

In `src/lib/services/users.ts`, change the drizzle import to include `and`:

```ts
import { and, asc, eq, inArray } from 'drizzle-orm';
```

Add after `listAssignableUsers`:

```ts
export type AssignableUserOption = { id: string; name: string; role: Role };

export async function listAssignableUsersForPicker(actor: CurrentUser): Promise<AssignableUserOption[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(
      actor.role === 'TEAM_LEADER'
        ? and(eq(users.id, actor.id), eq(users.isActive, true))
        : eq(users.isActive, true),
    )
    .orderBy(asc(users.name));
  return rows.map((row) => ({ id: row.id, name: row.name, role: row.role as Role }));
}
```

- [ ] **Step 2: Create `src/app/api/users/assignable/route.ts`**

```ts
import { withApi } from '@/lib/handlers';
import { requirePermission } from '@/lib/api';
import { listAssignableUsersForPicker } from '@/lib/services/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor) => {
  requirePermission(actor.user, 'users.view');
  const items = await listAssignableUsersForPicker(actor.user);
  return { items };
});
```

- [ ] **Step 3: Pass new filters through `src/app/api/leads/route.ts`**

Replace the `listLeads` call with:

```ts
  const result = await listLeads(actor, {
    status: sp.get('status') ?? undefined,
    source: sp.get('source') ?? undefined,
    priority: sp.get('priority') ?? undefined,
    projectId: sp.get('projectId') ?? undefined,
    ownerFilter: (sp.get('owner') as 'mine' | 'unassigned' | 'all' | null) ?? undefined,
    ownerId: sp.get('ownerId') ?? undefined,
    duplicate: sp.get('duplicate') === 'true' ? true : undefined,
    sort: sp.get('sort') ?? undefined,
    search: sp.get('q') ?? undefined,
    from: sp.get('from') ?? undefined,
    to: sp.get('to') ?? undefined,
    page,
    pageSize,
  });
```

- [ ] **Step 4: Require `leads.update` on the status route**

In `src/app/api/leads/[id]/status/route.ts`, add the permission import and check:

```ts
import { readJson, requirePermission } from '@/lib/api';
```

```ts
export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'leads.update');
  const body = await readJson(req);
  const lead = await changeStatus(actor, await param(ctx, 'id'), body);
  return { lead, ok: true };
});
```

- [ ] **Step 5: Run the protected tests**

Run: `npm test -- src/tests/statusMachine.test.ts src/tests/team-leader-permissions.test.ts src/tests/apiScope.test.ts src/tests/leadOperations.test.ts`

Expected: PASS.

---

### Task 4: Rewrite the export route with permission, filter parity, and safe CSV

**Files:**
- Modify: `src/app/api/export/leads/route.ts`

**Interfaces:**
- Consumes: `LeadFilters`, `exportLeads` from Task 2; `toCsv` from Task 1.
- Produces: `GET /api/export/leads` CSV with the same filters and sort as the list.

- [ ] **Step 1: Replace `src/app/api/export/leads/route.ts` with**

```ts
import { NextResponse } from 'next/server';
import { withApi } from '@/lib/handlers';
import { requirePermission } from '@/lib/api';
import { exportLeads, type LeadFilters } from '@/lib/services/leads';
import { toCsv } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADER = [
  'leadNo', 'name', 'phone', 'whatsapp', 'email', 'source', 'status', 'priority',
  'budget', 'requirement', 'ownerName', 'projectName', 'nextFollowupAt', 'createdAt', 'tags',
];

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'leads.export');
  const sp = req.nextUrl.searchParams;
  const filters: LeadFilters = {
    status: sp.get('status') ?? undefined,
    source: sp.get('source') ?? undefined,
    priority: sp.get('priority') ?? undefined,
    projectId: sp.get('projectId') ?? undefined,
    ownerFilter: (sp.get('owner') as LeadFilters['ownerFilter']) ?? undefined,
    ownerId: sp.get('ownerId') ?? undefined,
    duplicate: sp.get('duplicate') === 'true' ? true : undefined,
    sort: sp.get('sort') ?? undefined,
    search: sp.get('q') ?? undefined,
    from: sp.get('from') ?? undefined,
    to: sp.get('to') ?? undefined,
  };

  const rows = await exportLeads(actor, filters);
  const csv = toCsv(HEADER, rows.map((lead) => [
    lead.leadNo,
    lead.name,
    lead.phone,
    lead.whatsapp,
    lead.email,
    lead.source,
    lead.status,
    lead.priority,
    lead.budget,
    lead.requirement,
    lead.ownerName,
    lead.projectName,
    lead.nextFollowupAt?.toISOString() ?? '',
    lead.createdAt.toISOString(),
    (lead.tags ?? []).join('|'),
  ]));

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="leads.csv"',
    },
  });
});
```

- [ ] **Step 2: Run the export helper tests**

Run: `npm test -- src/tests/leadExport.test.ts`

Expected: PASS.

---

### Task 5: Create the row/bulk action dialog

**Files:**
- Create: `src/components/LeadActionsDialog.tsx`

**Interfaces:**
- Consumes: `fetcher`, `Dialog`, `Field`, `Select`, `Button`, `leadStatusOptions`, `Me`.
- Produces: `LeadActionMode = 'status' | 'assign' | 'delete'`.
- Produces: default `LeadActionsDialog` component with props `{ open, mode, leadIds, leadLabel?, currentStatus?, me, users, onClose, onDone }`.

- [ ] **Step 1: Create `src/components/LeadActionsDialog.tsx`**

```tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Field, Select } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import { leadStatusOptions, type Me } from '@/lib/leadUi';

export type LeadActionMode = 'status' | 'assign' | 'delete';

type UserOption = { id: string; name: string; role: string };

type Props = {
  open: boolean;
  mode: LeadActionMode | null;
  leadIds: string[];
  leadLabel?: string;
  currentStatus?: string;
  me: Me;
  users: UserOption[];
  onClose: () => void;
  onDone: () => void;
};

export default function LeadActionsDialog({
  open,
  mode,
  leadIds,
  leadLabel,
  currentStatus,
  me,
  users,
  onClose,
  onDone,
}: Props) {
  const [status, setStatus] = useState('');
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ updated: number; skipped: string[] } | null>(null);

  useEffect(() => {
    if (open) {
      setStatus('');
      setUserId('');
      setError(null);
      setResult(null);
    }
  }, [open, mode, currentStatus]);

  const options = useMemo(
    () => leadStatusOptions(currentStatus, me?.user?.role),
    [currentStatus, me?.user?.role],
  );
  const title = mode === 'delete' ? 'Delete lead' : mode === 'assign' ? 'Assign leads' : 'Change status';
  const canSubmit = mode === 'delete' ? true : mode === 'assign' ? Boolean(userId) : Boolean(status);

  const run = async () => {
    if (!mode || !canSubmit) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (mode === 'delete') {
        await fetcher(`/api/leads/${leadIds[0]}`, { method: 'DELETE' });
        onDone();
        onClose();
        return;
      }

      let updated = 0;
      const skipped: string[] = [];
      for (const id of leadIds) {
        try {
          if (mode === 'assign') {
            await fetcher(`/api/leads/${id}/assign`, {
              method: 'POST',
              body: JSON.stringify({ userId }),
            });
          } else {
            await fetcher(`/api/leads/${id}/status`, {
              method: 'POST',
              body: JSON.stringify({ status }),
            });
          }
          updated += 1;
        } catch (err) {
          skipped.push((err as Error).message);
        }
      }

      setResult({ updated, skipped });
      onDone();
      if (skipped.length === 0) onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            variant={mode === 'delete' ? 'danger' : 'primary'}
            loading={busy}
            disabled={!canSubmit}
            onClick={run}
          >
            {mode === 'delete' ? 'Delete' : mode === 'assign' ? 'Assign' : 'Apply status'}
          </Button>
        </>
      }
    >
      {mode === 'delete' ? (
        <p className="text-body-md text-ink-muted">
          Permanently delete {leadLabel ? `the lead “${leadLabel}”` : 'this lead'}? This cannot be undone.
        </p>
      ) : mode === 'assign' ? (
        <Field label="Assign to">
          <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Select user…</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} ({user.role.replace(/_/g, ' ')})
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label={`Status for ${leadIds.length} lead${leadIds.length === 1 ? '' : 's'}`}>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Select status…</option>
            {options.map((option) => (
              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
            ))}
          </Select>
        </Field>
      )}

      {error && <p role="alert" className="mt-4 rounded-md bg-error-container px-3 py-2 text-sm text-error">{error}</p>}
      {result && (
        <div className="mt-4 rounded-md border border-outline-variant bg-surface-container px-3 py-2 text-sm text-ink-muted">
          <p>{result.updated} updated{result.skipped.length ? `, ${result.skipped.length} skipped` : ''}.</p>
          {result.skipped.length > 0 && (
            <ul className="mt-2 list-disc pl-4">
              {result.skipped.map((message, index) => <li key={index}>{message}</li>)}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}
```

- [ ] **Step 2: Typecheck the component in context**

Run: `npm run typecheck`

Expected: PASS. If it fails only because the page does not import the component yet, continue to Task 6 and rerun.

---

### Task 6: Replace the leads list page with the workspace

**Files:**
- Modify: `src/app/(app)/leads/page.tsx`

**Interfaces:**
- Consumes: all helpers from Task 1, `LeadActionsDialog` from Task 5.
- Produces: the `/leads` list workspace.

- [ ] **Step 1: Replace `src/app/(app)/leads/page.tsx` with**

```tsx
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView } from '@/lib/fetcher';
import {
  Badge, Button, EmptyState, Input, Menu, PageHeader, Pagination, Select, Spinner, StatusBadge, Table,
} from '@/components/ui';
import { LEAD_SOURCES, LEAD_STATUSES, PRIORITIES } from '@/lib/constants';
import {
  LEAD_SORT_OPTIONS,
  buildLeadSearchParams,
  canLeadAction,
  isOverdueFollowup,
  quickViewFilters,
  whatsappHref,
  type LeadQuery,
  type LeadQuickView,
  type Me,
} from '@/lib/leadUi';
import LeadActionsDialog, { type LeadActionMode } from '@/components/LeadActionsDialog';

type LeadRow = {
  id: string;
  leadNo: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  source: string;
  status: string;
  priority: string;
  ownerName: string | null;
  projectName: string | null;
  nextFollowupAt: string | null;
  createdAt: string;
  isDuplicate: boolean;
};

type ProjectOption = { id: string; name: string; location?: string | null };
type UserOption = { id: string; name: string; role: string };
type DialogState = { mode: LeadActionMode; ids: string[]; currentStatus?: string; leadLabel?: string };
type RowMenuItem = { key: string; label: string; danger?: boolean; onClick: () => void };

const DEFAULT_PARAMS: LeadQuery = {
  page: 1,
  pageSize: 25,
  status: '',
  owner: '',
  ownerId: '',
  duplicate: false,
  q: '',
  source: '',
  priority: '',
  projectId: '',
  from: '',
  to: '',
  sort: 'newest',
};

const QUICK_VIEWS: Array<{ key: LeadQuickView; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'mine', label: 'Mine' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'duplicates', label: 'Duplicates' },
];

function followupLabel(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function LeadsPage() {
  const router = useRouter();
  const [params, setParams] = useState<LeadQuery>({ ...DEFAULT_PARAMS });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const me = useApi<Me>('/api/auth/me', { deps: [] });
  const isAdmin = me.data?.user?.role === 'ADMIN';
  const canCreate = canLeadAction(me.data, 'leads.create');
  const canUpdate = canLeadAction(me.data, 'leads.update');
  const canDelete = canLeadAction(me.data, 'leads.delete');
  const canAssign = canLeadAction(me.data, 'leads.assign');
  const canExport = canLeadAction(me.data, 'leads.export');

  const projects = useApi<{ items: ProjectOption[] }>('/api/projects?pageSize=100', { deps: [] });
  const users = useApi<{ items: UserOption[] }>(
    isAdmin && canAssign ? '/api/users/assignable' : null,
    { deps: [isAdmin, canAssign] },
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setParams((prev) => (prev.q === search ? prev : { ...prev, q: search, page: 1 }));
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  const sp = useMemo(() => buildLeadSearchParams(params), [params]);
  const url = `/api/leads?${sp.toString()}`;
  const { data, error, loading, reload } = useApi<{ items: LeadRow[]; total: number }>(url, { deps: [params] });

  useEffect(() => {
    setSelected([]);
  }, [url]);

  const rows = data?.items ?? [];
  const allSelected = rows.length > 0 && rows.every((lead) => selected.includes(lead.id));

  const patch = (next: Partial<LeadQuery>) => setParams((prev) => ({ ...prev, ...next, page: 1 }));
  const applyView = (view: LeadQuickView) => patch(quickViewFilters(view));
  const reset = () => {
    setSearch('');
    setParams({ ...DEFAULT_PARAMS });
  };

  const activeView: LeadQuickView | null =
    params.duplicate ? 'duplicates'
      : params.status === 'OPEN' && !params.owner && !params.ownerId ? 'open'
        : params.status === 'CLOSED' && !params.owner && !params.ownerId ? 'closed'
          : params.owner === 'mine' ? 'mine'
            : params.owner === 'unassigned' ? 'unassigned'
              : !params.status && !params.owner && !params.ownerId && !params.duplicate ? 'all'
                : null;

  const toggleAll = () => setSelected(allSelected ? [] : rows.map((lead) => lead.id));
  const toggleOne = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const response = await fetch(`/api/export/leads?${sp.toString()}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'leads.csv';
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const rowActions = (lead: LeadRow): RowMenuItem[] => {
    const wa = whatsappHref(lead.whatsapp, lead.phone);
    const actions: RowMenuItem[] = [
      { key: 'open', label: 'Open', onClick: () => router.push(`/leads/${lead.id}`) },
    ];
    if (lead.phone) {
      actions.push({ key: 'call', label: 'Call', onClick: () => { window.location.href = `tel:${lead.phone}`; } });
    }
    if (wa) {
      actions.push({ key: 'whatsapp', label: 'WhatsApp', onClick: () => window.open(wa, '_blank', 'noopener,noreferrer') });
    }
    if (canUpdate) {
      actions.push({
        key: 'status',
        label: 'Change status',
        onClick: () => setDialog({ mode: 'status', ids: [lead.id], currentStatus: lead.status }),
      });
    }
    if (isAdmin && canAssign) {
      actions.push({ key: 'assign', label: 'Assign', onClick: () => setDialog({ mode: 'assign', ids: [lead.id] }) });
    }
    if (canDelete) {
      actions.push({
        key: 'delete',
        label: 'Delete',
        danger: true,
        onClick: () => setDialog({ mode: 'delete', ids: [lead.id], leadLabel: lead.name }),
      });
    }
    return actions;
  };

  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle={`${data?.total?.toLocaleString('en-IN') ?? '…'} total`}
        action={
          <>
            {canExport && <Button variant="secondary" loading={exporting} onClick={exportCsv}>Export</Button>}
            {canCreate && <Link href="/leads/new" className="btn-primary">New lead</Link>}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-2">
        {QUICK_VIEWS.filter((view) => view.key !== 'unassigned' || isAdmin).map((view) => (
          <button
            key={view.key}
            type="button"
            onClick={() => applyView(view.key)}
            className={activeView === view.key ? 'btn-primary !py-1.5' : 'btn-secondary !py-1.5'}
          >
            {view.label}
          </button>
        ))}
      </div>

      <div className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-3 xl:grid-cols-4">
        <Input
          aria-label="Search leads"
          placeholder="Search name, phone, email, lead no…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select aria-label="Filter by status" value={params.status} onChange={(event) => patch({ status: event.target.value })}>
          <option value="">All statuses</option>
          <option value="OPEN">Open</option>
          <option value="CLOSED">Closed</option>
          {LEAD_STATUSES.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
        </Select>
        {isAdmin && (
          <Select
            aria-label="Filter by owner"
            value={params.ownerId || params.owner}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'mine' || value === 'unassigned' || value === '') {
                patch({ owner: value, ownerId: '' });
              } else {
                patch({ owner: '', ownerId: value });
              }
            }}
          >
            <option value="">All owners</option>
            <option value="mine">Mine</option>
            <option value="unassigned">Unassigned</option>
            {users.data?.items?.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
          </Select>
        )}
        <Select aria-label="Filter by project" value={params.projectId} onChange={(event) => patch({ projectId: event.target.value })}>
          <option value="">All projects</option>
          {projects.data?.items?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </Select>
        <Select aria-label="Filter by source" value={params.source} onChange={(event) => patch({ source: event.target.value })}>
          <option value="">All sources</option>
          {LEAD_SOURCES.map((source) => <option key={source} value={source}>{source}</option>)}
        </Select>
        <Select aria-label="Filter by priority" value={params.priority} onChange={(event) => patch({ priority: event.target.value })}>
          <option value="">All priorities</option>
          {PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
        </Select>
        <Input aria-label="Created from" type="date" value={params.from} onChange={(event) => patch({ from: event.target.value })} />
        <Input aria-label="Created to" type="date" value={params.to} onChange={(event) => patch({ to: event.target.value })} />
        <Select aria-label="Sort leads" value={params.sort} onChange={(event) => patch({ sort: event.target.value })}>
          {LEAD_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
        <Select
          aria-label="Rows per page"
          value={String(params.pageSize)}
          onChange={(event) => patch({ pageSize: Number(event.target.value) })}
        >
          <option value="25">25 per page</option>
          <option value="50">50 per page</option>
          <option value="100">100 per page</option>
        </Select>
        <Button variant="secondary" onClick={reset}>Reset</Button>
      </div>

      {exportError && <p role="alert" className="mb-3 rounded border border-error/40 bg-error-container px-3 py-2 text-sm text-error">{exportError}</p>}

      {selected.length > 0 && (
        <div className="card mb-3 flex flex-wrap items-center gap-2 p-3 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          {canUpdate && (
            <Button variant="secondary" className="!py-1.5" onClick={() => setDialog({ mode: 'status', ids: selected })}>
              Change status
            </Button>
          )}
          {isAdmin && canAssign && (
            <Button variant="secondary" className="!py-1.5" onClick={() => setDialog({ mode: 'assign', ids: selected })}>
              Assign
            </Button>
          )}
          <Button variant="ghost" className="!py-1.5" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}

      {loading && !data && <div className="flex justify-center p-10"><Spinner /></div>}
      <ApiErrorView error={error} onRetry={reload} />
      {isAdmin && users.error && <ApiErrorView error={users.error} onRetry={users.reload} />}

      <div className="card">
        <div className="hidden md:block">
          <Table
            head={[
              <input
                key="select-all"
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                aria-label="Select all leads on this page"
              />,
              'Lead', 'Contact', 'Project', 'Source', 'Status', 'Priority', 'Owner', 'Next follow-up', 'Created', 'Actions',
            ]}
          >
            {rows.map((lead) => {
              const overdue = isOverdueFollowup(lead.nextFollowupAt, lead.status);
              return (
                <tr key={lead.id}>
                  <td className="td">
                    <input
                      type="checkbox"
                      checked={selected.includes(lead.id)}
                      onChange={() => toggleOne(lead.id)}
                      aria-label={`Select ${lead.name}`}
                    />
                  </td>
                  <td className="td">
                    <Link href={`/leads/${lead.id}`} className="block">
                      <span className="font-medium text-ink hover:text-primary-700">{lead.name}</span>
                      <span className="block text-xs text-ink-faint">{lead.leadNo}</span>
                    </Link>
                    {lead.isDuplicate && <Badge tone="red" className="mt-1">Duplicate</Badge>}
                  </td>
                  <td className="td">
                    <p className="text-ink-muted">{lead.phone || '—'}</p>
                    <p className="text-xs text-ink-faint">{lead.email || ''}</p>
                  </td>
                  <td className="td text-ink-muted">{lead.projectName ?? '—'}</td>
                  <td className="td"><Badge tone="purple">{lead.source}</Badge></td>
                  <td className="td"><StatusBadge status={lead.status} /></td>
                  <td className="td">{lead.priority || '—'}</td>
                  <td className="td text-ink-muted">{lead.ownerName ?? '—'}</td>
                  <td className={overdue ? 'td text-error' : 'td text-ink-muted'}>
                    {lead.nextFollowupAt ? followupLabel(lead.nextFollowupAt) : '—'}
                    {overdue && <Badge tone="red" className="ml-2">Overdue</Badge>}
                  </td>
                  <td className="td text-ink-faint">{new Date(lead.createdAt).toLocaleDateString('en-IN')}</td>
                  <td className="td"><Menu items={rowActions(lead)} /></td>
                </tr>
              );
            })}
          </Table>
        </div>

        <div className="divide-y divide-line md:hidden">
          {rows.map((lead) => {
            const overdue = isOverdueFollowup(lead.nextFollowupAt, lead.status);
            return (
              <div key={lead.id} className="p-4">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.includes(lead.id)}
                    onChange={() => toggleOne(lead.id)}
                    aria-label={`Select ${lead.name}`}
                    className="mt-1"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/leads/${lead.id}`} className="font-medium text-ink hover:text-primary-700">{lead.name}</Link>
                        <p className="text-xs text-ink-faint">{lead.leadNo}{lead.isDuplicate ? ' · duplicate' : ''}</p>
                      </div>
                      <Menu items={rowActions(lead)} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusBadge status={lead.status} />
                      <Badge tone="purple">{lead.source}</Badge>
                      <span className="text-xs text-ink-muted">{lead.priority}</span>
                    </div>
                    <p className="mt-2 truncate text-sm text-ink-muted">{lead.phone ?? '—'}{lead.email ? ` · ${lead.email}` : ''}</p>
                    <p className="truncate text-xs text-ink-faint">{lead.projectName ?? 'No project'} · {lead.ownerName ?? 'Unassigned'}</p>
                    <p className={overdue ? 'mt-1 text-xs text-error' : 'mt-1 text-xs text-ink-faint'}>
                      {lead.nextFollowupAt ? `Next: ${followupLabel(lead.nextFollowupAt)}` : 'No follow-up'}
                      {overdue ? ' · Overdue' : ''}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {data && rows.length === 0 && <EmptyState title="No leads match" subtitle="Try adjusting the filters or create a new lead." />}
        {data && <Pagination page={params.page} total={data.total} pageSize={params.pageSize} onChange={(page) => setParams((prev) => ({ ...prev, page }))} />}
      </div>

      <LeadActionsDialog
        open={Boolean(dialog)}
        mode={dialog?.mode ?? null}
        leadIds={dialog?.ids ?? []}
        leadLabel={dialog?.leadLabel}
        currentStatus={dialog?.currentStatus}
        me={me.data}
        users={users.data?.items ?? []}
        onClose={() => setDialog(null)}
        onDone={() => {
          setSelected([]);
          reload();
        }}
      />
    </div>
  );
}
```

- [ ] **Step 2: Run typecheck and lint**

Run: `npm run typecheck`

Expected: PASS.

Run: `npm run lint`

Expected: PASS.

---

### Task 7: Gate detail actions and replace the raw assignee input

**Files:**
- Modify: `src/app/(app)/leads/[id]/page.tsx`

**Interfaces:**
- Consumes: `canLeadAction`, `leadStatusOptions`, `Me` from Task 1; `/api/users/assignable` from Task 3.

- [ ] **Step 1: Update imports**

Replace:

```ts
import { LEAD_STATUSES } from '@/lib/constants';
```

with:

```ts
import { canLeadAction, leadStatusOptions, type Me } from '@/lib/leadUi';
```

Add a local type below `LeadDetail`:

```ts
type UserOption = { id: string; name: string; role: string };
```

- [ ] **Step 2: Add auth and picker hooks**

After the existing `const [editing, setEditing] = useState(false);`, add:

```ts
  const me = useApi<Me>('/api/auth/me', { deps: [] });
  const canUpdate = canLeadAction(me.data, 'leads.update');
  const canDelete = canLeadAction(me.data, 'leads.delete');
  const canAssign = canLeadAction(me.data, 'leads.assign');
  const canMerge = canLeadAction(me.data, 'leads.merge');
  const isAdmin = me.data?.user?.role === 'ADMIN';
  const users = useApi<{ items: UserOption[] }>(
    isAdmin && canAssign ? '/api/users/assignable' : null,
    { deps: [isAdmin, canAssign] },
  );
```

- [ ] **Step 3: Gate the duplicate banner**

Replace the existing `isDuplicateBanner` block with:

```tsx
  const isDuplicateBanner = lead?.isDuplicate ? (
    <div className="card mb-4 flex items-center justify-between border-amber-200 bg-amber-50 p-4">
      <p className="text-sm text-amber-800">This lead is marked as a duplicate.</p>
      {canMerge && (
        <Button variant="secondary" onClick={async () => { await fetcher('/api/leads/duplicates', { method: 'POST', body: JSON.stringify({ leadId: id, duplicateOfId: lead.duplicateOfId, resolution: 'NOT_DUPLICATE' }) }); reload(); }}>
          Mark as not duplicate
        </Button>
      )}
    </div>
  ) : null;
```

- [ ] **Step 4: Replace the header menu**

Replace the existing `<Menu ... />` with:

```tsx
          {(canUpdate || canDelete) && (
            <Menu
              items={[
                ...(canUpdate ? [
                  { key: 'complete', label: 'Mark deal completed', onClick: () => act(() => changeStatus('DEAL_COMPLETED')) },
                  { key: 'not_interested', label: 'Mark not interested', onClick: () => act(() => changeStatus('NOT_INTERESTED')) },
                ] : []),
                ...(canDelete ? [
                  { key: 'delete', label: 'Delete lead', danger: true, onClick: () => act(() => del()) },
                ] : []),
              ]}
            />
          )}
```

- [ ] **Step 5: Gate the Edit action**

Replace the Details `CardHeader` line with:

```tsx
            <CardHeader title="Details" action={canUpdate ? <button type="button" onClick={() => setEditing(true)} className="text-sm text-primary-700">Edit</button> : undefined} />
```

- [ ] **Step 6: Gate the status card and filter options**

Replace the existing status `<Card>` block with:

```tsx
          {canUpdate && (
            <Card>
              <CardHeader title="Change status" />
              <div className="space-y-3">
                <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                  <option value="">Select status…</option>
                  {leadStatusOptions(lead.status, me.data?.user?.role).map((status) => (
                    <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                  ))}
                </Select>
                <Button className="w-full" disabled={!newStatus || busy} onClick={() => act(() => changeStatus(newStatus))}>
                  Apply status
                </Button>
              </div>
            </Card>
          )}
```

- [ ] **Step 7: Replace the raw assignee input with a safe picker**

Replace the existing Assignee `<Card>` block with:

```tsx
          <Card>
            <CardHeader title="Assignee" subtitle={`Currently: ${lead.ownerName ?? 'unassigned'}`} />
            {isAdmin && canAssign && users.error && <ApiErrorView error={users.error} onRetry={users.reload} />}
            {isAdmin && canAssign ? (
              <div className="space-y-3">
                <Select value={assignUser} onChange={(e) => setAssignUser(e.target.value)}>
                  <option value="">Select user…</option>
                  {users.data?.items?.map((user) => (
                    <option key={user.id} value={user.id}>{user.name} ({user.role.replace(/_/g, ' ')})</option>
                  ))}
                </Select>
                <Button
                  className="w-full"
                  disabled={!assignUser || busy}
                  onClick={() => act(async () => {
                    await fetcher(`/api/leads/${id}/assign`, { method: 'POST', body: JSON.stringify({ userId: assignUser }) });
                    setAssignUser('');
                  })}
                >
                  Assign
                </Button>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">Only an admin can reassign this lead.</p>
            )}
          </Card>
```

- [ ] **Step 8: Run typecheck**

Run: `npm run typecheck`

Expected: PASS.

---

### Task 8: Final verification

**Files:**
- Verify only; no new files.

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: PASS, with DB-gated integration tests skipped when no test database is configured.

- [ ] **Step 2: Run typecheck**

Run: `npm run typecheck`

Expected: PASS.

- [ ] **Step 3: Run lint**

Run: `npm run lint`

Expected: PASS.

- [ ] **Step 4: Run the build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 5: Manual Admin check**

Run: `npm run dev`, sign in as Admin, open `/leads`.

Verify:
- Quick views update the filters and reset page to 1.
- Search waits about 400 ms before refetching.
- Project, date, source, priority, owner, sort, and page-size filters work.
- Duplicate leads show a `Duplicate` badge; past follow-ups show red text and `Overdue`.
- Row menu shows Open, Call/WhatsApp when available, Change status, Assign, Delete.
- Bulk status and bulk assign show a partial-success summary when errors occur.
- Export downloads a CSV matching the current filters and sort.
- Detail page shows the assignee select, hides nothing Admin lacks, and valid status options only.

- [ ] **Step 6: Manual Team Leader check**

Sign in as Team Leader, open `/leads`.

Verify:
- No Unassigned quick view and no owner select.
- No Delete action and no assign-to-other control.
- Only own leads appear even when manually calling `/api/leads?owner=unassigned`.
- Export works and contains only own leads.
- Detail page has no raw user-ID input and no Delete or duplicate-resolution control.
```
