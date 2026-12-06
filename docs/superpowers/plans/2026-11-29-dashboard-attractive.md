# Dashboard Attractiveness Implementation Plan

## REQUIRED SUB-SKILL (manual fallback)
Use `superpowers:subagent-driven-development` (recommended) for task-by-task implementation. If unavailable, use `superpowers:executing-plans` as the manual fallback. This plan was written manually because `writing-plans` is unavailable.

**Goal:** Make the existing SalesPoint CRM dashboard feel intentional and polished with richer clay stat tiles, soft ratio bars, compact insight labels, a stale-data retry strip, and refined charts, without changing page structure, data contracts, auth, API, or dependencies.

**Architecture:** Keep `DashboardClient()` in `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx` as the single component. Add exported pure metric helpers beside it for deterministic tests. Keep existing `PageHeader` -> 8 stat tiles -> 2 chart cards layout. Reuse existing `Card`, `CardHeader`, `CardBody`, `Stat`, `StatIndicator`, `TrendUp`, and `AlertCircle` primitives from `C:\Users\User\Music\crm\src\components\ui.tsx`; the existing `TrendDown` export stays unchanged but is not used by the redesigned dashboard. Use React Context/state already present; introduce no new state management, route, API, component library, or dependency.

**Tech Stack:** Next.js App Router, React/TypeScript, Tailwind CSS with existing clay tokens, shadcn-style local UI primitives, Recharts, Vitest with `environment: 'node'`.

## Global Constraints
- Do not implement until this plan is explicitly approved.
- Do not commit; the working tree is already dirty and the user has not asked for a commit.
- Do not add code comments unless asked.
- Do not change `C:\Users\User\Music\crm\src\components\ui.tsx`, `C:\Users\User\Music\crm\src\app\globals.css`, or `C:\Users\User\Music\crm\tailwind.config.ts`.
- Do not change `/api/dashboard`, auth, roles, data source, permissions, or dependencies.
- Do not add a new hero tile, filters, tabs, navigation item, dialog, or toast system.
- Keep stat grid `grid-cols-2`, `lg:grid-cols-4`; keep top order Active leads, Bookings, Sale value, Conversion; keep bottom order Expected commissions, Visits, Overdue follow-ups, Customers.
- Keep colors meaningful: purple = normal growth, yellow = money/commissions, red = overdue/risk.
- Ratio bars only for real ratios: leads `new/total`, bookings `newThisMonth/total`, sale value `collections/saleValue`, conversion `value/100`, visits `completed/total`.
- Guard non-finite, negative, over-100, zero-denominator, and missing values. Never fabricate percentages.
- Ratio hint markup must be `span`-only because `Stat` renders hints inside `<p>`.
- Stale-data strip renders only when `error && data`; use native `button`; no dialog/toast.
- Verification commands must run sequentially. Do not run `typecheck` concurrently with `build`.
- Do not print or share `.env` values, credentials, tokens, `CRON_SECRET`, Meta token values, or admin login details.
- Do not run `npm run check:meta`; it is expected to fail with empty Meta token values and is out of scope.
- `rg` is unavailable; use `grep` with `include` when searching.

---

## Task 0: Restore dependencies and confirm starting point

- [ ] **Step 1: Restore dependencies**

Run:

```powershell
npm install
```

Expected: `node_modules` restored from the lockfile; no dependency changes committed.

- [ ] **Step 2: Confirm the existing import-contract test still passes**

Run:

```powershell
npm test -- src/tests/dashboardClientImports.test.ts
```

Expected: `2 tests passed`.

- [ ] **Step 3: Stop if the baseline fails**

If this baseline fails, fix only the dependency/import environment needed to make it pass. Do not start redesign work.

---

## Task 1: Write failing tests for metric helpers

**Files:**

- Create: `C:\Users\User\Music\crm\src\tests\dashboardMetrics.test.ts`

- [ ] **Step 1: Create the test file with this exact content**

```ts
import { describe, expect, it, vi } from 'vitest'

vi.mock('recharts', () => ({
  Area: () => null,
  CartesianGrid: () => null,
  Cell: () => null,
  ComposedChart: () => null,
  Legend: () => null,
  Line: () => null,
  Pie: () => null,
  PieChart: () => null,
  ResponsiveContainer: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}))

import {
  STATUS_COLORS,
  clampPercent,
  leadStatusData,
  ratioPercent,
  safeNumber,
  trendData,
} from '@/app/(app)/dashboard-client'

describe('dashboard metric helpers', () => {
  it('keeps planned status colors', () => {
    expect(STATUS_COLORS).toEqual({
      primary: '#8452c9',
      secondary: '#ad88e0',
      accent: '#c9b52f',
      red: '#ef4444',
      neutral: '#d5dae8',
    })
  })

  it('coerces safe numbers', () => {
    expect(safeNumber(12)).toBe(12)
    expect(safeNumber('7.5')).toBe(7.5)
    expect(safeNumber(' 3 ')).toBe(3)
    expect(safeNumber(-3)).toBe(0)
    expect(safeNumber(Number.NaN)).toBe(0)
    expect(safeNumber(Number.POSITIVE_INFINITY)).toBe(0)
    expect(safeNumber(null)).toBe(0)
    expect(safeNumber(undefined)).toBe(0)
    expect(safeNumber('n/a')).toBe(0)
  })

  it('clamps and rounds percentages', () => {
    expect(clampPercent(-5)).toBe(0)
    expect(clampPercent(120)).toBe(100)
    expect(clampPercent(12.6)).toBe(13)
    expect(clampPercent(Number.NaN)).toBe(0)
  })

  it('computes guarded ratios', () => {
    expect(ratioPercent(3, 12)).toBe(25)
    expect(ratioPercent('3', '12')).toBe(25)
    expect(ratioPercent(5, 0)).toBe(0)
    expect(ratioPercent(-1, 10)).toBe(0)
    expect(ratioPercent(15, 10)).toBe(100)
    expect(ratioPercent(Number.NaN, 10)).toBe(0)
  })

  it('maps lead statuses and drops empty values', () => {
    expect(
      leadStatusData({
        leads: {
          total: 12,
          new: 3,
          followUp: 4,
          meeting: 2,
          overdueFollowups: 1,
        },
      }),
    ).toEqual([
      { name: 'New', value: 3, color: 'primary' },
      { name: 'Follow Up', value: 4, color: 'secondary' },
      { name: 'Meeting', value: 2, color: 'accent' },
      { name: 'Overdue', value: 1, color: 'red' },
    ])

    expect(
      leadStatusData({
        leads: {
          total: 0,
          new: 0,
          followUp: 0,
          meeting: 0,
          overdueFollowups: 0,
        },
      }),
    ).toEqual([])

    for (const item of leadStatusData({
      leads: {
        total: 1,
        new: 1,
        followUp: 0,
        meeting: 0,
        overdueFollowups: 0,
      },
    })) {
      expect(STATUS_COLORS).toHaveProperty(item.color)
    }
  })

  it('normalizes trend rows', () => {
    expect(
      trendData({
        trend: [
          {
            month: '2026-11',
            leads: 8,
            bookings: 2,
            saleValue: 500000,
            collected: 120000,
          },
          {
            month: 'bad-month',
            leads: Number.NaN,
            bookings: undefined as unknown as number,
            saleValue: Number.POSITIVE_INFINITY,
            collected: '45000' as unknown as number,
          },
        ],
      }),
    ).toEqual([
      { month: 'Nov 26', leads: 8, bookings: 2, saleValue: 500000, collected: 120000 },
      { month: '—', leads: 0, bookings: 0, saleValue: 0, collected: 45000 },
    ])
  })
})
```

- [ ] **Step 2: Run the new test to confirm it fails**

Run:

```powershell
npm test -- src/tests/dashboardMetrics.test.ts
```

Expected: RED. Failure should report missing named exports such as `STATUS_COLORS`, `safeNumber`, `clampPercent`, `ratioPercent`, `leadStatusData`, or `trendData`.

- [ ] **Step 3: If Node import fails instead of missing exports**

Add minimal `vi.mock` factories for `@/lib/fetcher`, `@/components/ui`, and/or `lucide-react` inside `dashboardMetrics.test.ts`. Keep mock components inline as `() => null` or use `vi.hoisted`; do not reference outer variables from the mock factory.

Do not change the helper contract.

---

## Task 2: Add pure metric helpers and numeric guards

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx`

- [ ] **Step 1: Add exported helper code after imports and before `Money`**

Use this exact code:

```tsx
export type DashboardTone = 'primary' | 'secondary' | 'accent' | 'red' | 'neutral'

export const STATUS_COLORS: Record<DashboardTone, string> = {
  primary: '#8452c9',
  secondary: '#ad88e0',
  accent: '#c9b52f',
  red: '#ef4444',
  neutral: '#d5dae8',
}

const CHART_COLORS = {
  primary: '#8452c9',
  secondary: '#ad88e0',
  accent: '#c9b52f',
  red: '#ef4444',
  grid: '#e6e8f2',
  axis: '#6f6a80',
} as const

const CHART_TOOLTIP_STYLE = {
  borderRadius: 16,
  border: '1px solid #e6e8f2',
  background: '#fffdf8',
  boxShadow: '0 12px 30px rgba(41, 32, 62, 0.10)',
  fontSize: 12,
} as const

const CHART_LEGEND_STYLE = {
  fontSize: 12,
  paddingTop: 8,
} as const

export function safeNumber(value: unknown): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : 0
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function clampPercent(value: unknown): number {
  return Math.round(Math.min(100, Math.max(0, safeNumber(value))))
}

export function ratioPercent(part: unknown, whole: unknown): number {
  const denominator = safeNumber(whole)
  if (denominator <= 0) return 0
  return clampPercent((safeNumber(part) / denominator) * 100)
}

export function leadStatusData(
  data: Pick<Dashboard, 'leads'>,
): Array<{ name: string; value: number; color: DashboardTone }> {
  return [
    { name: 'New', value: safeNumber(data.leads.new), color: 'primary' as const },
    { name: 'Follow Up', value: safeNumber(data.leads.followUp), color: 'secondary' as const },
    { name: 'Meeting', value: safeNumber(data.leads.meeting), color: 'accent' as const },
    { name: 'Overdue', value: safeNumber(data.leads.overdueFollowups), color: 'red' as const },
  ].filter((item) => item.value > 0)
}

export function trendData(data: Pick<Dashboard, 'trend'>): Dashboard['trend'] {
  const rows = Array.isArray(data.trend) ? data.trend : []
  return rows.map((row) => ({
    month: monthLabel(row.month),
    leads: safeNumber(row.leads),
    bookings: safeNumber(row.bookings),
    saleValue: safeNumber(row.saleValue),
    collected: safeNumber(row.collected),
  }))
}
```

- [ ] **Step 2: Replace the existing `STATUS_COLORS` constant**

Remove the old four-color `STATUS_COLORS` object so the exported constant above is the single source of truth.

- [ ] **Step 3: Guard `Money`**

Replace `Money` with:

```tsx
function Money({ value }: { value: number }) {
  return (
    <>
      {new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(safeNumber(value))}
    </>
  )
}
```

- [ ] **Step 4: Run focused tests**

Run:

```powershell
npm test -- src/tests/dashboardMetrics.test.ts src/tests/dashboardClientImports.test.ts
```

Expected: GREEN. `dashboardMetrics.test.ts` passes 6 tests; `dashboardClientImports.test.ts` passes 2 tests.

---

## Task 3: Add stale-data retry strip and enriched stat tiles

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx`

- [ ] **Step 1: Add the span-only `RatioHint` component after `Money`**

Use this exact code:

```tsx
function RatioHint({
  label,
  part,
  whole,
  tone,
  format = 'number',
}: {
  label: string
  part: number
  whole: number
  tone: DashboardTone
  format?: 'number' | 'money'
}) {
  const percent = ratioPercent(part, whole)
  const partText = format === 'money' ? <Money value={part} /> : part
  const wholeText = format === 'money' ? <Money value={whole} /> : whole

  return (
    <span className="block">
      <span className="block truncate">
        {label} · {partText} of {wholeText}
      </span>
      <span
        aria-hidden="true"
        className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: STATUS_COLORS.neutral }}
      >
        <span
          className="block h-full rounded-full"
          style={{ width: `${percent}%`, backgroundColor: STATUS_COLORS[tone] }}
        />
      </span>
    </span>
  )
}
```

- [ ] **Step 2: Add the stale-data strip above the stat grid**

Insert immediately before the stat grid:

```tsx
{error && data ? (
  <div
    role="status"
    className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 shadow-clay-sm"
  >
    <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
    <span className="min-w-0 flex-1 truncate">Showing saved dashboard data. Last refresh failed.</span>
    <button type="button" onClick={reload} className="btn-secondary px-3 py-1.5">
      Retry
    </button>
  </div>
) : null}
```

- [ ] **Step 3: Replace the current 8-tile stat grid**

Use this exact grid:

```tsx
<div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
  <Stat
    label="Active leads"
    value={safeNumber(data.leads.total)}
    hint={
      <RatioHint
        label="new"
        part={safeNumber(data.leads.new)}
        whole={safeNumber(data.leads.total)}
        tone="primary"
      />
    }
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-primary-500" />
      </StatIndicator>
    }
  />

  <Stat
    label="Bookings"
    value={safeNumber(data.bookings.total)}
    hint={
      <RatioHint
        label="this month"
        part={safeNumber(data.bookings.newThisMonth)}
        whole={safeNumber(data.bookings.total)}
        tone="secondary"
      />
    }
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-primary-300" />
      </StatIndicator>
    }
  />

  <Stat
    label="Sale value"
    value={<Money value={data.bookings.saleValue} />}
    hint={
      <RatioHint
        label="collected"
        part={safeNumber(data.collections)}
        whole={safeNumber(data.bookings.saleValue)}
        tone="accent"
        format="money"
      />
    }
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-accent-500" />
      </StatIndicator>
    }
  />

  <Stat
    label="Conversion"
    value={`${safeNumber(data.conversion)}%`}
    hint={
      <RatioHint
        label="converted"
        part={safeNumber(data.conversion)}
        whole={100}
        tone="primary"
      />
    }
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-primary-500" />
      </StatIndicator>
    }
  />

  <Stat
    label="Expected commissions"
    value={<Money value={data.commissions.entitlements} />}
    hint="Expected from this month's bookings"
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-accent-500" />
      </StatIndicator>
    }
  />

  <Stat
    label="Visits"
    value={safeNumber(data.visits.total)}
    hint={
      <RatioHint
        label="completed"
        part={safeNumber(data.visits.completed)}
        whole={safeNumber(data.visits.total)}
        tone="primary"
      />
    }
    indicator={
      <StatIndicator>
        <TrendUp aria-hidden="true" className="h-4 w-4 text-primary-500" />
      </StatIndicator>
    }
  />

  <Stat
    label="Overdue follow-ups"
    value={safeNumber(data.leads.overdueFollowups)}
    hint={`${safeNumber(data.leads.followUp)} need follow-up`}
    indicator={
      safeNumber(data.leads.overdueFollowups) > 0 ? (
        <StatIndicator>
          <AlertCircle aria-hidden="true" className="h-4 w-4 text-red-500" />
        </StatIndicator>
      ) : undefined
    }
  />

  <Stat
    label="Customers"
    value={safeNumber(data.customers)}
    hint="All-time customer count"
  />
</div>
```

`TrendDown` has no remaining use after this replacement; remove it from the `@/components/ui` named import. Keep the `TrendDown` export in `C:\Users\User\Music\crm\src\components\ui.tsx` unchanged.

- [ ] **Step 4: Run focused tests**

Run:

```powershell
npm test -- src/tests/dashboardMetrics.test.ts src/tests/dashboardClientImports.test.ts
```

Expected: GREEN. No new tests are required for markup; existing tests must still pass.

---

## Task 4: Refine donut and trend charts

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx`

- [ ] **Step 1: Add `CartesianGrid` to the Recharts import**

Add `CartesianGrid` to the existing named import from `recharts`.

- [ ] **Step 2: Replace local raw status/trend derivations**

Inside `DashboardClient`, replace current local status and trend derivations with:

```tsx
const statusData = leadStatusData(data)
const chartTrend = trendData(data)
```

Remove the old inline `statusData` and old inline `trendData` derivations so there is one source of truth.

- [ ] **Step 3: Replace the donut chart card**

Replace the whole donut `Card` block, preserving its title, subtitle, and `EmptyState title="No lead data yet"` branch. Use this exact block:

```tsx
<Card>
  <CardHeader title="Lead Status Distribution" subtitle="How leads are distributed across stages" />
  <CardBody>
    {statusData.length === 0 ? (
      <EmptyState title="No lead data yet" />
    ) : (
      <div className="relative h-64">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={statusData}
              dataKey="value"
              nameKey="name"
              innerRadius={62}
              outerRadius={88}
              paddingAngle={4}
            >
              {statusData.map((entry) => (
                <Cell key={entry.name} fill={STATUS_COLORS[entry.color]} />
              ))}
            </Pie>
            <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
            <Legend wrapperStyle={CHART_LEGEND_STYLE} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold tabular-nums text-ink">
            {safeNumber(data.leads.total)}
          </span>
          <span className="text-xs text-ink-muted">leads</span>
        </div>
      </div>
    )}
  </CardBody>
</Card>
```

- [ ] **Step 4: Replace the trend chart card**

Replace the whole trend `Card` block, preserving its title, subtitle, and `EmptyState title="No trend data"` branch. Use this exact block:

```tsx
<Card>
  <CardHeader title="6-Month Trend" subtitle="Leads, bookings, and collection growth" />
  <CardBody>
    {chartTrend.length === 0 ? (
      <EmptyState title="No trend data" />
    ) : (
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartTrend} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} strokeDasharray="4 4" />
            <XAxis
              dataKey="month"
              tick={{ fill: CHART_COLORS.axis, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: CHART_COLORS.axis, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
            <Legend wrapperStyle={CHART_LEGEND_STYLE} />
            <Area
              type="monotone"
              dataKey="collected"
              name="Collected"
              stroke={CHART_COLORS.primary}
              fill={CHART_COLORS.primary}
              fillOpacity={0.16}
              strokeWidth={2}
              activeDot={{ r: 6 }}
            />
            <Line
              type="monotone"
              dataKey="leads"
              name="Leads"
              stroke={CHART_COLORS.primary}
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="bookings"
              name="Bookings"
              stroke={CHART_COLORS.secondary}
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="saleValue"
              name="Sale value"
              stroke={CHART_COLORS.accent}
              strokeWidth={2}
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    )}
  </CardBody>
</Card>
```

- [ ] **Step 5: Remove the old hard-coded chart color**

Ensure no `#8884d8` remains in `dashboard-client.tsx`.

Run:

```powershell
grep -n "8884d8" "C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx"
```

Expected: no output.

- [ ] **Step 6: Run focused tests**

Run:

```powershell
npm test -- src/tests/dashboardMetrics.test.ts src/tests/dashboardClientImports.test.ts
```

Expected: GREEN. The mocked `recharts` module must include `CartesianGrid`; Task 1 already includes it.

---

## Task 5: Full verification

**Files:**

- No additional files expected.

- [ ] **Step 1: Lint, then typecheck only if lint passes**

Run:

```powershell
npm run lint; if ($?) { npm run typecheck }
```

Expected: `✔ No ESLint warnings or errors`; `tsc --noEmit` passes.

- [ ] **Step 2: Run the full test suite**

Run:

```powershell
npm test
```

Expected: all tests pass. The previous suite was `635 passed`, `1 skipped` before adding 6 metric tests; expected new baseline is `641 passed`, `1 skipped` if no other tests changed.

- [ ] **Step 3: Run the production build**

Run:

```powershell
npm run build
```

Expected: successful build; static generation completes without errors.

- [ ] **Step 4: Confirm final scope**

Run:

```powershell
git diff --stat
```

Expected: only these files changed/created for this task:

- `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx`
- `C:\Users\User\Music\crm\src\tests\dashboardMetrics.test.ts`

If `C:\Users\User\Music\crm\src\components\ui.tsx`, `C:\Users\User\Music\crm\src\app\globals.css`, `C:\Users\User\Music\crm\tailwind.config.ts`, API files, auth files, dependencies, or unrelated files changed, stop and remove those changes only if they were introduced by this task.

- [ ] **Step 5: Browser verification policy**

Do not perform DB-backed or browser verification unless the user explicitly supplies an approved session or credentials. Keep `AUTH_DEMO_MODE=false`; do not bypass login.

---

## Interfaces

### Exported from `C:\Users\User\Music\crm\src\app\(app)\dashboard-client.tsx`

```tsx
export type DashboardTone = 'primary' | 'secondary' | 'accent' | 'red' | 'neutral'
export const STATUS_COLORS: Record<DashboardTone, string>
export function safeNumber(value: unknown): number
export function clampPercent(value: unknown): number
export function ratioPercent(part: unknown, whole: unknown): number
export function leadStatusData(
  data: Pick<Dashboard, 'leads'>,
): Array<{ name: string; value: number; color: DashboardTone }>
export function trendData(data: Pick<Dashboard, 'trend'>): Dashboard['trend']
```

### Existing UI contract preserved

`C:\Users\User\Music\crm\src\tests\dashboardClientImports.test.ts` requires these exports from `C:\Users\User\Music\crm\src\components\ui.tsx`:

- `Card`
- `CardHeader`
- `CardBody`
- `EmptyState`
- `Stat`
- `StatIndicator`
- `PageHeader`
- `Spinner`
- `TrendUp`
- `TrendDown`
- `AlertCircle`

### Test import seam

```ts
vi.mock('recharts', () => ({
  Area: () => null,
  CartesianGrid: () => null,
  Cell: () => null,
  ComposedChart: () => null,
  Legend: () => null,
  Line: () => null,
  Pie: () => null,
  PieChart: () => null,
  ResponsiveContainer: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}))

import {
  STATUS_COLORS,
  clampPercent,
  leadStatusData,
  ratioPercent,
  safeNumber,
  trendData,
} from '@/app/(app)/dashboard-client'
```

---

## Self-Review Checklist

- [ ] No placeholder text, `TBD`, or unresolved question remains.
- [ ] Every task has an exact file path and verifiable command.
- [ ] TDD order is preserved: failing test before implementation.
- [ ] Export names in tests exactly match exports in the implementation.
- [ ] `CartesianGrid` is imported in the component and mocked in the test.
- [ ] No helper is placed in a new module; all helpers stay in `dashboard-client.tsx`.
- [ ] No ratio is fabricated; all bars use approved `/api/dashboard` fields.
- [ ] `safeNumber`, `clampPercent`, and `ratioPercent` guard non-finite, null, string, negative, over-range, and zero-denominator values.
- [ ] Ratio hint markup uses only `span` elements inside `Stat` hints.
- [ ] Stale strip renders only when `error && data`, uses native button, and has no dialog/toast.
- [ ] Stat order and grid classes match the approved spec.
- [ ] Chart colors match the approved palette and no `#8884d8` remains.
- [ ] `safeNumber` rejects negative values and its test asserts that behavior.
- [ ] Stat indicators contain only meaningful icon/label content; no `purple`, `money`, or `risk` text remains.
- [ ] Donut card keeps its title, subtitle, `EmptyState`, and `nameKey="name"` on `Pie`.
- [ ] Trend card keeps its title, subtitle, `EmptyState`, and plots collected Area, leads Line, bookings Line, and saleValue Line with explicit names.
- [ ] Tailwind icon classes used in the plan (`text-primary-500`, `text-primary-300`, `text-accent-500`, `text-red-500`) are available.
- [ ] `TrendDown` is removed from the `dashboard-client.tsx` named imports while its `ui.tsx` export remains unchanged.
- [ ] No changes to `ui.tsx`, `globals.css`, `tailwind.config.ts`, API/auth, dependencies, or unrelated files.
- [ ] No code comments were added.
- [ ] Verification commands are sequential; `typecheck` is not run concurrently with `build`.
- [ ] Implementation remains blocked until the user explicitly approves this plan.
