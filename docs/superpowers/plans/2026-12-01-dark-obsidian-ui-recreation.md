# Dark Obsidian UI Recreation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recreate the visual presentation of all 35 existing CRM routes in the approved Dark Obsidian style without changing any route, data flow, permission, calculation, or behavior.

**Architecture:** Keep the current Next.js route tree and component APIs. Remap the existing Tailwind token names to Dark Obsidian values, then restyle the two shells, the shared primitives, and the few components with hard-coded light colors. Most pages need no edit because they already consume the shared tokens/classes; the remaining light-mode leftovers are fixed per-file.

**Tech Stack:** Next.js 15.5.25 App Router, React 19, TypeScript strict, Tailwind CSS 3, Radix, Lucide, Recharts, Drizzle ORM, Neon PostgreSQL, Vitest, Node 22.x.

## Global Constraints

- Source of truth: `docs/superpowers/specs/2026-12-01-dark-obsidian-ui-recreation-design.md`.
- Design direction: Stitch `Dark Obsidian (Recommended)` / `Obsidian Telemetry`.
- Canvas `#090a0f`; component surface `#121318`; lowest surface `#0d0e13`; container `#1e1f25`; high container `#292a2f`; outline `#958da1`; outline variant `#4a4455`; on-surface `#e3e1e9`; muted `#ccc3d8`.
- Filled violet action `#7c3aed` with `#ede0ff` text; secondary `#38bdf8` with `#001e2c` text; tertiary `#10b981`; tertiary text `#4edea3`; error `#ffb4ab` on `#93000a`.
- Typography: Geist headings, JetBrains Mono body/labels, system fallbacks only; no font dependency.
- Shape: default radius `4px`, dialogs/sheets `8px`, micro badges `2px`; circles only for status dots and avatars.
- Depth: 1px containment borders, no two-direction clay shadows, no inset clay wells, no pastel clay fills.
- Responsive: desktop >= 1280px, tablet 768–1279px, mobile < 768px; 44px minimum touch targets on mobile; no new horizontal scrolling.
- Preserve every route path, nav item, role gate, auth fetch, notification poll, dialog behavior, aria attribute, data key, formatting, and calculation.
- No new dependency, route, API, table, migration, context, store, reducer, chart, metric, button, or filter.
- No edits to schemas, services, validators, auth, `featurelist.txt`, `OPENCODE_PROMPT.md`, or stale `EstateFlow CRM` docs.
- Do not use `AUTH_DEMO_MODE`; browser QA needs an authenticated session supplied by the operator.
- No commits. Work is compared with the task-starting dirty working tree, not with `HEAD`.
- Run `npm run lint`, `npm run typecheck`, `npm test`, then `npm run build` sequentially; never run typecheck concurrently with build.

## Preflight (record before editing)

Run these from `/home/nikhil/Desktop/crm` and record the output so pre-existing failures are not confused with regressions:

```bash
npm run lint
npm run typecheck
npm test
```

Expected: whatever the current tree produces; do not fix unrelated failures in this plan.

---

### Task 1: Dark Obsidian token layer

**Files:**
- Modify: `tailwind.config.ts`
- Modify: `src/app/globals.css`
- Create: `src/tests/themeTokens.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: existing Tailwind class names (`bg-canvas`, `bg-surface`, `bg-clay-deep`, `text-ink`, `text-ink-muted`, `text-ink-faint`, `text-ink-soft`, `text-primary-700`, `bg-primary-500`, `shadow-clay*`, `shadow-pop`, `chip-clay`, `card`, `input`, `btn-*`) resolve to Dark Obsidian values. Later tasks rely on these names; do not rename them.

- [ ] **Step 1: Write the failing token test**

Create `src/tests/themeTokens.test.ts` with exactly:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

function source(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

describe('Dark Obsidian theme tokens', () => {
  it('maps the shared Tailwind tokens to the approved dark palette', () => {
    const config = source('tailwind.config.ts');
    for (const token of [
      '#090a0f',
      '#121318',
      '#0d0e13',
      '#1e1f25',
      '#958da1',
      '#4a4455',
      '#e3e1e9',
      '#ccc3d8',
      '#d2bbff',
      '#7c3aed',
      '#38bdf8',
      '#10b981',
      '#ffb4ab',
      '#93000a',
    ]) {
      expect(config, `missing token ${token}`).toContain(token);
    }
  });

  it('removes clay depth and light-mode defaults from global styles', () => {
    const css = source('src/app/globals.css');
    expect(css).toContain('color-scheme: dark');
    expect(css).toContain('JetBrains Mono');
    expect(css).toContain('Geist');
    expect(css).not.toContain('rgba(163,177,198');
    expect(css).not.toContain('shadow-clay');
    expect(css).toContain('bg-error-container text-error');
    expect(css).not.toContain('bg-error text-error');
  });

  it('keeps the shell and primitive files free of clay box-shadow literals', () => {
    for (const path of ['src/components/AppShell.tsx', 'src/components/EasyShell.tsx', 'src/components/ui.tsx']) {
      expect(source(path), `${path} still has a clay shadow literal`).not.toContain('shadow-[');
    }
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/tests/themeTokens.test.ts`

Expected: FAIL — `missing token #090a0f` (and the clay checks fail).

- [ ] **Step 3: Replace `tailwind.config.ts`**

Use exactly this file content:

```ts
import type { Config } from 'tailwindcss';

/**
 * Dark Obsidian tokens. Legacy key names stay so the 35 routes keep working;
 * their values now come from the approved Obsidian Telemetry theme.
 */
const primary = {
  25: '#f7f3fc',
  50: '#292a2f',
  100: '#34343a',
  200: '#d2bbff',
  300: '#d2bbff',
  400: '#a78bfa',
  500: '#7c3aed',
  600: '#6d28d9',
  700: '#d2bbff',
  800: '#ede0ff',
  900: '#090a0f',
};

const accent = {
  50: '#1a1b21',
  100: '#292a2f',
  200: '#4a4455',
  300: '#7bd0ff',
  400: '#38bdf8',
  500: '#38bdf8',
  600: '#00a6e0',
};

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary,
        secondary: { DEFAULT: '#38bdf8' },
        tertiary: { DEFAULT: '#10b981' },
        accent: { DEFAULT: '#38bdf8', ...accent },
        clay: { DEFAULT: '#121318', deep: '#1e1f25', dark: '#34343a' },
        canvas: '#090a0f',
        surface: {
          DEFAULT: '#121318',
          low: '#0d0e13',
          container: '#1e1f25',
          high: '#292a2f',
          highest: '#34343a',
          bright: '#38393f',
        },
        ink: { DEFAULT: '#e3e1e9', muted: '#ccc3d8', faint: '#958da1', soft: '#ccc3d8' },
        outline: { DEFAULT: '#958da1', variant: '#4a4455' },
        error: '#ffb4ab',
        'error-container': '#93000a',
        'on-primary': '#ede0ff',
        'on-secondary': '#001e2c',
        success: '#4edea3',
        info: '#7bd0ff',
        rose: {
          50: '#2a1118',
          100: '#3a161d',
          200: '#93000a',
          300: '#ffb4ab',
          400: '#ffb4ab',
          500: '#ffb4ab',
          600: '#ffb4ab',
          700: '#ffb4ab',
          800: '#ffb4ab',
          900: '#ffdad6',
        },
        red: { 50: '#2a1118', 100: '#3a161d', 200: '#93000a', 500: '#ffb4ab', 600: '#ffb4ab', 700: '#ffb4ab' },
        sky: { 100: '#00374d', 800: '#7bd0ff' },
        emerald: {
          50: '#002113',
          100: '#007650',
          500: '#10b981',
          600: '#4edea3',
          700: '#4edea3',
          800: '#76ffc2',
        },
        green: { 50: '#002113', 500: '#10b981', 700: '#4edea3' },
        amber: {
          50: '#292a2f',
          100: '#292a2f',
          200: '#4a4455',
          400: '#d2bbff',
          500: '#d2bbff',
          600: '#d2bbff',
          700: '#d2bbff',
          800: '#d2bbff',
          900: '#d2bbff',
        },
        slate: { 50: '#0d0e13', 200: '#34343a', 700: '#ccc3d8' },
        neutral: {
          200: '#292a2f',
          300: '#34343a',
          400: '#4a4455',
          500: '#958da1',
          600: '#ccc3d8',
          700: '#e3e1e9',
        },
        orange: { 600: '#d2bbff' },
      },
      fontFamily: {
        sans: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
        display: ['Geist', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        'body-sm': ['11px', { lineHeight: '16px', letterSpacing: '0.01em' }],
        'body-md': ['13px', { lineHeight: '20px' }],
        'body-lg': ['15px', { lineHeight: '24px', letterSpacing: '-0.01em' }],
        'label-sm': ['10px', { lineHeight: '14px', letterSpacing: '0.08em' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.04em' }],
        'headline-sm': ['16px', { lineHeight: '24px', letterSpacing: '-0.01em' }],
        'headline-md': ['20px', { lineHeight: '28px', letterSpacing: '-0.015em' }],
        'headline-lg': ['28px', { lineHeight: '36px', letterSpacing: '-0.02em' }],
        'headline-lg-mobile': ['22px', { lineHeight: '30px', letterSpacing: '-0.015em' }],
        'headline-xl': ['40px', { lineHeight: '48px', letterSpacing: '-0.03em' }],
        'headline-xl-mobile': ['30px', { lineHeight: '38px', letterSpacing: '-0.025em' }],
        'metric-display': ['32px', { lineHeight: '38px', letterSpacing: '-0.02em' }],
      },
      borderRadius: {
        '4xl': '8px',
        '3xl': '8px',
        '2xl': '4px',
        xl: '4px',
        lg: '4px',
        md: '4px',
        sm: '2px',
      },
      boxShadow: {
        // Legacy names now render 1px containment lines, not directional clay depth.
        clay: '0 0 0 1px #4a4455',
        'clay-sm': '0 0 0 1px #4a4455',
        'clay-xs': '0 0 0 1px #4a4455',
        'clay-inset': 'inset 0 0 0 1px #4a4455',
        'clay-inset-sm': 'inset 0 0 0 1px #4a4455',
        pop: '0 24px 60px rgba(0,0,0,0.72), 0 0 0 1px #4a4455',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.2s ease-out',
        'pop-in': 'pop-in 0.2s ease-out',
      },
    },
  },
  plugins: [],
};

export default config;
```

- [ ] **Step 4: Replace `src/app/globals.css`**

Use exactly this file content:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: dark;
  --font-display: Geist, Inter, system-ui, sans-serif;
  --font-body: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
}

html,
body {
  height: 100%;
}

body {
  @apply bg-canvas text-ink antialiased;
  font-family: var(--font-body);
}

@layer base {
  :focus-visible {
    @apply outline-none;
    outline: 2px solid #d2bbff;
    outline-offset: 2px;
  }
  ::selection {
    @apply bg-primary-500 text-white;
  }
  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    font-family: var(--font-display);
  }
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }
}

@layer components {
  .card {
    @apply rounded border border-outline-variant bg-surface;
  }

  .btn {
    @apply inline-flex select-none items-center justify-center gap-2 rounded px-4 py-2 text-[13px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50;
  }
  .btn-primary {
    @apply btn border border-primary-500 bg-primary-500 text-on-primary hover:bg-primary-600;
  }
  .btn-secondary {
    @apply btn border border-secondary bg-secondary text-on-secondary hover:brightness-95;
  }
  .btn-danger {
    @apply btn border border-error-container bg-error-container text-error hover:brightness-125;
  }
  .btn-ghost {
    @apply btn border border-transparent text-ink-muted hover:bg-surface-container hover:text-ink;
  }

  .input {
    @apply w-full rounded border border-outline-variant bg-surface-low px-3 py-2 text-[13px] text-ink placeholder:text-outline focus:border-primary-200 focus:outline-none;
  }

  .th {
    @apply whitespace-nowrap border-b border-outline-variant px-3 py-2 text-left font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-outline;
  }
  .td {
    @apply border-b border-outline-variant px-3 py-2 text-[13px] text-ink;
  }

  .chip {
    @apply inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em];
  }
  .chip-clay {
    @apply chip border border-outline-variant bg-surface-container text-ink-muted transition-colors hover:bg-surface-high hover:text-ink;
  }

  .section-label {
    @apply mb-3 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-outline;
  }
}
```

- [ ] **Step 5: Run the token test**

Run: `npm test -- src/tests/themeTokens.test.ts`

Expected: the third test still fails because `AppShell.tsx`, `EasyShell.tsx`, and `ui.tsx` still contain `shadow-[` literals. That is intentional; Tasks 2–3 clear it.

- [ ] **Step 6: Confirm typecheck still passes**

Run: `npm run typecheck`

Expected: 0 errors.

---

### Task 2: Shared UI primitives

**Files:**
- Modify: `src/components/ui.tsx`
- Test: `src/tests/dashboardClientImports.test.ts`, `src/tests/themeTokens.test.ts`

**Interfaces:**
- Consumes: tokens from Task 1.
- Produces: unchanged exported names and prop signatures: `cn`, `Spinner`, `Button`, `Card`, `CardHeader`, `CardBody`, `Field`, `Input`, `Textarea`, `Select`, `Badge`, `StatusBadge`, `Money`, `PageHeader`, `Table`, `EmptyState`, `Pagination`, `Dialog`, `StatIndicator`, `Stat`, `Menu`, plus the Lucide re-exports.

- [ ] **Step 1: Replace `src/components/ui.tsx`**

Use exactly this file content (only class strings and the empty-state glyph change; behavior and APIs are identical):

```tsx
'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Inbox, MoreHorizontal, X } from 'lucide-react';

export { AlertCircle, TrendingDown as TrendDown, TrendingUp as TrendUp } from 'lucide-react';

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}

export function Button({ variant = 'primary', loading, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; loading?: boolean }) {
  const styles = { primary: 'btn-primary', secondary: 'btn-secondary', danger: 'btn-danger', ghost: 'btn-ghost' }[variant];
  return (
    <button className={cn(styles, className)} disabled={loading || rest.disabled} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('card p-6', className)}>{children}</div>;
}

export function CardHeader({ title, subtitle, action }: { title: React.ReactNode; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div>
        <h3 className="text-headline-sm text-ink">{title}</h3>
        {subtitle && <p className="mt-1 text-body-sm text-outline">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ children }: { children: React.ReactNode }) {
  return <div>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-label-md text-ink-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-body-sm text-outline">{hint}</span>}
    </label>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('input', props.className)} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('input min-h-[104px] leading-relaxed', className)} />;
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cn('input cursor-pointer appearance-none pr-10', className)}>
      {children}
    </select>
  );
}

const TONES: Record<string, string> = {
  blue: 'border border-info/40 bg-[#00374d] text-info',
  green: 'border border-success/40 bg-[#002113] text-success',
  amber: 'border border-primary-200/40 bg-[#2a1a45] text-primary-200',
  red: 'border border-error/40 bg-error-container text-error',
  gray: 'border border-outline-variant bg-surface-container text-outline',
  purple: 'border border-primary-200/40 bg-[#2a1a45] text-primary-200',
  yellow: 'border border-primary-200/40 bg-[#2a1a45] text-primary-200',
};

export function Badge({ tone = 'gray', children, className }: { tone?: keyof typeof TONES; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded px-2 py-0.5 text-label-sm font-semibold', TONES[tone], className)}>{children}</span>;
}

const STATUS_TONES: Record<string, keyof typeof TONES> = {
  NEW: 'blue',
  CONTACTED: 'amber',
  FOLLOW_UP: 'yellow',
  VISIT_SCHEDULED: 'purple',
  NEGOTIATION: 'amber',
  DEAL_COMPLETED: 'green',
  CANCELLED: 'red',
  DUPLICATE: 'gray',
  ARCHIVED: 'gray',
  AVAILABLE: 'green',
  HOLD: 'amber',
  BOOKED: 'blue',
  BLOCKED: 'red',
  DRAFT: 'gray',
  PROCESSED: 'blue',
  PAID: 'green',
  PENDING: 'yellow',
  PAYABLE: 'amber',
  APPROVED: 'blue',
  REVERSED: 'red',
  COMPLETED: 'green',
  SCHEDULED: 'purple',
  CANCELLATION_REQUESTED: 'amber',
  MISSED: 'red',
  OVERDUE: 'red',
  DONE: 'green',
};

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return <Badge tone="gray">—</Badge>;
  const pretty = status.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const tone = STATUS_TONES[status] ?? (status.toUpperCase().includes('CANCEL') ? 'red' : 'gray');
  return <Badge tone={tone}>{pretty}</Badge>;
}

export function Money({ value, decimals = 0 }: { value?: string | number | null; decimals?: number }) {
  const n = Number(value ?? 0);
  const formatted = isNaN(n) ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
  return <span className="tabular-nums">{formatted}</span>;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-headline-lg-mobile font-semibold text-ink sm:text-headline-lg">{title}</h1>
        {subtitle && <p className="mt-1 text-body-md text-ink-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-3">{action}</div>}
    </div>
  );
}

export function Table({ head, children }: { head: React.ReactNode[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse">
        <thead>
          <tr>{head.map((h, i) => <th key={i} className="th">{h}</th>)}</tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-outline-variant [&>tr:last-child]:border-b-0">{children}</tbody>
      </table>
    </div>
  );
}

export function EmptyState({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
      <div className="mb-2 flex h-12 w-12 items-center justify-center rounded border border-outline-variant bg-surface-low text-outline">
        <Inbox size={24} aria-hidden />
      </div>
      <p className="text-headline-sm text-ink">{title}</p>
      {subtitle && <p className="max-w-sm text-body-md text-outline">{subtitle}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Pagination({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-4 text-body-md">
      <span className="text-outline">
        {total.toLocaleString('en-IN')} results · page {page}/{pages}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" className="!px-4 !py-1.5" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Prev
        </Button>
        <Button variant="secondary" className="!px-4 !py-1.5" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  const [show, setShow] = useState(open);
  const titleId = useId();
  useEffect(() => {
    if (open) setTimeout(() => setShow(true), 10);
    else setShow(false);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn('relative z-10 w-full max-w-lg rounded-lg border border-outline-variant bg-surface p-6 shadow-pop transition-all', show ? 'animate-pop-in' : 'opacity-0')}
      >
        <div className="mb-5 flex items-center justify-between">
          <h3 id={titleId} className="text-headline-sm text-ink">{title}</h3>
          <button type="button" className="btn-ghost !p-1.5" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
        {footer && <div className="mt-6 flex justify-end gap-3">{footer}</div>}
      </div>
    </div>
  );
}

export function StatIndicator({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 text-label-sm font-semibold text-ink-muted">{children}</span>;
}

export function Stat({ label, value, hint, tone, indicator }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: string; indicator?: React.ReactNode }) {
  return (
    <div className={cn('card p-4', tone)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-label-sm uppercase text-outline">{label}</p>
        {indicator}
      </div>
      <p className="mt-2 text-metric-display font-semibold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-1.5 text-body-sm text-ink-muted">{hint}</p>}
    </div>
  );
}

export function Menu({ items }: { items: Array<{ key: string; label: string; danger?: boolean; onClick: () => void }> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <Button variant="secondary" className="!px-3 !py-2" onClick={() => setOpen((o) => !o)} aria-label="More actions">
        <MoreHorizontal size={18} />
      </Button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 min-w-[180px] rounded border border-outline-variant bg-surface p-2 shadow-pop animate-pop-in">
          {items.map((i) => (
            <button
              key={i.key}
              className={cn('block w-full rounded px-3 py-2 text-left text-body-md text-ink transition hover:bg-surface-container', i.danger && 'text-error hover:bg-error-container')}
              onClick={() => {
                setOpen(false);
                i.onClick();
              }}
            >
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
```

Note: `shortcut: EmptyState uses a Lucide glyph instead of the old emoji; the glyph is decorative and aria-hidden, so screen reader copy is unchanged.`

- [ ] **Step 2: Run the primitive contract test**

Run: `npm test -- src/tests/dashboardClientImports.test.ts`

Expected: PASS — exports and `Stat` rendering unchanged.

- [ ] **Step 3: Run the token test**

Run: `npm test -- src/tests/themeTokens.test.ts`

Expected: still FAIL on `AppShell.tsx` / `EasyShell.tsx` clay literals only; `ui.tsx` is now clean.

---

### Task 3: Desktop and mobile shells

**Files:**
- Modify: `src/components/AppShell.tsx`
- Modify: `src/components/EasyShell.tsx`
- Test: `src/tests/themeTokens.test.ts`, `src/tests/middleware.test.ts`

**Interfaces:**
- Consumes: `cn` from `src/components/ui.tsx`, `fetcher` from `src/lib/fetcher`.
- Produces: unchanged `NAV`, `TILES`, auth fetch, notification poll, sign-out, `AssistantPanel` mount, aria attributes, and role redirect.

- [ ] **Step 1: Replace `src/components/AppShell.tsx`**

Use exactly this file content. Every `NAV` entry, effect, handler, and aria attribute is byte-for-byte the same as the original; only `className` strings and one HTML comment changed.

```tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  FileText,
  Inbox,
  LayoutDashboard,
  Menu,
  Plug,
  ReceiptIndianRupee,
  Search,
  Settings,
  Target,
  UserRound,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import AssistantPanel from '@/components/AssistantPanel';
import { fetcher } from '@/lib/fetcher';

const NAV: Array<{ section: string; items: Array<{ href: string; label: string; icon: LucideIcon }> }> = [
  {
    section: 'Workspace',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/leads', label: 'Leads', icon: UsersRound },
      { href: '/followups', label: 'Follow-ups', icon: CalendarCheck },
      { href: '/meetings', label: 'Meetings', icon: CalendarDays },
      { href: '/customers', label: 'Customers', icon: UserRound },
      { href: '/bookings', label: 'Bookings', icon: Building2 },
    ],
  },
  {
    section: 'Inventory & Payments',
    items: [
      { href: '/projects', label: 'Projects & Units', icon: Building2 },
      { href: '/commissions', label: 'Commissions', icon: Wallet },
      { href: '/payouts', label: 'Payouts', icon: Wallet },
    ],
  },
  {
    section: 'Sales Performance',
    items: [
      { href: '/targets', label: 'Targets & Forecast', icon: Target },
      { href: '/collections', label: 'Collections', icon: ReceiptIndianRupee },
    ],
  },
  {
    section: 'Operations',
    items: [
      { href: '/reports', label: 'Reports', icon: BarChart3 },
      { href: '/documents', label: 'Documents', icon: FileText },
      { href: '/search', label: 'Search', icon: Search },
      { href: '/team', label: 'Team', icon: UsersRound },
      { href: '/incoming', label: 'Incoming receipts', icon: Inbox },
      { href: '/settings', label: 'Settings', icon: Settings },
      { href: '/integrations', label: 'Integrations', icon: Plug },
    ],
  },
];

type Me = { user: { id: string; name: string; email: string; role: string; title?: string | null } };

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetcher<Me>('/api/auth/me')
      .then((m) => setMe(m))
      .catch(() => router.replace('/login'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tick = () =>
      fetcher<{ total: number }>('/api/notifications?unread=true&pageSize=1')
        .then((d) => setUnread(d.total))
        .catch(() => {});
    tick();
    const t = setInterval(tick, 30000);
    // Refresh immediately after the notifications page marks items read.
    const onUpdated = () => tick();
    window.addEventListener('notifications:updated', onUpdated);
    return () => {
      clearInterval(t);
      window.removeEventListener('notifications:updated', onUpdated);
    };
  }, []);

  const role = me?.user?.role?.replace(/_/g, ' ') ?? '';

  const signOut = async () => {
    setSigningOut(true);
    try {
      // The route destroys the DB session and clears the cookie; a full
      // navigation then rebuilds the tree with no session.
      await fetcher('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear the client view regardless — the cookie is gone either way.
    }
    router.replace('/login');
    router.refresh();
  };

  const initials = (me?.user?.name ?? '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <div className="flex min-h-screen bg-canvas">
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-outline-variant bg-surface transition-transform duration-200 lg:static lg:mr-6 lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {/* Flat brand block. */}
        <div className="flex items-center gap-3 px-6 pb-2 pt-6">
          <div className="flex h-10 w-10 items-center justify-center rounded border border-primary-500 bg-primary-500 text-label-md font-semibold text-on-primary">
            SP
          </div>
          <div className="min-w-0">
            <p className="truncate text-body-lg font-medium leading-tight text-ink">SalesPoint</p>
            <p className="mt-1 text-label-sm uppercase text-outline">Real Estate CRM</p>
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5">
          {NAV.map((group) => (
            <div key={group.section}>
              <p className="section-label">{group.section}</p>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href + '/'));
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setSidebarOpen(false)}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center gap-3 rounded border border-transparent px-3 py-2 text-body-md font-medium transition-colors',
                          active
                            ? '!border-primary-200/60 bg-surface-container text-primary-200'
                            : 'text-ink-muted hover:bg-surface-container hover:text-ink',
                        )}
                      >
                        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded', active ? 'text-primary-200' : 'text-outline')}>
                          <Icon size={18} />
                        </span>
                        <span className="truncate">{item.label}</span>
                        {item.href === '/followups' && unread > 0 && (
                          <span className="ml-auto rounded-sm bg-primary-500 px-1.5 py-0.5 text-label-sm font-semibold text-on-primary">
                            {unread}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="px-5 pb-6">
          <div className="flex items-center gap-3 rounded border border-outline-variant bg-surface-container p-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-primary-500 text-label-md font-semibold text-on-primary">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-md font-medium text-ink">{me?.user?.name ?? 'Loading…'}</p>
              <p className="truncate text-label-sm capitalize text-outline">{role || '—'}</p>
            </div>
          </div>
          <button
            onClick={signOut}
            disabled={signingOut}
            className="btn-ghost mt-3 w-full !border-outline-variant"
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col px-4 pb-8 lg:px-6">
        <header className="sticky top-0 z-20 -mx-4 mb-6 flex h-16 items-center gap-3 border-b border-outline-variant bg-canvas/90 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
          <button
            className="btn-ghost !p-2 lg:hidden"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>

          <Link
            href="/search"
            className="flex min-w-0 max-w-md flex-1 items-center gap-3 rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-outline transition-colors hover:border-outline focus:border-primary-200 focus:outline-none"
          >
            <Search size={18} className="shrink-0" />
            <span className="truncate">Search leads, customers, units…</span>
          </Link>

          <span className="ml-auto" />

          <Link href="/notifications" className="btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            <Bell size={20} />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-sm border border-error bg-error-container px-1 text-label-sm text-error">
                {unread}
              </span>
            )}
          </Link>
          <Link href="/settings" className="btn-ghost !p-2" aria-label="Settings">
            <Settings size={20} />
          </Link>
        </header>

        <main className="flex-1">{children}</main>
      </div>

      <AssistantPanel />
    </div>
  );
}
```

- [ ] **Step 2: Replace `src/components/EasyShell.tsx`**

Use exactly this file content. `TILES`, effects, redirects, and aria attributes are unchanged.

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
  UserPlus,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';

const TILES: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: '/today', label: 'Today', icon: CalendarCheck },
  { href: '/new-lead', label: 'New Lead', icon: UserPlus },
  { href: '/my-leads', label: 'Leads', icon: UsersRound },
  { href: '/new-payment', label: 'Money', icon: IndianRupee },
];

type Me = { user: { id: string; name: string; email: string; role: string } };

export default function EasyShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetcher<Me>('/api/auth/me')
      .then((m) => {
        setMe(m);
        if (m.user.role !== 'TEAM_LEADER') router.replace('/');
      })
      .catch(() => router.replace('/login'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tick = () =>
      fetcher<{ total: number }>('/api/notifications?unread=true&pageSize=1')
        .then((d) => setUnread(d.total))
        .catch(() => {});
    tick();
    const t = setInterval(tick, 30000);
    // Refresh immediately after the notifications page marks items read.
    const onUpdated = () => tick();
    window.addEventListener('notifications:updated', onUpdated);
    return () => {
      clearInterval(t);
      window.removeEventListener('notifications:updated', onUpdated);
    };
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetcher('/api/auth/logout', { method: 'POST' });
    } catch {
      /* cookie is gone either way */
    }
    router.replace('/login');
    router.refresh();
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-outline-variant bg-surface px-4 py-3">
        <Link href="/home" className="flex h-11 w-11 items-center justify-center rounded border border-primary-500 bg-primary-500 text-label-md font-semibold text-on-primary">
          SP
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-headline-sm text-ink">Hi, {me?.user?.name ?? '…'}</p>
          <p className="text-label-sm uppercase text-outline">SalesPoint</p>
        </div>
        <Link href="/notifications" className="btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell size={20} />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-sm border border-error bg-error-container px-1 text-label-sm text-error">
              {unread}
            </span>
          )}
        </Link>
        <button onClick={signOut} disabled={signingOut} className="btn-ghost !p-2" aria-label="Sign out">
          <LogOut size={20} />
        </button>
      </header>

      <main className="flex-1 px-4 pb-28 pt-2">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-outline-variant bg-surface px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2">
        <ul className="grid grid-cols-4 gap-1">
          {TILES.map((t) => {
            const active = pathname === t.href || pathname.startsWith(t.href + '/');
            const Icon = t.icon;
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 flex-col items-center justify-center gap-1 rounded px-1 py-2 text-label-sm font-semibold transition-colors',
                    active ? 'border !border-primary-200/60 bg-surface-container text-primary-200' : 'border border-transparent text-outline',
                  )}
                >
                  <Icon size={22} />
                  <span className="truncate">{t.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
```

- [ ] **Step 3: Run the theme and middleware tests**

Run: `npm test -- src/tests/themeTokens.test.ts src/tests/middleware.test.ts`

Expected: PASS; the clay-literal check now passes for both shells.

---

### Task 4: Presentational support components

**Files:**
- Modify: `src/components/CollectionScheduleCard.tsx`
- Modify: `src/components/EntityPicker.tsx`
- Modify: `src/components/AssistantPanel.tsx`
- Modify: `src/components/LeadAiPanel.tsx`
- Modify: `src/lib/fetcher.tsx`
- Test: `src/tests/emailSender.test.ts`, `src/tests/paymentEmail.test.ts`, `src/tests/assistant.test.ts` (behavior guards)

**Interfaces:**
- Consumes: Dark Obsidian tokens from Task 1.
- Produces: unchanged props, fetch calls, state, and action behavior in all five files.

- [ ] **Step 1: Restyle `CollectionScheduleCard.tsx`**

Replace the status tone map at lines 20–25 with:

```tsx
const STATUS_TONE: Record<string, string> = {
  PENDING: 'border border-outline-variant bg-surface-container text-outline',
  PARTIAL: 'border border-primary-200/40 bg-[#2a1a45] text-primary-200',
  PAID: 'border border-success/40 bg-[#002113] text-success',
  WAIVED: 'border border-outline-variant bg-surface-high text-ink-muted',
};
```

Replace the preview `<pre>` at line 159 with:

```tsx
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-outline-variant bg-surface-low p-4 text-xs leading-relaxed text-ink-muted">
            {preview.text}
          </pre>
```

Replace the send-error `<p>` at lines 162–169 with:

```tsx
          {sendError && (
            <p role="alert" className="rounded border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-error">
              {sendError}
              <span className="mt-1 block text-xs font-normal">
                The schedule was saved so a retry will not create a duplicate.
              </span>
            </p>
          )}
```

Keep the PAID badge green after the tone map change. The old check compared against the removed `bg-emerald-100` token, so replace line 253 with a direct status check:

```tsx
                    <Badge tone={m.status === 'PAID' ? 'green' : 'gray'}>
                      {label(m.status)}
                    </Badge>
```

- [ ] **Step 2: Restyle `EntityPicker.tsx`**

Replace the listbox panel class at line 214:

```tsx
            className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded border border-outline-variant bg-surface p-2 shadow-pop animate-pop-in"
```

Replace the active option class at lines 242–245:

```tsx
                      className={cn(
                        'flex w-full items-center gap-3 rounded px-3 py-2.5 text-left transition-colors',
                        active ? 'bg-surface-container' : 'hover:bg-surface-container',
                      )}
```

- [ ] **Step 3: Restyle `AssistantPanel.tsx`**

Replace lines 73–77 with:

```tsx
        className={cn(
          'mt-2 rounded border border-outline-variant bg-surface-low px-4 py-3',
          outcome.ok ? 'text-primary-200' : 'border-error/40 bg-error-container text-error',
        )}
```

Replace line 91:

```tsx
    <div className="mt-2 rounded border border-outline-variant bg-surface p-4">
```

Replace line 106:

```tsx
        <p className="mt-2 flex items-start gap-2 rounded border border-outline-variant bg-surface-container px-3 py-2 text-body-sm text-ink">
```

Replace lines 289, 293, 301, 303, 338, 350, 365–368 with:

```tsx
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded bg-primary-500 text-on-primary shadow-pop transition-transform hover:scale-105 active:scale-95"
```

```tsx
            <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-sm border border-error bg-error-container px-1.5 text-label-sm font-semibold text-error">
```

```tsx
        <div className="fixed bottom-6 right-6 z-50 flex h-[min(80vh,640px)] w-[min(92vw,400px)] flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface shadow-pop animate-pop-in">
          <div className="flex items-center gap-2.5 border-b border-outline-variant px-4 py-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded bg-primary-500 text-on-primary">
```

```tsx
              <div className="rounded border border-outline-variant bg-surface-container px-4 py-3 text-body-sm text-ink">
```

```tsx
                    className="block w-full rounded border border-outline-variant bg-surface-container px-3.5 py-2.5 text-left text-xs font-semibold text-ink transition-colors hover:bg-surface-high"
```

```tsx
                    className={cn(
                      'max-w-[88%] whitespace-pre-wrap rounded px-3.5 py-2.5 text-body-md shadow-pop',
                      isUser
                        ? 'bg-primary-500 text-on-primary'
                        : 'border border-outline-variant bg-surface-container text-ink',
                    )}
```

- [ ] **Step 4: Restyle `LeadAiPanel.tsx`**

Replace line 120 with:

```tsx
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded border border-outline-variant bg-surface-low"
```

Replace line 158 with:

```tsx
        <p role="alert" className="mt-4 rounded border border-error/40 bg-error-container px-4 py-3 text-body-md text-error">
```

- [ ] **Step 5: Make `ApiErrorView` tokens explicit**

Replace `src/lib/fetcher.tsx` line 28 with:

```tsx
    <div className="flex flex-col items-center gap-2 rounded border border-error/40 bg-error-container px-4 py-6 text-center">
```

Line 29 (`text-red-700`) already resolves to `#ffb4ab` via Task 1; leave it unchanged.

- [ ] **Step 6: Run behavior tests**

Run: `npm test -- src/tests/emailSender.test.ts src/tests/paymentEmail.test.ts src/tests/assistant.test.ts`

Expected: PASS — these files guard the email/payload and assistant behavior that must not change.

---

### Task 5: Dashboard chart theme

**Files:**
- Modify: `src/app/(app)/dashboard-client.tsx`
- Test: `src/tests/dashboardClientImports.test.ts`

**Interfaces:**
- Consumes: `Card`, `Stat`, `useApi('/api/dashboard', { refresh: 60000 })` from existing code.
- Produces: same stat order, same data keys, same zero-filter behavior, same API call, dark chart styling only.

- [ ] **Step 1: Replace the chart color constants**

Replace lines 44–49 with:

```tsx
const STATUS_COLORS: Record<string, string> = {
  primary: '#7c3aed',
  secondary: '#38bdf8',
  accent: '#d2bbff',
  red: '#ffb4ab',
};
```

- [ ] **Step 2: Restyle the Recharts axes and series**

Replace lines 211–224 with:

```tsx
                  <XAxis dataKey="month" stroke="#958da1" tick={{ fill: '#ccc3d8', fontSize: 10 }} />
                  <YAxis stroke="#958da1" strokeDasharray="3 3" tick={{ fill: '#ccc3d8', fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{ background: '#121318', border: '1px solid #4a4455', borderRadius: 4, color: '#e3e1e9' }}
                    labelStyle={{ color: '#e3e1e9' }}
                  />
                  <Legend wrapperStyle={{ color: '#ccc3d8', fontSize: 10 }} />
                  <Area
                    type="monotone"
                    dataKey="collected"
                    stroke="#7c3aed"
                    fill="rgba(124,58,237,0.25)"
                    activeDot={{ r: 8 }}
                  />
                  <Line type="monotone" dataKey="leads" stroke="#38bdf8" activeDot={{ r: 8 }} dot={false} />
                  <Line type="monotone" dataKey="bookings" stroke="#10b981" activeDot={{ r: 8 }} dot={false} />
                  <Line type="monotone" dataKey="saleValue" stroke="#d2bbff" activeDot={{ r: 8 }} dot={false} />
```

Replace the pie tooltip/legend at lines 195–196 with:

```tsx
                  <Tooltip contentStyle={{ background: '#121318', border: '1px solid #4a4455', borderRadius: 4, color: '#e3e1e9' }} />
                  <Legend wrapperStyle={{ color: '#ccc3d8', fontSize: 10 }} />
```

Replace the loading spinner class at line 57:

```tsx
        <Spinner className="h-6 w-6 text-primary-200" />
```

- [ ] **Step 3: Verify**

Run: `npm test -- src/tests/dashboardClientImports.test.ts`

Expected: PASS. The dashboard still exports/renders the same primitives and stat order.

---

### Task 6: Remaining hard-coded light surfaces

**Files:**
- Modify: `src/app/(app)/incoming/page.tsx`
- Modify: `src/app/(app)/settings/keys/page.tsx`
- Modify: `src/app/(app)/integrations/page.tsx`
- Modify: `src/app/receipts/[paymentId]/page.tsx`
- Modify: `src/components/PrintButton.tsx`
- Modify: `src/app/login/LoginForm.tsx`
- Modify: `src/app/signup/SignupForm.tsx`
- Test: `src/tests/teamPage.test.ts`, `src/tests/newLeadForm.test.ts`

**Interfaces:**
- Consumes: Task 1 tokens.
- Produces: identical fetch calls, mutation handlers, validation, print layout, auth calls, and copy.

- [ ] **Step 1: Fix `incoming/page.tsx`**

Replace line 188–190 with:

```tsx
        active ? 'bg-primary-600 text-white' : 'bg-surface-container text-ink-muted hover:bg-surface-high'
```

Replace every `border-black/5` in this file with `border-outline-variant` (lines 133, 216, 263, 270). The `bg-accent-50/50` note row already maps to a dark surface via Task 1; leave it.

- [ ] **Step 2: Fix the remaining light panels**

In `src/app/(app)/settings/keys/page.tsx`, replace line 307:

```tsx
        className="w-full rounded border border-outline-variant bg-surface-low px-3 py-2 font-mono text-xs text-ink focus:border-primary-200 focus:outline-none"
```

In `src/app/(app)/integrations/page.tsx`, replace line 174:

```tsx
    <div className="mt-4 rounded border border-outline-variant bg-surface p-3">
```

- [ ] **Step 3: Keep the printable receipt readable**

The receipt is deliberately white stationery; do not darken it. Replace the remapped neutral utility classes in `src/app/receipts/[paymentId]/page.tsx` with explicit print-safe hex values:

- `text-neutral-600` → `text-[#565377]` (5 occurrences)
- `text-neutral-500` → `text-[#63607e]` (6 occurrences)
- `text-neutral-700` → `text-[#33304d]` (1 occurrence)
- `border-neutral-300` → `border-[#d4d4d4]` (1 occurrence)
- `border-neutral-200` → `border-[#d4d4d4]` (1 occurrence)
- `border-neutral-400` → `border-[#b8b8b8]` (1 occurrence)

In `src/components/PrintButton.tsx`, replace line 17 with:

```tsx
      <p className="mt-2 text-xs text-[#565377]">
```

Leave `bg-[#111]` and `print:hidden` untouched.

- [ ] **Step 4: Align auth screens**

In `src/app/login/LoginForm.tsx`, replace line 47 with:

```tsx
        <div className="flex h-20 w-20 items-center justify-center rounded border border-primary-500 bg-primary-500 text-metric-display font-semibold text-on-primary">
```

Replace line 63 with:

```tsx
            <p className="mt-5 rounded border border-outline-variant bg-surface-container px-4 py-3 text-body-sm text-primary-200">
```

In `src/app/signup/SignupForm.tsx`, replace line 57 with:

```tsx
        <div className="flex h-12 w-12 items-center justify-center rounded border border-secondary bg-secondary text-lg font-semibold text-on-secondary">SP</div>
```

`src/app/signup/page.tsx` uses `bg-primary-900`, which now resolves to `#090a0f`; no edit needed.

- [ ] **Step 5: Run nearby behavior tests**

Run: `npm test -- src/tests/teamPage.test.ts src/tests/newLeadForm.test.ts`

Expected: PASS — no form or team behavior changed.

---

### Task 7: Verification gate

**Files:** none (verification only).

**Interfaces:**
- Consumes: all changes from Tasks 1–6.
- Produces: evidence for completion; no code change.

- [ ] **Step 1: Run static checks sequentially**

Run one command at a time, in this order:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: no new lint errors, zero TypeScript errors, all tests pass (including `themeTokens.test.ts`), and a successful production build. If `npm run build` is run, do not run typecheck concurrently; clear `.next` and restart `npm run dev` only if the local dev server becomes corrupt.

- [ ] **Step 2: Static route review**

Confirm all 35 route entry points still exist and still import the same data hooks:

```bash
find src/app -name page.tsx | sort | wc -l
git diff --stat -- src/app src/components src/lib/fetcher.tsx tailwind.config.ts src/app/globals.css
```

Expected: 35 page files; the diff touches only presentation files listed in Tasks 1–6. Verify no route file was deleted and no API/service/schema file appears in the diff.

- [ ] **Step 3: Visual review checklist**

With the operator's authenticated session (never `AUTH_DEMO_MODE`), load the app and check:

- canvas `#090a0f`, surfaces `#121318`/`#1e1f25`, 1px `#4a4455` containment lines;
- no two-direction clay shadows, no inset wells, no pastel clay fills, no pill buttons/chips;
- Geist headings and JetBrains Mono body/labels;
- violet primary actions, cyan secondary, emerald success, red errors;
- dashboard/list/detail/form/money/auth/mobile patterns consistent;
- 375px, 768px, and 1440px widths have no clipped text or new horizontal scroll;
- zero new console errors and zero new non-2xx requests.

- [ ] **Step 4: Report accurately**

State explicitly which routes were checked in the browser and which were only reviewed statically. If no authenticated session was available, say so; do not claim browser verification.

## Self-Review

- Spec coverage: token layer (Task 1), both shells (Task 3), primitives and support components (Tasks 2, 4), all route groups via token remap plus explicit dashboard/money/auth/receipt/incoming fixes (Tasks 5, 6), verification (Task 7). Data flow, role gates, and calculations are untouched by construction.
- Placeholder scan: no TBD/TODO, every code step contains exact code or exact replacements.
- Type consistency: exported primitive names and props are unchanged; `cn`, `fetcher`, `useApi`, `NAV`, `TILES`, and chart data keys are unchanged.
- Known shortcut: legacy Tailwind class names (`shadow-clay*`, `chip-clay`, `clay-deep`) are retained as aliases that render 1px containment lines. This avoids touching hundreds of call sites; rename them only if a future task also updates every page.

No commits are included, per the approved design's scope constraint.
