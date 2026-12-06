# Dashboard Attractive Metrics Design

## Goal

Make the existing dashboard metrics page feel polished and scannable without changing its structure, data source, or permissions. The redesign uses the project's clay visual language: soft surfaces, no borders, purple for normal growth, yellow for money, and red for risk.

## Approved decisions

- Direction: `Clay dashboard` (recommended approach `Clay cards + insights`).
- Keep the existing page structure: `PageHeader` -> 8 stat tiles -> 2 chart cards.
- Keep the existing stat grid: `grid-cols-2`, `lg:grid-cols-4`.
- Top row order: Active leads, Bookings, Sale value, Conversion. Bottom row order: Expected commissions, Visits, Overdue follow-ups, Customers.
- No new hero tile, filters, tabs, navigation, API endpoint, dependency, dialog, or toast system.
- No fabricated percentages. Accent/progress bars appear only for ratios derived from `/api/dashboard`: leads `new/total`, bookings `newThisMonth/total`, sale value `collections/saleValue`, conversion percentage, visits `completed/total`.
- Colors: purple = normal growth, yellow = money/commissions, red = overdue/risk.
- Do not commit changes. The working tree already contains uncommitted work.

## Components and layout

### Stat tiles

- `src/app/(app)/dashboard-client.tsx` keeps mapping over explicit `Stat` usages in the approved order.
- Each tile uses the existing `Stat` component with a clay surface, no border, uppercase label, bold tabular value, one-line hint, and top-right icon/badge.
- `src/components/ui.tsx` is not changed; ratio presentation is composed in `dashboard-client.tsx` through the existing ReactNode `hint` slot, with the bar rendered as a decorative child.
- Ratio tiles show a visible short ratio label (for example `3 of 12 new`) and a thin rounded accent bar below the hint. The bar is decorative and hidden from assistive technology; the visible text carries the meaning.
- Ratio values are clamped to `0..100`, rounded for display, and guarded against `NaN`/`Infinity`.
- Non-ratio tiles use only icons/badges: Expected commissions uses yellow money styling; Overdue follow-ups uses red styling when the count is greater than zero; Customers stays neutral.
- Existing `TrendUp`, `TrendDown`, and `AlertCircle` indicators remain. Icons are decorative and hidden from assistive technology where they duplicate text.

### Chart cards

- Card order remains: left `Lead Status Distribution`, right `6-Month Trend`. Cards stack on mobile and sit side by side on desktop via `grid-cols-1 lg:grid-cols-2`.
- `Lead Status Distribution` becomes a soft donut: zero-value statuses are filtered out, total leads appear in the center, and the legend is compact. Colors are token-driven: New purple, Follow Up light purple, Meeting yellow, Overdue red.
- `6-Month Trend` keeps `ComposedChart` and the existing data keys (`month`, `leads`, `bookings`, `saleValue`, `collected`): collected is a low-opacity purple area, leads a purple line, bookings a lighter purple line, and saleValue a yellow line. Axes and grid are muted; raw `#8884d8` styling is removed.
- Tooltips and legends are compact, readable, and styled with existing color tokens. Chart height is approximately 250-280px and card min-heights are aligned.
- No new chart library is introduced; existing Recharts imports are reused.

## Data flow

- Data source stays `GET /api/dashboard` through `useApi<Dashboard>` with the existing 60-second refresh.
- All derivation stays inside `src/app/(app)/dashboard-client.tsx`. Small pure helpers in the same file handle lead-status filtering, trend mapping through `monthLabel`, ratio calculation, and display formatting.
- No new context, store, reducer, route, table, migration, or server-side permission change.
- Missing numeric values default to `0`. Money continues to use `Intl.NumberFormat('en-IN', ...)`.

## Error handling and states

- Loading: keep the full-page spinner only when there is no data. When stale data is available, keep the cards visible during refresh and avoid layout shift.
- Error with no data: keep `ApiErrorView` with retry.
- Error with stale data: show one compact non-blocking clay warning strip above the stat grid with a retry action. Do not replace the cards.
- Empty chart data: keep `EmptyState` with `No lead data yet` for the donut and `No trend data` for the trend chart.
- Zero stats render as `0`, never blank, `NaN`, or `Infinity`.
- Long labels and hints truncate cleanly; tabular numbers keep digits stable.

## Accessibility and responsiveness

- Decorative icons and accent bars are hidden from assistive technology; text labels and visible ratio text carry the meaning.
- Chart color is never the only signal; legends label every series and status.
- Existing focus outline and sufficient contrast are preserved; interactive elements remain keyboard reachable.
- Mobile uses two stat columns and stacked chart cards; desktop uses four stat columns and two chart cards. No horizontal scrolling at standard viewport widths.

## Verification

- After `npm install`, run `npm run lint`, `npm run typecheck`, targeted tests for the new pure helpers, full `npm test`, and `npm run build`.
- Do not run typecheck concurrently with build because build regenerates `.next/types`.
- Tests follow the existing Vitest pattern in `src/tests`. Cover zero-value status filtering, status color mapping, trend month mapping, and ratio clamping/finite guards.
- Visual browser verification requires an authenticated session and is blocked until the user provides an approved session or credentials. Do not bypass authentication or use `AUTH_DEMO_MODE`.
- Confirm no new console errors, no broken imports, and no regression in `src/tests/dashboardClientImports.test.ts`.

## Out of scope

- Backend/API changes, new endpoints, new dependencies, dashboard filters or date controls, and new navigation.
- Changing `globals.css` or `tailwind.config.ts`; use existing tokens and Tailwind classes.
- Committing changes.
- Cleanup outside the approved scope or changes to other routes/features.
