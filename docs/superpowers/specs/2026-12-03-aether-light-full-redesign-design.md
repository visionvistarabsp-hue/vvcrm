# SalesPoint CRM — Aether Light Full Redesign

**Date:** 2026-12-03  
**Status:** Approved in conversation (pending written-spec review)  
**Scope:** Full redesign + implementation across all 35 routes

## Context

SalesPoint CRM is a Next.js 15 / React 19 / TypeScript real-estate sales CRM (Drizzle + Neon, R2/local docs, optional Resend/SMTP). It has 35 pages, 95 API routes, 43 DB tables, and 2 roles: `ADMIN` and scoped `TEAM_LEADER`. Core flow: Lead → follow-up/meeting/site visit → customer → booking → collections/receipts → commissions/payouts. Supporting modules include projects/units inventory, targets/forecast, reports, documents, notifications, team, incoming webhooks, settings/integrations, audit/automation, and AI brief hooks.

The app has two UI surfaces: desktop CRM `(app)` and mobile-first simple UI `(easy)` (`/home`, `/today`, `/my-leads`, `/new-lead`, `/new-payment`), plus login/signup/print receipt. Current UI code is mixed: Obsidian tokens in `tailwind.config.ts`, light enterprise CSS vars in `globals.css`, and legacy clay/obsidian classes in components/pages. The worktree is already dirty; redesign work must avoid reverting unrelated changes.

## Goals

- Deliver a premium, responsive, accessible UI/UX across all 35 routes.
- Keep SalesPoint brand identity (`SP`, SalesPoint, Real Estate CRM), existing IA/routes/features/data terms, and role behavior.
- Establish a coherent Aether Light design system and reusable primitives.
- Use Stitch MCP to generate design-system/reference screens before/alongside implementation.

## Non-Goals

- No feature additions, route changes, API contract changes, DB/schema changes, or permission model changes.
- No Loans/Expenses module.
- No unrelated refactor/cleanup outside redesign scope.

## Approved Direction: Aether Light

Premium enterprise light theme: warm off-white canvas, crisp white surfaces, deep plum-violet primary, graphite text, subtle borders and soft shadows. Data-dense, trustworthy, responsive.

### Design Tokens

| Token | Value | Use |
|---|---:|---|
| `--canvas` | `#F6F7FB` | App background |
| `--surface` | `#FFFFFF` | Cards, shells |
| `--surface-muted` | `#F1F4F9` | Muted panels, hovers |
| `--border` | `#E6EAF2` | Dividers, card/input borders |
| `--ink` | `#182132` | Primary text |
| `--ink-muted` | `#5D6B82` | Secondary text |
| `--ink-faint` | `#8A96A8` | Tertiary/meta |
| `--primary` | `#6D4AFF` | Primary actions, active nav |
| `--primary-hover` | `#5837D8` | Primary hover/pressed |
| `--primary-tint` | `#EEE9FF` | Active/selected tint |
| `--primary-deep` | `#2E1A72` | Strong brand accent |
| `--success` | `#1F9D61` | Positive/success |
| `--warning` | `#D97706` | Warning/overdue caution |
| `--danger` | `#E24B5A` | Destructive/error |
| `--info` | `#2F7DF6` | Informational |

**Typography:** Manrope for UI/headings, Inter fallback; tabular numerals for money/dates/KPIs. Scale 12/13/14/16/20/24/32.  
**Shape/Depth:** 12px cards, 10px inputs/buttons, pill chips. Subtle border + soft shadow (`sm/md`), no clay directional shadows.  
**Motion:** 150–200ms ease-out; respect `prefers-reduced-motion`.  
**Accessibility:** 4.5:1 text contrast, 2px primary focus ring, color never sole status signal, 44px mobile touch targets, keyboard/focus-visible support.

## Information Architecture (unchanged)

### Desktop `(app)`
- **Workspace:** `/`, `/leads`, `/followups`, `/meetings`, `/customers`, `/bookings`
- **Inventory & Payments:** `/projects`, `/commissions`, `/payouts`
- **Sales Performance:** `/targets`, `/collections`
- **Operations:** `/reports`, `/documents`, `/search`, `/team`, `/incoming`, `/settings`, `/integrations`
- **Detail/New routes:** `/leads/new`, `/leads/[id]`, `/followups/new`, `/meetings/new`, `/customers/[id]`, `/bookings/new`, `/bookings/[id]`, `/settings/keys`

### Mobile simple `(easy)`
- `/home`, `/today`, `/my-leads`, `/new-lead`, `/new-payment` (behind `SIMPLE_UI_ENABLED`, `TEAM_LEADER` role gate)

### Auth/Print
- `/login`, `/signup`, `/receipts/[paymentId]`

## Shell Design

### Desktop AppShell
- 260px sidebar, collapsible to 72px; white surface, right border. Brand block with SP mark.
- Active nav: `#EEE9FF` bg, primary icon/text, 3px left indicator. Hover: muted surface.
- Sticky topbar: mobile menu, breadcrumb/title, global search, notifications with unread count, user avatar + role chip, sign out.
- Responsive: `>=1280` full sidebar; `768-1279` collapsed/drawer; `<768` drawer + stacked content.

### EasyShell
- Compact top bar: brand/greeting/notifications/signout. Bottom nav 4 primary actions/tabs with active indicator. Thumb-first spacing, 44px+ targets.

### Auth
- Centered premium card on calm canvas, SP brand, clear form/error states, responsive mobile/desktop.

## Component System

Refactor `src/components/ui.tsx` and `src/app/globals.css` into Aether Light primitives:

- **Card/CardHeader/CardBody**: white, border, soft shadow, consistent padding.
- **Button**: primary/secondary/ghost/danger/outline; loading/disabled/icon states.
- **Field/Input/Textarea/Select**: labels, hints, errors, focus ring, disabled/read-only.
- **Table/Pagination**: clean separators, hover, tabular numeric alignment, horizontal scroll fallback.
- **Badge/StatusBadge**: pill, text+icon/dot; status maps for leads/bookings/payments/visits.
- **Stat**: KPI label/value/delta/icon/tone.
- **Dialog/Drawer patterns**: overlay, focus trap, mobile-friendly sizing.
- **PageHeader/EmptyState/Spinner/ApiErrorView**: consistent layout/feedback.
- **Charts**: Recharts themed to Aether palette with subtle grid/tooltip.

## Page Patterns

- **List pages:** PageHeader + CTA, filters/search, table/cards, pagination, bulk actions where existing, empty/loading/error states.
- **Detail pages:** breadcrumb/status/owner/actions header, 2-col desktop / stacked mobile, timeline/activity, related cards/tabs.
- **Form pages:** sectioned cards, validation, clear primary/cancel actions, mobile-safe action placement.
- **Reports/dashboard:** KPI grid, chart cards, tables, filters; tabular money/dates.
- **Easy pages:** big tap targets, card rows, no dense tables, quick actions.

## Stitch MCP Usage

After spec approval and before/during implementation:
1. Create/select Stitch project for SalesPoint redesign.
2. Create Aether Light design system in Stitch (tokens/typography/shape).
3. Generate key reference screens: Dashboard, Leads, Lead Detail, Follow-ups, Collections, Booking Detail, Mobile Home, Login.
4. Use generated references to guide implementation; adapt to all 35 routes while preserving existing behavior.

## Implementation Architecture

- **Phase 1 - Foundation:** tokens in `globals.css`, map/normalize `tailwind.config.ts`, font setup in app layout, base element styles.
- **Phase 2 - Primitives:** refactor `ui.tsx` and shared components (`AppShell`, `EasyShell`, dialogs/cards common patterns).
- **Phase 3 - Route rollout:** apply new system across all 35 routes, prioritizing shells/key screens then remaining pages.
- **Phase 4 - Stitch + polish:** generate Stitch references, align visual details, responsive/a11y pass.
- **Phase 5 - Verification:** lint/typecheck/tests/manual smoke.

## Behavior Preservation

- Keep route paths, nav IA, API calls, form handlers, validation, role gates, and data semantics unchanged.
- Preserve `SIMPLE_UI_ENABLED` and role-based easy layout redirect behavior.
- Preserve loading/error/empty behavior; improve presentation only.
- Avoid touching unrelated dirty files.

## Error Handling

- Keep `ApiErrorView` and existing error surfaces; style consistently.
- Preserve inline form/server validation messages.
- No silent failure on user actions; loading/disabled states during mutations.

## Testing & Verification

- Run: `npm run lint`, `npm run typecheck`, `npm test` (if environment supports).
- Manual smoke: login/signup, dashboard, leads list/detail/create/actions, followups/meetings, customers/bookings, collections/payments/receipt, projects/commissions/payouts/targets/reports, docs/search/team/incoming/settings/integrations/notifications, easy mobile routes.
- Responsive checks: 390px, 768px, 1024px, 1440px.
- A11y spot checks: keyboard nav, focus visible, contrast, semantic labels/status text.

## Risks

- Worktree is already dirty; large UI diff can conflict with in-progress changes.
- Mixed legacy class names may cause inconsistent visuals until rollout completes; mitigate by mapping legacy tokens/classes in foundation.
- Full 35-route rollout is large; mitigate by primitive-first approach and frequent lint/typecheck.

## Acceptance Criteria

- All 35 routes render with coherent Aether Light premium UI.
- Desktop and mobile layouts are responsive and usable.
- Brand/IA/routes/features/roles preserved.
- Lint/typecheck pass, or failures are documented with cause.
- Stitch design system/reference screens created and used as visual guide.
