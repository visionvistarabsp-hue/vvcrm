# Aether Light Full Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign and implement a premium, responsive Aether Light UI across all 35 SalesPoint CRM routes while preserving behavior, IA, and APIs.

**Architecture:** UI-only refactor. Establish Aether Light tokens and shared primitives first, then restyle desktop/mobile shells, then roll the system across all routes in batches. Use Stitch MCP to generate a design system and key reference screens as visual guidance; code remains source of truth.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS 3, existing `src/components/ui.tsx` primitives, Lucide icons, Recharts, Stitch MCP.

## Global Constraints

- Keep SalesPoint brand (`SP`, SalesPoint, Real Estate CRM), existing routes/IA/features/data terms, and role behavior (`ADMIN`, `TEAM_LEADER`).
- No API contract, DB/schema, auth/permission, or business-logic changes.
- No new modules; no Loans/Expenses feature.
- Worktree is dirty; do not revert unrelated changes. Limit edits to redesign scope.
- Aether Light tokens: canvas `#F6F7FB`, surface `#FFFFFF`, muted `#F1F4F9`, border `#E6EAF2`, ink `#182132/#5D6B82/#8A96A8`, primary `#6D4AFF/#5837D8/#EEE9FF/#2E1A72`, success `#1F9D61`, warning `#D97706`, danger `#E24B5A`, info `#2F7DF6`.
- Typography: Manrope UI/headings, Inter fallback, tabular numerals for money/dates/KPIs.
- A11y: 4.5:1 contrast, 2px primary focus ring, color not sole status signal, 44px mobile touch targets, respect `prefers-reduced-motion`.
- Preserve `SIMPLE_UI_ENABLED` easy UI gate and existing data fetching/mutation behavior.

---

### Task 1: Capture Baseline and Stitch Design References

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-aether-light-full-redesign-design.md` (only if Stitch IDs/notes need recording)
- Create: `docs/superpowers/plans/artifacts/2026-12-03-stitch-notes.md`

**Interfaces:**
- Consumes: approved spec, Stitch MCP tools.
- Produces: Stitch project/design system/reference screen IDs for implementation alignment.

- [ ] **Step 1: Record baseline status**
  Run: `git status --short`
  Expected: existing dirty worktree listed; no redesign files yet beyond spec/plan.

- [ ] **Step 2: Run baseline checks**
  Run: `npm run lint`
  Expected: capture pass/fail baseline; do not fix unrelated failures.
  Run: `npm run typecheck`
  Expected: capture pass/fail baseline.

- [ ] **Step 3: Create Stitch project/design system**
  Use Stitch MCP: `stitch_create_project` (title "SalesPoint Aether Light Redesign"), then `stitch_create_design_system` with Aether Light theme (Manrope/Inter feel approximated by available fonts, LIGHT mode, custom primary `#6D4AFF`, neutral roundness). Record IDs.

- [ ] **Step 4: Generate key Stitch reference screens**
  Use Stitch MCP `stitch_generate_screen_from_text` for: Dashboard, Leads, Lead Detail, Follow-ups, Collections, Booking Detail, Mobile Home, Login. Include Indian real-estate sample data, 1440 desktop / 390 mobile.

- [ ] **Step 5: Save Stitch artifact notes**
  Write `docs/superpowers/plans/artifacts/2026-12-03-stitch-notes.md` with project ID, design system ID, screen IDs/names, and any deviations from code constraints.

- [ ] **Step 6: Commit plan artifacts only if requested**
  Do not commit unrelated dirty files. If committing: `git add docs/superpowers/plans/artifacts/2026-12-03-stitch-notes.md && git commit -m "docs: add Stitch redesign references"`

### Task 2: Design Token Foundation

**Files:**
- Modify: `tailwind.config.ts`
- Modify: `src/app/globals.css`
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Consumes: existing Tailwind class usage across routes.
- Produces: Aether Light CSS vars/Tailwind tokens; legacy class names (`card`, `btn-*`, `input`, `chip`, `shadow-clay*` etc.) mapped to new safe styles to avoid broken UI during rollout.

- [ ] **Step 1: Add failing/guard style expectation via quick grep checklist**
  Run: `rg -n "clay|obsidian|#090a0f|#121318" src/app/globals.css tailwind.config.ts`
  Expected: legacy dark/clay tokens found.

- [ ] **Step 2: Implement Aether Light tokens in `globals.css`**
  Replace root vars with Aether Light palette, fonts, shadows, radii, focus ring. Keep base element styles and reduced-motion. Map legacy utility/component classes to new look (no clay directional shadow).

- [ ] **Step 3: Align `tailwind.config.ts`**
  Update color/font/shadow/radius tokens to Aether Light while preserving legacy keys used by existing code (`primary`, `surface`, `ink`, `clay`, `shadow-clay*`, `bg-error-container`, etc.) with compatible values.

- [ ] **Step 4: Ensure font loading**
  In `layout.tsx`, load Manrope (and Inter fallback if needed) via `next/font/google` or existing strategy; apply class/body font variables.

- [ ] **Step 5: Verify**
  Run: `npm run typecheck`
  Expected: PASS.
  Run: `npm run lint -- --file src/app/globals.css` is not applicable; run `npm run lint`.
  Expected: no new lint errors from touched files.

- [ ] **Step 6: Commit**
  `git add tailwind.config.ts src/app/globals.css src/app/layout.tsx && git commit -m "feat(ui): add Aether Light design tokens"`

### Task 3: Core UI Primitives

**Files:**
- Modify: `src/components/ui.tsx`
- Test/Check: existing pages compile against primitive API.

**Interfaces:**
- Consumes: current primitive props/usages (`Button`, `Card`, `Field`, `Input`, `Select`, `Textarea`, `Badge`, `StatusBadge`, `Table`, `PageHeader`, `EmptyState`, `Dialog`, `Spinner`, `Stat`, `Pagination`, `Menu`).
- Produces: same component APIs with Aether Light styling, better a11y/responsive defaults.

- [ ] **Step 1: Audit primitive usage**
  Run: `rg -n "from '@/components/ui'" src/app src/components | wc -l && rg -n "Button|CardHeader|Table|Dialog|StatusBadge|Stat" src/components/ui.tsx`
  Expected: usage map; identify required exports.

- [ ] **Step 2: Refactor primitives**
  Update classes for Aether Light: white surfaces, subtle borders/shadows, plum primary, clear focus/disabled/loading states. Keep prop names/backward compatibility. Add `CardHeader/CardBody` support as currently used.

- [ ] **Step 3: Status/chip mapping**
  Ensure `StatusBadge`/tones cover lead, booking, payment, visit, doc, commission, payout statuses with text labels and accessible contrast.

- [ ] **Step 4: Dialog/Menu/Table responsiveness**
  Dialog max-height/scroll on mobile; table wrapper horizontal scroll; Menu keyboard/click behavior preserved.

- [ ] **Step 5: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 6: Commit**
  `git add src/components/ui.tsx && git commit -m "feat(ui): restyle core primitives for Aether Light"`

### Task 4: App Shells and Shared Chrome

**Files:**
- Modify: `src/components/AppShell.tsx`
- Modify: `src/components/EasyShell.tsx`
- Modify: `src/app/(app)/layout.tsx` (if needed)
- Modify: `src/app/(easy)/layout.tsx` (if needed)

**Interfaces:**
- Consumes: existing nav config, auth/me fetch, notifications unread polling, signout behavior.
- Produces: premium responsive desktop/mobile shells with unchanged navigation and behavior.

- [ ] **Step 1: Refactor AppShell**
  Implement 260px/72px sidebar, active indicator/tint, sticky topbar, search/notification/user/role chip styling, mobile drawer behavior, 44px targets.

- [ ] **Step 2: Refactor EasyShell**
  Update top bar and bottom nav to Aether Light; preserve routes and unread refresh event behavior.

- [ ] **Step 3: Verify layout guards unchanged**
  Confirm `(easy)/layout.tsx` still checks `SIMPLE_UI_ENABLED` and `TEAM_LEADER`.

- [ ] **Step 4: Verify**
  Run: `npm run typecheck && npm run lint`
  Expected: PASS or only pre-existing unrelated issues.

- [ ] **Step 5: Commit**
  `git add src/components/AppShell.tsx src/components/EasyShell.tsx src/app/(app)/layout.tsx src/app/(easy)/layout.tsx && git commit -m "feat(ui): redesign app and easy shells"`

### Task 5: Auth and Receipt Routes

**Files:**
- Modify: `src/app/login/page.tsx`
- Modify: `src/app/login/LoginForm.tsx`
- Modify: `src/app/signup/page.tsx`
- Modify: `src/app/signup/SignupForm.tsx` (if present)
- Modify: `src/app/receipts/[paymentId]/page.tsx`
- Modify: `src/components/PrintButton.tsx` (if styling needed)

**Interfaces:**
- Consumes: existing auth actions/endpoints, receipt data rendering.
- Produces: premium responsive auth/print screens; same submit/redirect behavior.

- [ ] **Step 1: Redesign login/signup**
  Centered card on canvas, SP brand, clear fields/errors/loading, mobile friendly. Keep role selector/login behavior and links.

- [ ] **Step 2: Redesign receipt**
  Clean printable light layout, clear money/date formatting, print action.

- [ ] **Step 3: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 4: Commit**
  `git add src/app/login src/app/signup src/app/receipts src/components/PrintButton.tsx && git commit -m "feat(ui): redesign auth and receipt screens"`

### Task 6: Dashboard and Reports

**Files:**
- Modify: `src/app/(app)/page.tsx`
- Modify: `src/app/(app)/dashboard-client.tsx`
- Modify: `src/app/(app)/reports/page.tsx`
- Modify: `src/app/(app)/targets/page.tsx`

**Interfaces:**
- Consumes: existing dashboard/report/target APIs and chart data.
- Produces: premium KPI/chart/filter layouts with Aether palette and responsive grids.

- [ ] **Step 1: Dashboard layout**
  Redesign KPI grid, trend/status charts, focus/activity lists; retheme Recharts colors/tooltips/grid.

- [ ] **Step 2: Reports/Targets**
  Apply consistent filters, stat cards, charts/tables, empty/loading states.

- [ ] **Step 3: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 4: Commit**
  `git add src/app/(app)/page.tsx src/app/(app)/dashboard-client.tsx src/app/(app)/reports/page.tsx src/app/(app)/targets/page.tsx && git commit -m "feat(ui): redesign dashboard reports targets"`

### Task 7: Leads and Follow-ups

**Files:**
- Modify: `src/app/(app)/leads/page.tsx`
- Modify: `src/app/(app)/leads/new/page.tsx`
- Modify: `src/app/(app)/leads/[id]/page.tsx`
- Modify: `src/app/(app)/followups/page.tsx`
- Modify: `src/app/(app)/followups/new/page.tsx`
- Modify related lead components as needed: `src/components/LeadActionsDialog.tsx`, `src/components/LeadAiPanel.tsx`, `src/components/LeadOperations.tsx`

**Interfaces:**
- Consumes: lead/follow-up APIs, dialogs/actions, AI panel behavior.
- Produces: premium pipeline/detail/follow-up UX, preserved actions and data flow.

- [ ] **Step 1: Leads list/new**
  Restyle filters/table/bulk actions/forms; keep query params, exports, dialogs.

- [ ] **Step 2: Lead detail**
  2-col responsive layout: profile/status/owner/timeline left/main, AI/duplicate/quick actions right rail; preserve action handlers.

- [ ] **Step 3: Follow-ups**
  Tabs/lists/cards with clear overdue/upcoming/completed states and action buttons.

- [ ] **Step 4: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/app/(app)/leads src/app/(app)/followups src/components/LeadActionsDialog.tsx src/components/LeadAiPanel.tsx src/components/LeadOperations.tsx && git commit -m "feat(ui): redesign leads and followups"`

### Task 8: Meetings, Customers, Bookings

**Files:**
- Modify: `src/app/(app)/meetings/page.tsx`
- Modify: `src/app/(app)/meetings/new/page.tsx`
- Modify: `src/app/(app)/customers/page.tsx`
- Modify: `src/app/(app)/customers/[id]/page.tsx`
- Modify: `src/app/(app)/bookings/page.tsx`
- Modify: `src/app/(app)/bookings/new/page.tsx`
- Modify: `src/app/(app)/bookings/[id]/page.tsx`

**Interfaces:**
- Consumes: existing meeting/customer/booking APIs and forms.
- Produces: consistent premium CRUD/list/detail screens with preserved workflows.

- [ ] **Step 1: Meetings/customers**
  Apply list/detail/form patterns; keep dialogs, pickers, timeline/actions.

- [ ] **Step 2: Bookings**
  Restyle list/new/detail, payment progress, tabs/sections, action buttons; preserve booking logic.

- [ ] **Step 3: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 4: Commit**
  `git add src/app/(app)/meetings src/app/(app)/customers src/app/(app)/bookings && git commit -m "feat(ui): redesign meetings customers bookings"`

### Task 9: Inventory, Money, Sales Ops

**Files:**
- Modify: `src/app/(app)/projects/page.tsx`
- Modify: `src/app/(app)/collections/page.tsx`
- Modify: `src/app/(app)/commissions/page.tsx`
- Modify: `src/app/(app)/payouts/page.tsx`
- Modify: `src/components/CollectionScheduleCard.tsx` and other money-related components as needed.

**Interfaces:**
- Consumes: inventory/collection/commission/payout APIs.
- Produces: clear money/inventory UI with strong tabular readability and status semantics.

- [ ] **Step 1: Projects/Collections**
  Redesign inventory tables/cards and collections ageing/schedule/payment flows.

- [ ] **Step 2: Commissions/Payouts**
  Redesign rule/ledger/batch tables and action states.

- [ ] **Step 3: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 4: Commit**
  `git add src/app/(app)/projects src/app/(app)/collections src/app/(app)/commissions src/app/(app)/payouts src/components/CollectionScheduleCard.tsx && git commit -m "feat(ui): redesign inventory and money modules"`

### Task 10: Operations, Settings, Integrations, Easy Mobile

**Files:**
- Modify: `src/app/(app)/documents/page.tsx`
- Modify: `src/app/(app)/search/page.tsx`
- Modify: `src/app/(app)/team/page.tsx`
- Modify: `src/app/(app)/incoming/page.tsx`
- Modify: `src/app/(app)/notifications/page.tsx`
- Modify: `src/app/(app)/settings/page.tsx`
- Modify: `src/app/(app)/settings/keys/page.tsx`
- Modify: `src/app/(app)/integrations/page.tsx`
- Modify: `src/app/(easy)/home/page.tsx`
- Modify: `src/app/(easy)/today/page.tsx`
- Modify: `src/app/(easy)/my-leads/page.tsx`
- Modify: `src/app/(easy)/new-lead/page.tsx`
- Modify: `src/app/(easy)/new-payment/page.tsx`

**Interfaces:**
- Consumes: existing operational/easy APIs.
- Produces: all remaining routes styled consistently; mobile easy flows premium and thumb-friendly.

- [ ] **Step 1: Operations/settings/integrations**
  Apply shared patterns, clean forms/tables/cards, readable statuses and empty states.

- [ ] **Step 2: Easy routes**
  Big tap targets, clear cards/lists/forms, bottom nav spacing, no dense tables.

- [ ] **Step 3: Verify**
  Run: `npm run typecheck`
  Expected: PASS.

- [ ] **Step 4: Commit**
  `git add src/app/(app)/documents src/app/(app)/search src/app/(app)/team src/app/(app)/incoming src/app/(app)/notifications src/app/(app)/settings src/app/(app)/integrations src/app/(easy) && git commit -m "feat(ui): redesign operations and easy mobile routes"`

### Task 11: Responsive/A11y Polish and Final Verification

**Files:**
- Modify: any files touched above for polish only
- Modify: `docs/superpowers/plans/artifacts/2026-12-03-stitch-notes.md` (final notes)

**Interfaces:**
- Consumes: completed redesigned routes.
- Produces: polished, verified redesign ready for review.

- [ ] **Step 1: Responsive pass**
  Check 390/768/1024/1440 layouts for nav, tables, dialogs, forms, charts.

- [ ] **Step 2: A11y pass**
  Verify focus-visible, labels, contrast-sensitive statuses, keyboard menu/dialog behavior, reduced motion.

- [ ] **Step 3: Run checks**
  Run: `npm run lint`
  Expected: PASS, or document pre-existing unrelated failures.
  Run: `npm run typecheck`
  Expected: PASS.
  Run: `npm test`
  Expected: PASS, or document environment-related failures.

- [ ] **Step 4: Manual smoke checklist**
  Smoke key flows: login, dashboard, lead create/edit/action, follow-up, booking, collection/payment/receipt, easy home/today/new lead/new payment.

- [ ] **Step 5: Commit**
  `git add -A` is **not** allowed due dirty worktree; add only redesign-related files explicitly, then commit with `feat(ui): complete Aether Light full redesign`.

## Self-Review Checklist

- Spec coverage: all 35 routes covered by tasks 4-10; tokens/primitives/shells covered by 2-4; Stitch covered by 1; verification covered by 11.
- No placeholders: commands and file paths are explicit; adjust component file list if a route imports additional local UI component.
- Type/API consistency: preserve existing component props and route behaviors; no backend contract changes.
