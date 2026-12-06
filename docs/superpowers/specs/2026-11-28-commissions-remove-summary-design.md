# Remove Commission Summary Cards Design

## Goal

Remove the `/commissions` summary dashboard that currently shows `Payable`, `Pending`, `Outstanding balance`, and the `0 snapshots on record` subtitle. The page should start directly with the Commission rules table.

## Decisions

- Change only `src/app/(app)/commissions/page.tsx`.
- Remove the three `Stat` cards and their container from the page JSX.
- Remove the `Dashboard` type, `dash = useApi<Dashboard | null>('/api/commissions/dashboard')`, and the `d = dash.data` lookup because nothing else uses them.
- Remove the now-unused `Stat` component.
- Remove `dash.reload()` from the New rule dialog's `onDone` callback so the callback only reloads rules.
- Keep `rate()` because the rules table still uses it for percentage and fixed-amount display.
- Keep the `/api/commissions/dashboard` endpoint and its service unchanged; deleting backend code is out of scope.
- Keep the rules fetch, Active/Archived filter, rules table, empty state, and New rule dialog unchanged.
- Make no database, schema, or payload changes.

## Components

- `src/app/(app)/commissions/page.tsx`: the only edited component; contains the page header, removed summary block, rules card, and dialog.
- `/api/commissions/dashboard`: unchanged; no longer requested by this page.
- Commission rules API and dialog: unchanged.

## Data Flow

After the change, the page loads `/api/commissions/rules` only. The New rule dialog posts to `/api/commissions/rules` and calls `rules.reload()` on success. No commission dashboard data is fetched or rendered.

## Error Handling

- Preserve the current rules loading/error behavior and empty state.
- Preserve the current New rule dialog validation, submit error banner, and saving state.
- No new validation or error states are introduced.

## Verification

- `npm run typecheck` passes.
- `npm run lint` passes.
- Full test suite passes.
- Clean `npm run build` passes.
- Manual UI check with admin credentials confirms `/commissions` has no `Payable`, `Pending`, `Outstanding balance`, or `snapshots on record` text, while the rules table and New rule dialog remain present.
- `git diff --check` is clean apart from known CRLF warnings.

## Out of Scope

- Removing the commission dashboard API or backend service.
- Removing or changing the Commission rules table, filters, or New rule dialog.
- Restyling the page beyond deleting the summary block.
- Committing changes without explicit user approval.
