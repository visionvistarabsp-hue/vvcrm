# Leads Page Workspace Design

Date: 2026-12-02

Status: Ready for user review

## Context

The authenticated `/leads` page currently supports a narrow list workflow: search, status, owner, source, priority, fixed 25-row pagination, a filtered-by-search-only CSV export, and a basic detail page. The server already supports more than the UI exposes, but several gaps create daily friction and one scope leak:

- `GET /api/leads` already accepts `projectId`, `from`, and `to`, but the list UI does not send them.
- Search fires on every keystroke with no debounce.
- `GET /api/export/leads` ignores every filter except `q` and does not require `leads.export`.
- A scoped Team Leader can request `owner=unassigned` and see unassigned leads even though `canAccessLead` denies those records. Scoped users must never escape their owner scope through a filter.
- The detail page assigns leads through a raw user-ID input.
- Unauthorized delete/merge/status actions render for Team Leaders and fail only after the request.
- The list has no sorting, page-size control, bulk actions, row actions, overdue/duplicate indicators, or mobile layout.

The application has only two roles:

- `ADMIN`: company-wide scope, all lead permissions.
- `TEAM_LEADER`: own-lead scope, `leads.view/create/update/assign/export`, no delete/merge/import.

## Goals

- Make the leads list a complete daily workspace for both roles.
- Add debounced search, project/date/owner filters, sorting, page-size control, and quick views.
- Show overdue follow-ups and duplicate leads clearly.
- Add permission-aware row actions and bulk status/assignment.
- Make rows keyboard-accessible and the list usable on mobile.
- Make export honour the same filters as the list and enforce `leads.export`.
- Replace the raw assignee ID input with a safe user picker.
- Close the Team Leader unassigned-lead scope leak.

## Non-Goals

- No CSV import, even though `leads.import` exists.
- No bulk delete, soft delete, undo, or archive.
- No saved views, shareable filter URLs, or column preferences.
- No inline follow-up/meeting/visit scheduling on the leads page.
- No new lead fields or changes to the intentionally minimal new-lead form.
- No schema or migration change.
- No redesign of shared `ui.tsx` primitives.

## UX Design

### Header

Keep `Export` and `New lead`. Export is hidden unless `leads.export` is allowed. New lead is hidden unless `leads.create` is allowed. Both remain server-enforced.

### Quick views

Show a row of chips above the filter bar:

- All
- Open
- Closed
- Mine
- Unassigned (Admin only)
- Duplicates

Chips write the same state as the matching filter controls, so there is a single source of truth. `Duplicates` uses `isDuplicate=true`, not `status=DUPLICATE`; a newly flagged duplicate can still have status `NEW`.

### Filters

The filter bar contains:

- Debounced search (400 ms) over name, phone, email, lead number, and preferred location.
- Status select, including `Open`, `Closed`, and every individual status.
- Project select, loaded from `/api/projects?pageSize=100`.
- Source select.
- Priority select.
- Created-from and created-to date inputs.
- Owner select:
  - Admin: All owners, Unassigned, and specific active users.
  - Team Leader: hidden. Their scope is always their own leads.
- Sort select: Newest, Oldest, Name A-Z, Recently updated.
- Page-size select: 25, 50, 100.
- Reset button.

Any filter, quick-view, sort, or page-size change resets the page to 1. Search debouncing does not reset the page until the debounced value changes.

### Table

Columns:

- Select checkbox
- Lead (name and lead number)
- Contact (phone and email)
- Project
- Source
- Status
- Priority
- Owner
- Next follow-up
- Created
- Actions

Project becomes its own column. The current `ownerName ?? projectName` fallback is removed because it hides the project whenever an owner exists.

Row presentation:

- Duplicate leads show a `Duplicate` badge next to the lead name.
- A pending follow-up before the current time shows red text and an `Overdue` badge.
- The lead name is a real `Link` to `/leads/[id]`; the row is no longer a click handler on `<tr>`.
- The Actions menu button remains outside the link so it is independently focusable.
- On viewports below `md`, render the same rows as compact cards instead of the horizontally scrolling table.

Selection:

- Checkbox per row plus select-all on the current page.
- Selection clears whenever filters, quick view, sort, page, or page size change.
- Bulk bar appears only when at least one row is selected and shows the count and a clear action.

### Row actions

The row menu shows only permitted actions:

- Open
- Call (`tel:` link using the lead phone)
- WhatsApp (`https://wa.me/...` using the stored WhatsApp, else phone; prefix `91` only when the number is 10 digits)
- Change status (`leads.update`)
- Assign (Admin only, `leads.assign`)
- Delete (Admin only, `leads.delete`)

Status options in the row dialog are filtered to valid transitions. The server remains the final authority and may still reject a stale selection. Delete opens a confirmation dialog naming the lead; the row is removed only after the server confirms and the list reloads.

### Bulk actions

The bulk bar offers:

- Change status (`leads.update`)
- Assign (Admin only, `leads.assign`)
- Clear selection

Bulk operations call the existing per-lead endpoints sequentially and report a summary:

- `updated`: count of successful rows.
- `skipped`: rows with their server error message.
- Failures do not roll back successful rows.
- After completion, the list reloads and selection clears.

Bulk status shows every status because selected leads may be in different states; the server decides which rows are valid. No bulk delete.

### Detail page

- Replace the User ID input with a select loaded from `/api/users/assignable`.
- Admin sees active users. Team Leader sees only themselves; they do not get an assign control for leads they cannot access.
- Hide Delete when `leads.delete` is missing.
- Hide duplicate-resolution actions when `leads.merge` is missing.
- Hide status/menu actions when `leads.update` is missing.
- Status options use the same transition helper as the row dialog.
- Keep the existing manual status card, but show only valid choices.

## Permission Model

Client gating reads `/api/auth/me`, which returns `{ user, newLeadAlertsEnabled }`. The user object includes `role`, `permissions`, and `isSuperAdmin`.

Use a shared helper equivalent to:

`can(perm) = Boolean(me?.user?.isSuperAdmin || me?.user?.permissions?.includes(perm))`

Rules:

- Actions stay hidden while `/api/auth/me` is loading or failed.
- Never import `hasPermission` from `src/lib/api.ts` into client code.
- Server routes remain authoritative; a stale UI must still handle 403/422.
- Team Leader must never see Assign-to-other, Delete, Merge, Unassigned, or company-wide owner controls.

## API and Service Design

### `GET /api/leads`

Parse and pass through:

- Existing: `page`, `pageSize`, `status`, `source`, `priority`, `projectId`, `q`, `from`, `to`.
- New: `ownerId`, `duplicate`, `sort`.

Service changes in `src/lib/services/leads.ts`:

- Extend `LeadListFilters` with `ownerId?: string`, `duplicate?: boolean`, and `sort?: string`.
- Apply the role scope first and unconditionally:
  - Company-wide (Admin): honour `ownerFilter` and `ownerId`; `ownerId` wins over `ownerFilter`.
  - Scoped (Team Leader): ignore `ownerFilter` and `ownerId`; always restrict to the visible owner IDs. This closes the `owner=unassigned` leak.
- `duplicate=true` filters on `leads.isDuplicate`.
- Keep `OPEN` and `CLOSED` status aliases.
- Treat date-only `to` values as end-of-day; `from` as start-of-day. ISO datetime values pass through unchanged.
- Sort whitelist:
  - `newest`: created-at descending (default)
  - `oldest`: created-at ascending
  - `name`: name ascending
  - `updated`: updated-at descending
  - Unknown values fall back to `newest`.

### `GET /api/users/assignable`

New route: `src/app/api/users/assignable/route.ts`.

- Requires `users.view`.
- Returns `{ items: Array<{ id, name, role }> }` only. No email, password hash, or other user columns.
- Admin: active users.
- Team Leader: only the authenticated user.
- Used by the admin owner filter, the row/bulk assign dialog, and the detail assignee picker.

### Export

Modify `src/app/api/export/leads/route.ts`.

- Require `leads.export`.
- Accept the same filters as `GET /api/leads`: `q`, `status`, `owner`, `ownerId`, `duplicate`, `source`, `priority`, `projectId`, `from`, `to`, `sort`.
- Reuse the same filter builder as the list so list and export can never diverge.
- Keep role scoping identical to the list.
- Download through a `fetch` + blob flow so a 403/422 shows an inline error instead of navigating the browser to a JSON error page.
- Add columns: `leadNo`, `name`, `phone`, `whatsapp`, `email`, `source`, `status`, `priority`, `budget`, `requirement`, `ownerName`, `projectName`, `nextFollowupAt`, `createdAt`, `tags`.
- Escape CSV values (quotes, commas, newlines) and prefix cells starting with `=`, `+`, `-`, or `@` with an apostrophe to prevent spreadsheet formula injection.
- Export order follows the list sort.

### Shared helpers

- `src/lib/utils.ts`: add pure CSV cell/row formatting and date-bound parsing helpers.
- `src/lib/leadUi.ts`: add pure client helpers for permission checks, overdue detection, quick-view parsing, sort labels, WhatsApp URL building, and status options. Status options may import `validateStatusChange`/`canReopen` from `src/lib/services/statusMachine.ts`; that module imports only constants and has no server dependencies.
- `src/components/LeadActionsDialog.tsx`: one dialog component for row and bulk status/assign flows. It receives the selected lead IDs, the mode, and callbacks.

## Data Flow

1. Page mounts and loads `/api/auth/me`.
2. Admin additionally loads `/api/projects?pageSize=100` and `/api/users/assignable` when those controls are needed. Team Leader loads projects only.
3. The list URL is derived from state; the debounced search value is the only delayed input.
4. Filter changes reset page to 1, clear selection, and refetch.
5. Export builds the same query parameters as the current list and opens the download.
6. Row/bulk actions call the existing endpoints, then reload the list.
7. Detail loads `/api/auth/me` and `/api/users/assignable` only for Admin assign controls.

## Error Handling

- List and picker load errors keep the page usable and show the existing `ApiErrorView` with retry.
- A failed export must show an inline error, not navigate the browser to a JSON error page.
- Row/bulk action errors appear in the dialog or bulk bar; successful rows are not rolled back.
- Detail action errors continue to use inline error text or `alert`, matching current behaviour.
- No optimistic deletion or assignment. The list reloads after the server confirms.
- Invalid sort values fall back to `newest`; invalid status transitions are rejected by the server.

## Testing

Add:

- `src/tests/leadWorkspace.test.ts`
  - Permission helper allows super admins and explicit permissions.
  - Permission helper hides actions for missing auth or permissions.
  - Overdue detection handles past, future, null, and closed-status follow-ups.
  - Sort parsing accepts allowed values and falls back safely.
  - Quick-view to filter mapping is consistent, including `Duplicates` mapping to `duplicate=true`.
  - WhatsApp URL building handles stored WhatsApp, fallback phone, and 10-digit country-code prefixing.
  - Status option filtering respects valid transitions and Admin reopen-to-NEW.
- `src/tests/leadExport.test.ts`
  - CSV escaping handles quotes, commas, newlines, and formula prefixes.
  - Date-only `to` becomes end-of-day and `from` becomes start-of-day.
  - Export filter parameters match list parameters.
- Extend the existing integration coverage where practical:
  - Team Leader `listLeads` with `owner=unassigned` never returns another owner's or unassigned lead.
  - Admin can filter to a specific `ownerId`.

Existing tests that must keep passing:

- `src/tests/statusMachine.test.ts`
- `src/tests/apiScope.test.ts`
- `src/tests/team-leader-permissions.test.ts`
- `src/tests/leadOperations.test.ts`
- `src/tests/leadIdempotency.test.ts`
- `src/tests/newLeadForm.test.ts`

## Success Criteria

- Admin can filter by project, date range, and specific owner; sort; change page size; bulk assign; bulk change status; and export exactly the current filtered view.
- Team Leader sees only their own leads, cannot select Unassigned or another owner, and sees no delete/merge controls.
- Search no longer fires on every keystroke.
- Overdue follow-ups and duplicate leads are visible without opening a record.
- Rows work with keyboard navigation, and the list is usable on a phone.
- Unauthorized actions are hidden before the request; server rejections still show clear errors.
- `leads.export` is required by the export route.
- The Team Leader `owner=unassigned` leak is closed and covered by a test.

## Risks

- Bulk actions are sequential and can partially succeed; the UI reports this instead of pretending the batch is atomic.
- Export still loads the full result set into memory. Streaming is out of scope; very large exports may be slow.
- No import, bulk delete, undo, saved views, or inline scheduling in this iteration.
