# Simple-First UI for All Roles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a short Roman-Hindi home the default for both roles, with role-safe menus, a working leader payment flow, and guarded financial actions.

**Architecture:** The existing `src/app/(easy)` route group becomes the default landing; the detailed UI stays reachable at `/?advanced=1`. A small pure helper module owns tile/nav visibility and friendly error copy so both shells and tests share one rule set. No schema changes.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind, Vitest, Drizzle/Neon, `sonner`.

## Global Constraints

- No git commits: the user has not asked for one and the approved spec says no commit.
- Copy rule: Roman Hindi / Hinglish with short English hints only where a technical term is unavoidable.
- Keep all server-side `requirePermission` and `requireUserInScope` checks unchanged, except adding `payments.record` to `TEAM_LEADER`.
- No schema, migration, API contract, or webhook validation changes.
- In this environment, DB-backed dev checks require `NODE_OPTIONS="--require=/tmp/opencode/pg-preload.cjs"`.
- Verification data must be deleted; the DB must end with only the three existing users.

---

### Task 1: Give TEAM_LEADER the payment permission

**Files:**
- Modify: `src/lib/constants.ts:306-317`
- Test: `src/tests/team-leader-permissions.test.ts`

**Interfaces:**
- Consumes: `ROLE_PERMISSIONS` from `src/lib/constants.ts`.
- Produces: `ROLE_PERMISSIONS.TEAM_LEADER` contains `payments.record`, which lets `/api/easy/payment` pass its permission check while `recordEasyPayment` still scopes the booking.

- [ ] **Step 1: Write the failing test**

Add this test inside the existing `describe('TEAM_LEADER permissions', ...)` block in `src/tests/team-leader-permissions.test.ts`, immediately after the `can manage bookings` test:

```ts
  it('can record payments on scoped bookings', () => {
    expect(tl).toContain('payments.record');
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/tests/team-leader-permissions.test.ts`
Expected: FAIL with `expected 'payments.record' to be contained in ...`.

- [ ] **Step 3: Write the minimal implementation**

In `src/lib/constants.ts`, inside `TEAM_LEADER: [`, replace:

```ts
    'accounts.view', 'targets.view', 'targets.manage', 'collections.view',
    'commissions.manage',
```

with:

```ts
    'accounts.view', 'targets.view', 'targets.manage', 'collections.view', 'payments.record',
    'commissions.manage',
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- src/tests/team-leader-permissions.test.ts`
Expected: PASS (exit 0).

---

### Task 2: Add shared simple-UI rules with tests

**Files:**
- Create: `src/lib/simple-ui.ts`
- Create: `src/tests/simple-ui.test.ts`

**Interfaces:**
- Consumes: `ROLE_PERMISSIONS` and `Role` from `src/lib/constants.ts`.
- Produces: `SIMPLE_NAV`, `ADMIN_SIMPLE_TILES`, `simpleTilesFor(permissions)`, `canSeeNav(role, href)`, `landingPath(advanced)`, and `friendlyError(message)`. Later tasks import these exact names.

- [ ] **Step 1: Write the failing test**

Create `src/tests/simple-ui.test.ts` with exactly:

```ts
import { describe, it, expect } from 'vitest';
import { ROLE_PERMISSIONS } from '@/lib/constants';
import { canSeeNav, friendlyError, landingPath, simpleTilesFor } from '@/lib/simple-ui';

const leader = ROLE_PERMISSIONS.TEAM_LEADER as readonly string[];
const admin = ROLE_PERMISSIONS.ADMIN as readonly string[];

describe('simpleTilesFor', () => {
  it('gives a leader only the four work tiles', () => {
    expect(simpleTilesFor(leader).map((t) => t.href)).toEqual([
      '/today',
      '/new-lead',
      '/my-leads',
      '/new-payment',
    ]);
  });

  it('adds admin tiles only for an admin', () => {
    expect(simpleTilesFor(admin).map((t) => t.href)).toEqual([
      '/today',
      '/new-lead',
      '/my-leads',
      '/new-payment',
      '/team',
      '/payouts',
      '/settings',
    ]);
  });
});

describe('canSeeNav', () => {
  it('hides payouts and settings from a leader', () => {
    expect(canSeeNav('TEAM_LEADER', '/payouts')).toBe(false);
    expect(canSeeNav('TEAM_LEADER', '/settings')).toBe(false);
  });

  it('keeps the leader work links visible', () => {
    expect(canSeeNav('TEAM_LEADER', '/leads')).toBe(true);
    expect(canSeeNav('TEAM_LEADER', '/bookings')).toBe(true);
  });

  it('shows admin links to an admin', () => {
    expect(canSeeNav('ADMIN', '/payouts')).toBe(true);
    expect(canSeeNav('ADMIN', '/settings')).toBe(true);
  });
});

describe('landingPath', () => {
  it('uses simple home by default and root for advanced', () => {
    expect(landingPath(false)).toBe('/home');
    expect(landingPath(true)).toBe('/');
  });
});

describe('friendlyError', () => {
  it('replaces raw permission text', () => {
    expect(friendlyError('Permission denied: settings.manage')).toBe(
      'Ye kaam aapko nahi mila. Admin se poochhein.',
    );
  });

  it('keeps other messages unchanged', () => {
    expect(friendlyError('Invalid phone number')).toBe('Invalid phone number');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/tests/simple-ui.test.ts`
Expected: FAIL with `Cannot find module '@/lib/simple-ui'`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/lib/simple-ui.ts` with exactly:

```ts
import { ROLE_PERMISSIONS, type Role } from '@/lib/constants';

export type SimpleTile = { href: string; label: string; hint: string };

export const SIMPLE_NAV: SimpleTile[] = [
  { href: '/today', label: 'Aaj ka kaam', hint: 'Follow-up aur dues' },
  { href: '/new-lead', label: 'Nayi lead', hint: '20 second me' },
  { href: '/my-leads', label: 'Meri leads', hint: 'Jo aapko mile' },
  { href: '/new-payment', label: 'Payment lo', hint: 'Jo paisa aaya' },
];

export const ADMIN_SIMPLE_TILES: SimpleTile[] = [
  { href: '/team', label: 'Team', hint: 'Sales team' },
  { href: '/payouts', label: 'Payout', hint: 'Commission payment' },
  { href: '/settings', label: 'Settings', hint: 'App setup' },
];

const TILE_PERMISSION: Record<string, string> = {
  '/new-payment': 'payments.record',
  '/team': 'team.manage',
  '/payouts': 'payouts.manage',
  '/settings': 'settings.manage',
};

const NAV_PERMISSION: Record<string, string> = {
  ...TILE_PERMISSION,
  '/incoming': 'receipts.issue',
  '/integrations': 'integrations.manage',
};

export function simpleTilesFor(permissions: readonly string[]): SimpleTile[] {
  return [...SIMPLE_NAV, ...ADMIN_SIMPLE_TILES].filter((tile) => {
    const required = TILE_PERMISSION[tile.href];
    return !required || permissions.includes(required);
  });
}

export function canSeeNav(role: Role, href: string): boolean {
  const required = NAV_PERMISSION[href];
  if (!required) return true;
  return (ROLE_PERMISSIONS[role] as readonly string[]).includes(required);
}

export function landingPath(advanced: boolean): '/home' | '/' {
  return advanced ? '/' : '/home';
}

export function friendlyError(message: string): string {
  if (message.startsWith('Permission denied:') || message === 'Request failed (403)') {
    return 'Ye kaam aapko nahi mila. Admin se poochhein.';
  }
  return message;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- src/tests/simple-ui.test.ts`
Expected: PASS (exit 0).

---

### Task 3: Make simple UI the default and role-safe

**Files:**
- Modify: `src/app/(app)/page.tsx`
- Modify: `src/app/(easy)/layout.tsx`
- Modify: `src/components/EasyShell.tsx`
- Modify: `src/components/AppShell.tsx`
- Modify: `src/app/login/LoginForm.tsx`

**Interfaces:**
- Consumes: `landingPath`, `simpleTilesFor`, `SIMPLE_NAV`, `canSeeNav` from Task 2.
- Produces: authenticated users land on `/home`; `/?advanced=1` shows the old dashboard; leader navigation hides admin links; login no longer asks the user to pick a role.

- [ ] **Step 1: Change the root landing**

Replace the whole contents of `src/app/(app)/page.tsx` with:

```tsx
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { landingPath } from '@/lib/simple-ui';
import DashboardClient from './dashboard-client';

export const dynamic = 'force-dynamic';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ advanced?: string }>;
}) {
  const me = await getCurrentUser();
  if (!me) redirect('/login');

  const { advanced } = await searchParams;
  if (landingPath(advanced === '1') === '/home') redirect('/home');

  return <DashboardClient />;
}
```

- [ ] **Step 2: Open the easy layout for both roles**

Replace the whole contents of `src/app/(easy)/layout.tsx` with:

```tsx
import { redirect } from 'next/navigation';
import EasyShell from '@/components/EasyShell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function EasyLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentUser();
  if (!me) redirect('/login');

  return <EasyShell>{children}</EasyShell>;
}
```

- [ ] **Step 3: Update EasyShell**

In `src/components/EasyShell.tsx`, replace the import block and `TILES` constant at the top with:

```tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck,
  IndianRupee,
  LogOut,
  Settings,
  UserPlus,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import { SIMPLE_NAV, simpleTilesFor } from '@/lib/simple-ui';

const ICONS: Record<string, LucideIcon> = {
  '/today': CalendarCheck,
  '/new-lead': UserPlus,
  '/my-leads': UsersRound,
  '/new-payment': IndianRupee,
  '/team': UsersRound,
  '/payouts': Wallet,
  '/settings': Settings,
};

type Me = {
  user: { id: string; name: string; email: string; role: string; permissions: string[] };
};
```

Replace the auth effect with:

```tsx
    fetcher<Me>('/api/auth/me')
      .then((m) => setMe(m))
      .catch(() => router.replace('/login'));
```

Add this line immediately after the `signOut` function:

```tsx
  const tiles = me ? simpleTilesFor(me.user.permissions).slice(0, 4) : SIMPLE_NAV;
```

In the header, replace the `Notifications` link with these two links:

```tsx
        <Link href="/?advanced=1" className="chip-clay !rounded-xl" aria-label="Advanced view">
          Advanced
        </Link>
        <Link href="/notifications" className="chip-clay relative !rounded-xl !p-2.5" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell size={20} />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-clay-xs">
              {unread}
            </span>
          )}
        </Link>
```

In the bottom nav, replace `{TILES.map((t) => {` with `{tiles.map((t) => {`, replace `const Icon = t.icon;` with `const Icon = ICONS[t.href] ?? CalendarCheck;`, and keep the existing `href={t.href}` and `{t.label}` rendering.

- [ ] **Step 4: Filter the full UI navigation**

In `src/components/AppShell.tsx`, add this import after `fetcher`:

```tsx
import { canSeeNav } from '@/lib/simple-ui';
```

Replace the `Me` type with:

```tsx
type Me = {
  user: { id: string; name: string; email: string; role: string; title?: string | null; permissions: string[] };
};
```

In the nav render, replace the whole `<ul className="space-y-1.5"> ... </ul>` block with:

```tsx
              <ul className="space-y-1.5">
                {group.items
                  .filter((item) => canSeeNav((me?.user?.role ?? 'TEAM_LEADER') as 'ADMIN' | 'TEAM_LEADER', item.href))
                  .map((item) => {
                    const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href + '/'));
                    const Icon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setSidebarOpen(false)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all duration-150',
                            active
                              ? 'bg-surface text-primary-700 shadow-clay-inset-sm'
                              : 'text-ink-muted hover:bg-clay-deep hover:text-ink',
                          )}
                        >
                          <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', active ? 'text-primary-600' : 'text-ink-faint')}>
                            <Icon size={18} />
                          </span>
                          <span className="truncate">{item.label}</span>
                          {item.href === '/followups' && unread > 0 && (
                            <span className="ml-auto rounded-full bg-accent-300 px-2 py-0.5 text-[11px] font-bold text-primary-900 shadow-clay-xs">
                              {unread}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
              </ul>
```

In the header, replace the `<span className="ml-auto" />` line with:

```tsx
          <Link href="/home" className="chip-clay !rounded-xl" aria-label="Simple view">
            Simple view
          </Link>
          <span className="ml-auto" />
```

- [ ] **Step 5: Remove the login role selector**

In `src/app/login/LoginForm.tsx`, delete this state line:

```tsx
  const [role, setRole] = useState<'ADMIN' | 'TEAM_LEADER'>('TEAM_LEADER');
```

Replace the login POST body line:

```tsx
        body: JSON.stringify({ email, password, role }),
```

with:

```tsx
        body: JSON.stringify({ email, password }),
```

Delete the whole `<Field label="Role"> ... </Field>` block containing the `<select name="role">`.

- [ ] **Step 6: Verify the shell changes compile**

Run: `npm run typecheck`
Expected: PASS (exit 0).

---

### Task 4: Put the simple flows into Roman Hindi

**Files:**
- Modify: `src/app/(easy)/home/page.tsx`
- Modify: `src/app/(easy)/today/page.tsx`
- Modify: `src/app/(easy)/my-leads/page.tsx`
- Modify: `src/app/(easy)/new-lead/page.tsx`
- Modify: `src/app/(easy)/new-payment/page.tsx`
- Modify: `src/app/(app)/leads/[id]/page.tsx`

**Interfaces:**
- Consumes: `SIMPLE_NAV`, `simpleTilesFor` from Task 2; existing `/api/easy/*` services unchanged.
- Produces: the five simple screens use the approved Hinglish copy while posting the same payloads as before, and the lead detail back link returns to the simple list when opened from there.

- [ ] **Step 1: Replace the home page**

Replace the whole contents of `src/app/(easy)/home/page.tsx` with:

```tsx
'use client';

import Link from 'next/link';
import { ArrowRight, CalendarCheck, IndianRupee, Settings, TrendingUp, UserPlus, UsersRound, Wallet, type LucideIcon } from 'lucide-react';
import { ApiErrorView, useApi } from '@/lib/fetcher';
import { Card, CardHeader, PageHeader, Spinner, Stat } from '@/components/ui';
import { SIMPLE_NAV, simpleTilesFor } from '@/lib/simple-ui';

type Summary = {
  name: string;
  today: { followups: number; payments: number; total: number };
  newLeads: number;
  activeLeads: number;
  money: { outstanding: number; collectedThisMonth: number };
};

type Me = { user: { permissions: string[] } };

const ICONS: Record<string, LucideIcon> = {
  '/today': CalendarCheck,
  '/new-lead': UserPlus,
  '/my-leads': UsersRound,
  '/new-payment': IndianRupee,
  '/team': UsersRound,
  '/payouts': Wallet,
  '/settings': Settings,
};

function inr(n: number): string {
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

export default function EasyHomePage() {
  const { data, error, loading, reload } = useApi<Summary>('/api/easy/summary', { refresh: 60000 });
  const me = useApi<Me>('/api/auth/me');
  const tiles = me.data ? simpleTilesFor(me.data.user.permissions) : SIMPLE_NAV;

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Aaj ka kaam" subtitle="Jo aaj karna hai, yahin hai" />

      <ApiErrorView error={error} onRetry={reload} />

      {loading && !data && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3">
            {tiles.map((t) => {
              const Icon = ICONS[t.href] ?? CalendarCheck;
              let value: number | null = null;
              if (t.href === '/today') value = data.today.total;
              if (t.href === '/my-leads') value = data.newLeads;
              if (t.href === '/new-payment') value = data.today.payments;

              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className="flex flex-col gap-2 rounded-3xl bg-surface p-4 shadow-clay-sm transition active:shadow-clay-inset-sm"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-300 text-primary-900 shadow-clay-xs">
                    <Icon size={22} />
                  </span>
                  {value !== null && value > 0 && (
                    <span className="text-2xl font-black leading-none text-primary-700">{value}</span>
                  )}
                  <span className="text-sm font-bold text-ink">{t.label}</span>
                  <span className="text-[11px] font-medium text-ink-faint">{t.hint}</span>
                </Link>
              );
            })}
          </div>

          <Card className="mb-4">
            <CardHeader title="Aaj" subtitle={`${data.today.followups} follow-up · ${data.today.payments} payment`} />
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-muted">
                {data.today.total === 0 ? 'Kuch pending nahi. Aaram karein.' : 'Aapke paas kaam hai.'}
              </p>
              <Link href="/today" className="btn-secondary !py-1.5">
                Dekho <ArrowRight size={14} />
              </Link>
            </div>
          </Card>

          <Card>
            <CardHeader title="Paisa" subtitle="Aapki collection" />
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Baaki" value={inr(data.money.outstanding)} hint="Abhi unpaid" />
              <Stat label="Mil gaya" value={inr(data.money.collectedThisMonth)} hint="Is mahine" />
            </div>
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-clay-deep px-4 py-3 shadow-clay-inset-sm">
              <span className="flex items-center gap-2 text-sm font-semibold text-ink-muted">
                <TrendingUp size={16} /> Chalu leads
              </span>
              <span className="text-lg font-black text-ink">{data.activeLeads}</span>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Translate the Today page**

In `src/app/(easy)/today/page.tsx`, apply these exact replacements:

`<PageHeader title="Today" subtitle={data ? \`\${data.total} item\${data.total === 1 ? '' : 's'} waiting\` : 'Your list'} />`
→
`<PageHeader title="Aaj ka kaam" subtitle={data ? \`\${data.total} kaam baaki\` : 'Aapki list'} />`

`<EmptyState title="All clear" subtitle="No follow-ups or payments due. Nothing to do right now." />`
→
`<EmptyState title="Sab clear" subtitle="Koi follow-up ya payment due nahi." />`

`<CardHeader title="Follow-ups" subtitle={\`\${data.followups.length} to complete\`} />`
→
`<CardHeader title="Follow-up" subtitle={\`\${data.followups.length} karne hain\`} />`

`{f.customerName ?? f.leadName ?? 'Unknown'}`
→
`{f.customerName ?? f.leadName ?? 'Naam nahi'}`

`<span ...>Overdue</span>`
→
`<span ...>Late</span>` (keep the same `className`)

`<Button className="!py-1.5 text-xs" loading={busy === f.id} onClick={() => complete(f.id)}> Mark done </Button>`
→
`<Button className="!py-1.5 text-xs" loading={busy === f.id} onClick={() => complete(f.id)}> Ho gaya </Button>`

`<CardHeader title="Payments due" subtitle={\`\${data.dues.length} pending\`} />`
→
`<CardHeader title="Payment baaki" subtitle={\`\${data.dues.length} pending\`} />`

`<IndianRupee size={13} /> Collect`
→
`<IndianRupee size={13} /> Paisa lo`

`<CalendarCheck size={16} /> Back home`
→
`<CalendarCheck size={16} /> Ghar par wapas`

- [ ] **Step 3: Translate My Leads**

In `src/app/(easy)/my-leads/page.tsx`, apply these exact replacements:

In `ago`, return values in order: `'aaj'`, `'kal'`, `` `${days} din pehle` ``, `` `${Math.floor(days / 30)} mahine pehle` ``.

`<PageHeader title="Leads" subtitle={data ? \`\${data.items.length} shown\` : 'Everyone assigned to you'}`
→
`<PageHeader title="Meri leads" subtitle={data ? \`\${data.items.length} dikhe\` : 'Jo aapko mile'}`

`<Plus size={16} /> Add`
→
`<Plus size={16} /> Nayi lead`

`placeholder="Search name or phone"`
→
`placeholder="Naam ya phone search karein"`

`title={q ? 'No matches' : 'No leads yet'}`
→
`title={q ? 'Koi match nahi' : 'Koi lead nahi'}`

`subtitle={q ? 'Try a different name or number.' : 'Add your first lead and it will show up here.'}`
→
`subtitle={q ? 'Dusra naam ya number try karein.' : 'Pehli lead jodo, yahan dikhegi.'}`

`<Plus size={16} /> New lead`
→
`<Plus size={16} /> Nayi lead`

`{l.phone ?? l.email ?? 'No contact'}`
→
`{l.phone ?? l.email ?? 'Koi contact nahi'}`

`<Link href={\`/leads/\${l.id}\`} className="btn-ghost !py-1 ml-auto text-xs"> Open </Link>`
→
`<Link href={\`/leads/\${l.id}?from=simple\`} className="btn-ghost !py-1 ml-auto text-xs"> Dekho </Link>`

- [ ] **Step 3b: Return from the simple lead list**

In `src/app/(app)/leads/[id]/page.tsx`, change the navigation import to:

```tsx
import { useParams, useRouter, useSearchParams } from 'next/navigation';
```

Add this line next to the other state/hook declarations in `LeadDetailPage`:

```tsx
  const fromSimple = useSearchParams().get('from') === 'simple';
```

Replace the back link with:

```tsx
            <Link href={fromSimple ? '/my-leads' : '/leads'} className="text-sm text-ink-muted hover:underline">
              ← {fromSimple ? 'Meri leads' : 'Leads'}
            </Link>
```

- [ ] **Step 4: Translate New Lead**

In `src/app/(easy)/new-lead/page.tsx`, apply these exact replacements:

Source labels array entries, in order: `'Walk-in / seedha'`, `'WhatsApp'`, `'Instagram'`, `'Facebook'`, `'YouTube ad'`, `'99acres'`, `'MagicBricks'`, `'RealEstateIndia'`, `'Website'`, `'Kisi ne bataya'`.

`if (!form.name.trim()) return setError('Name is required');`
→
`if (!form.name.trim()) return setError('Naam likho zaroor');`

`if (!form.phone.trim() && !form.email.trim()) return setError('Add a phone number or an email so we can reach them');`
→
`if (!form.phone.trim() && !form.email.trim()) return setError('Phone ya email mein se ek daalo');`

`<PageHeader title="New Lead" subtitle="Name and a way to reach them — that is enough" />`
→
`<PageHeader title="Nayi lead" subtitle="Naam aur phone — bas itna kaafi hai" />`

`<Field label="Name" hint="Required">`
→
`<Field label="Naam" hint="Zaroori">`

`placeholder="e.g. Ramesh Sharma"`
→
`placeholder="Jaise Ramesh Sharma"`

`<Field label="Phone" hint="Add a phone or an email — one is required">`
→
`<Field label="Phone" hint="Phone ya email — ek zaroori">`

`<Field label="Email" hint="Optional">`
→
`<Field label="Email" hint="Agar ho to">`

`<Field label="Where did they come from?">`
→
`<Field label="Kaise mile?">`

`<Field label="What are they looking for?" hint="Optional">`
→
`<Field label="Kya chahte hain?" hint="Agar pata ho">`

`placeholder="2BHK in Gaur City, budget around 60L"`
→
`placeholder="Gaur City me 2BHK, budget 60L"`

`<Field label="How serious?">`
→
`<Field label="Kitne serious?">`

Replace the four priority options one by one:

`<option value="LOW">Low</option>` → `<option value="LOW">Kam</option>`
`<option value="MEDIUM">Medium</option>` → `<option value="MEDIUM">Theek</option>`
`<option value="HIGH">High</option>` → `<option value="HIGH">Zyada</option>`
`<option value="URGENT">Urgent</option>` → `<option value="URGENT">Turant</option>`

`Save lead`
→
`Lead save karo`

- [ ] **Step 5: Translate New Payment**

In `src/app/(easy)/new-payment/page.tsx`, apply these exact replacements:

`if (!value || value <= 0) return setFormError('Enter an amount greater than 0');`
→
`if (!value || value <= 0) return setFormError('Amount 0 se zyada daalo');`

`if (!dueId) return setFormError('Pick the payment you are collecting against');`
→
`if (!dueId) return setFormError('Payment chuno');`

`<PageHeader title="Collected" subtitle="The payment is saved and the receipt is ready" />`
→
`<PageHeader title="Mil gaya" subtitle="Payment save ho gaya aur receipt tayyar" />`

`That due is now fully settled.`
→
`Ye payment poori tarah clear ho gayi.`

`{done.outstandingAfter.toLocaleString(...)} still outstanding on this due.`
→
`₹{done.outstandingAfter.toLocaleString('en-IN', { maximumFractionDigits: 0 })} abhi baaki hai.`

`Receipt {done.receiptNo}`
→
`Receipt {done.receiptNo}` (unchanged; keep `Receipt` as the English hint)

`Collect another`
→
`Aur payment lo`

`<PageHeader title="Collect" subtitle="Pick a pending payment and record what you received" />`
→
`<PageHeader title="Paisa lo" subtitle="Baki payment chuno aur jo mila wo likho" />`

`<EmptyState title="Nothing pending" subtitle="You have no open payment dues to collect against." />`
→
`<EmptyState title="Kuch baaki nahi" subtitle="Koi payment collect nahi karni." />`

`<Field label="Payment to collect" hint="Only dues you own are listed">`
→
`<Field label="Payment" hint="Sirf aapke dues dikhte hain">`

`<option value="">Choose a payment…</option>`
→
`<option value="">Payment chuno…</option>`

`Outstanding`
→
`Baaki`

`<Field label="Amount received">`
→
`<Field label="Kitna mila?">`

`<Field label="How did they pay?">`
→
`<Field label="Kaise pay kiya?">`

`<Field label="Reference" hint="UPI ref, cheque number — optional">`
→
`<Field label="Reference" hint="UPI ref, cheque number — agar ho">`

`<BadgeIndianRupee size={18} /> Record payment`
→
`<BadgeIndianRupee size={18} /> Payment daalo`

- [ ] **Step 6: Verify copy changes compile**

Run: `npm run typecheck`
Expected: PASS (exit 0).

---

### Task 5: Replace prompts and confirm financial actions

**Files:**
- Create: `src/components/ConfirmDialog.tsx`
- Modify: `src/app/layout.tsx`
- Modify: `src/app/(app)/followups/page.tsx`
- Modify: `src/app/(app)/leads/[id]/page.tsx`
- Modify: `src/app/(app)/settings/keys/page.tsx`
- Modify: `src/app/(app)/payouts/page.tsx`
- Modify: `src/components/CollectionScheduleCard.tsx`

**Interfaces:**
- Consumes: `Button` and `Dialog` from `src/components/ui.tsx`, `fetcher` from `src/lib/fetcher`.
- Produces: `ConfirmDialog` with props `{ open, title, message, confirmLabel?, onConfirm, onClose }`; all listed prompts/confirms become in-app dialogs.

- [ ] **Step 1: Create ConfirmDialog**

Create `src/components/ConfirmDialog.tsx` with exactly:

```tsx
'use client';

import { useState } from 'react';
import { Button, Dialog } from '@/components/ui';

type Props = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
};

export default function ConfirmDialog({ open, title, message, confirmLabel = 'Haan, karein', onConfirm, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError((e as Error).message);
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
          <Button variant="secondary" onClick={onClose}>Nahi</Button>
          <Button variant="danger" loading={busy} onClick={run}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">{message}</p>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}
    </Dialog>
  );
}
```

- [ ] **Step 2: Mount the toast host**

In `src/app/layout.tsx`, add this import after `import './globals.css';`:

```tsx
import { Toaster } from 'sonner';
```

Replace `<body suppressHydrationWarning>{children}</body>` with:

```tsx
      <body suppressHydrationWarning>
        {children}
        <Toaster position="top-center" richColors />
      </body>
```

Also change `<html lang="en">` to `<html lang="hi">`.

- [ ] **Step 3: Replace the follow-up `window.prompt`**

In `src/app/(app)/followups/page.tsx`, add to the imports:

```tsx
import { toast } from 'sonner';
import { Dialog, Textarea } from '@/components/ui';
```

Replace the existing `complete` function with:

```tsx
  const [outcomeFor, setOutcomeFor] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('');
  const [savingOutcome, setSavingOutcome] = useState(false);

  const complete = async () => {
    if (!outcomeFor) return;
    setSavingOutcome(true);
    try {
      await fetcher(`/api/followups/${outcomeFor}`, {
        method: 'POST',
        body: JSON.stringify({ outcome: outcome.trim() || undefined }),
      });
      setOutcomeFor(null);
      setOutcome('');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingOutcome(false);
    }
  };
```

Replace the row button `onClick={() => complete(f.id)}` with `onClick={() => setOutcomeFor(f.id)}`.

Add this dialog immediately before the final `</div>` of the page:

```tsx
      <Dialog
        open={outcomeFor !== null}
        onClose={() => setOutcomeFor(null)}
        title="Kya hua?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOutcomeFor(null)}>Chhodo</Button>
            <Button loading={savingOutcome} onClick={complete}>Ho gaya</Button>
          </>
        }
      >
        <Textarea
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
          rows={3}
          placeholder="Customer ne kya kaha?"
        />
      </Dialog>
```

- [ ] **Step 4: Confirm lead deletion**

In `src/app/(app)/leads/[id]/page.tsx`, add this import:

```tsx
import ConfirmDialog from '@/components/ConfirmDialog';
```

Add this state next to the other `useState` calls:

```tsx
  const [deleteOpen, setDeleteOpen] = useState(false);
```

Replace the menu action:

```tsx
{ key: 'delete', label: 'Delete lead', danger: true, onClick: () => act(() => del()) },
```

with:

```tsx
{ key: 'delete', label: 'Delete lead', danger: true, onClick: () => setDeleteOpen(true) },
```

Replace the whole `async function del()` body with:

```tsx
  async function del() {
    await fetcher(`/api/leads/${id}`, { method: 'DELETE' });
    router.push('/leads');
  }
```

Add this dialog just before the page's final `</div>`:

```tsx
      <ConfirmDialog
        open={deleteOpen}
        title="Lead delete karein?"
        message="Ye lead permanently delete ho jayegi. Wapas nahi aayegi."
        confirmLabel="Delete karo"
        onConfirm={del}
        onClose={() => setDeleteOpen(false)}
      />
```

- [ ] **Step 5: Confirm stored credential removal**

In `src/app/(app)/settings/keys/page.tsx`, add this import:

```tsx
import ConfirmDialog from '@/components/ConfirmDialog';
```

Add this state near the other `useState` calls:

```tsx
  const [removingItem, setRemovingItem] = useState<Item | null>(null);
```

Replace the beginning of `remove`:

```tsx
  const remove = async (item: Item) => {
    if (!confirm(`Remove the stored ${item.label} credentials? The provider falls back to environment values until you save a new key.`)) return;
    setRemoving(item.provider);
```

with:

```tsx
  const remove = async (item: Item) => {
    setRemoving(item.provider);
```

Replace the button that calls `remove(item)` with `onClick={() => setRemovingItem(item)}`.

Add this dialog before the page's final `</div>`:

```tsx
      <ConfirmDialog
        open={removingItem !== null}
        title="Key hataayein?"
        message={`${removingItem?.label ?? 'Is'} key delete karne par provider environment value par wapas aayega.`}
        confirmLabel="Hata do"
        onConfirm={() => remove(removingItem as Item)}
        onClose={() => setRemovingItem(null)}
      />
```

- [ ] **Step 6: Confirm payout processing and remove its alert**

In `src/app/(app)/payouts/page.tsx`, add these imports:

```tsx
import { toast } from 'sonner';
import ConfirmDialog from '@/components/ConfirmDialog';
```

Add this state next to `busyId`:

```tsx
  const [pendingAction, setPendingAction] = useState<{ id: string; action: 'process' | 'finalize' } | null>(null);
```

Replace `catch (e) { alert((e as Error).message); }` inside `act` with `catch (e) { toast.error((e as Error).message); }`.

Replace the Process button `onClick={() => act(b.id, 'process')}` with `onClick={() => setPendingAction({ id: b.id, action: 'process' })}`.

Replace the Finalize button `onClick={() => act(b.id, 'finalize')}` with `onClick={() => setPendingAction({ id: b.id, action: 'finalize' })}`.

Add this dialog before the page's final `</div>` (inside the main returned fragment):

```tsx
      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.action === 'finalize' ? 'Payout final karein?' : 'Payout process karein?'}
        message={pendingAction?.action === 'finalize' ? 'Is batch ko final mark karne ka matlab paisa bahar gaya. Confirm karein.' : 'Is batch ke transactions processed mark honge. Confirm karein.'}
        confirmLabel="Haan, karein"
        onConfirm={async () => {
          if (pendingAction) await act(pendingAction.id, pendingAction.action);
        }}
        onClose={() => setPendingAction(null)}
      />
```

- [ ] **Step 7: Confirm instalment-plan replacement**

In `src/components/CollectionScheduleCard.tsx`, add this import:

```tsx
import ConfirmDialog from '@/components/ConfirmDialog';
```

Add this state next to `planning`:

```tsx
  const [confirmReplace, setConfirmReplace] = useState(false);
```

Replace the `CardHeader` action button with:

```tsx
          <Button
            variant="secondary"
            onClick={() => (hasPlan ? setConfirmReplace(true) : setPlanning(true))}
          >
            {hasPlan ? 'Replace plan' : 'Set up plan'}
          </Button>
```

Add this dialog as the last child of the outer `<Card>`:

```tsx
      <ConfirmDialog
        open={confirmReplace}
        title="Plan replace karein?"
        message="Mojooda instalment plan naye plan se replace ho jayega. Confirm karein."
        confirmLabel="Replace karo"
        onConfirm={() => {
          setConfirmReplace(false);
          setPlanning(true);
        }}
        onClose={() => setConfirmReplace(false)}
      />
```

- [ ] **Step 8: Verify all changes compile**

Run: `npm run typecheck`
Expected: PASS (exit 0).

---

### Task 6: Shared UI polish, friendly errors, and Chrome verification

**Files:**
- Modify: `src/components/ui.tsx`
- Modify: `src/app/globals.css`
- Modify: `src/lib/fetcher.tsx`
- Verify with Chrome DevTools and the temporary Neon shim

**Interfaces:**
- Consumes: `friendlyError` from Task 2.
- Produces: selects show a chevron, buttons meet a 44px touch target, raw permission errors become a plain Hindi message, and both roles are verified in the browser.

- [ ] **Step 1: Add a chevron to Select**

In `src/components/ui.tsx`, change the lucide import to:

```tsx
import { ChevronDown, MoreHorizontal, X } from 'lucide-react';
```

Replace the whole `Select` function with:

```tsx
export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} className={cn('input cursor-pointer appearance-none pr-10', className)}>
        {children}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint" />
    </div>
  );
}
```

- [ ] **Step 2: Enlarge button touch targets**

In `src/app/globals.css`, replace the `.btn` rule with:

```css
  .btn {
    @apply inline-flex min-h-[44px] select-none items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-ink transition-all duration-150 active:shadow-clay-inset-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:active:shadow-clay-sm;
  }
```

- [ ] **Step 3: Translate API errors**

In `src/lib/fetcher.tsx`, add after `'use client';`:

```tsx
import { friendlyError } from '@/lib/simple-ui';
```

Replace the error paragraph and Retry button in `ApiErrorView` with:

```tsx
      <p className="text-sm font-medium text-red-700">{friendlyError(error.message)}</p>
      {onRetry && (
        <button className="btn-secondary" onClick={onRetry}>
          Dobara koshish
        </button>
      )}
```

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all PASS (exit 0).

- [ ] **Step 5: Start the app with the DB shim**

Run:

```bash
NODE_OPTIONS="--require=/tmp/opencode/pg-preload.cjs" nohup node node_modules/next/dist/bin/next dev --turbopack > /tmp/opencode/dev.log 2>&1 &
```

Expected: `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/health` prints `200`.

- [ ] **Step 6: Chrome DevTools walkthrough**

Using Chrome DevTools on `http://localhost:3000`:

1. Sign in as `nd1392923@gmail.com` / `nick123` without choosing a role. Expected: lands on `/home`; tiles are `Aaj ka kaam`, `Nayi lead`, `Meri leads`, `Payment lo`; no Team/Payout/Settings tile.
2. Open `Advanced`. Expected: sidebar has no Payouts, Team, Settings, Incoming, or Integrations; Console has no new error.
3. Create one test lead from `Nayi lead`, then open `Meri leads` and `Dekho` on it. Expected: the lead detail page opens and the back link returns to the simple list after the Task 4 fix.
4. Record one payment from `Payment lo`. Expected: success screen shows a receipt number; Network tab shows `POST /api/easy/payment` returning 200.
5. As `snverse27@gmail.com` / `admin123`, confirm `/home` shows the extra Team/Payout/Settings tiles and `Advanced` still shows the full sidebar.
6. Deep-link a leader to `/settings`. Expected: friendly Hindi permission message, not `Permission denied: settings.manage`.

- [ ] **Step 7: Delete test data**

Using `/tmp/opencode/db-sql.mjs`, delete the temporary lead, its booking/payment/receipt rows, and sessions created during the walkthrough. Then run:

```bash
node /tmp/opencode/verify-empty.mjs
```

Expected: only `users` has rows and `n=1` in that table (three user rows total; no CRM data).

## Self-Review

- Spec coverage: routing, roles, Hinglish copy, leader payment permission, confirmations, friendly errors, touch targets, and verification all have tasks.
- No commit steps are included because the user has not requested a commit.
- Type consistency: helper names (`simpleTilesFor`, `canSeeNav`, `landingPath`, `friendlyError`) and `ConfirmDialog` props are identical in every task.
