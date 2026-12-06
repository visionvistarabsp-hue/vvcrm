# Customer Row Actions Design

Date: 2026-11-29

Status: Ready for user review

## Context

The authenticated `/customers` list at `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx` currently shows customer, contact, lead, owner, and created-at data plus a header action for creating a customer. Individual rows have no edit or delete affordance, so routine corrections and hard deletion require leaving the list or calling APIs directly.

The application already has the required server behavior:

- `PATCH /api/customers/[id]` requires `customers.update`.
- `DELETE /api/customers/[id]` requires `customers.delete`.
- `updateCustomer(actor, id, rawData)` validates with `customerUpdateSchema`, loads the existing customer, enforces owner scope, and updates a whitelisted patch.
- `deleteCustomer(actor, id)` loads the existing customer, enforces owner scope, hard-deletes the row, and writes a delete audit entry.
- Bookings and payments block hard delete through foreign keys; documents, followups, and activities cascade.

## Goals

- Add an inline `Actions` column to the `/customers` table with row-level `Edit` and `Delete` buttons.
- Open an edit dialog from the list and update only `name`, `phone`, and `email`.
- Delete a customer directly from the database only after a clear confirmation step.
- Show permissions-aware actions and rely on the existing server routes as the final authority.
- Refresh the list after successful edits and deletes without changing the current query, `ownerId`, or page.
- Surface clear inline errors when edit or delete requests fail.

## Non-Goals

- No new API route or service method.
- No full customer profile editor in this iteration; address, PAN, Aadhaar, tags, notes, project, lead linkage, and ownership remain out of scope.
- No soft delete, archive flag, bulk edit, bulk delete, undo, or toast system.
- No preflight check for bookings, payments, documents, followups, or activities before calling `DELETE`.
- No schema or migration change.
- No changes to `globals.css`, `tailwind.config.ts`, the dashboard plan, the customer detail page, or shared `ui.tsx` primitives.
- No new owner-filter UI.

## UX Design

### Customers table

Add a final `Actions` column after `Created`.

Each row renders visible native buttons:

- `Edit`: styled as a secondary/ghost action.
- `Delete`: styled as a danger action.

Both buttons are hidden when the current user lacks the corresponding permission. While the current-user request is still loading or has failed, both buttons stay hidden; the table itself remains usable. Server routes remain authoritative even if UI permissions are stale.

### Edit dialog

Clicking `Edit` opens a dialog titled `Edit customer`.

The dialog contains:

- A short context line showing the customer name and `customerNo`.
- `Name` field, required, maximum 200 characters.
- `Phone` field, optional.
- `Email` field, optional and validated as an email address.
- `Cancel` button.
- `Save changes` button with a loading state while the request is in flight.

Field values are prefilled from the selected row. A blank email is submitted as `null`; a blank phone is submitted as `null`. The save request sends only `name`, `phone`, and `email`.

On success:

- The dialog closes.
- `reload()` refreshes the customer list.
- Current query, `ownerId`, and page number remain unchanged.

On failure:

- The dialog stays open.
- The error appears in the dialog body.
- The user can correct values and submit again.

### Delete confirmation dialog

Clicking `Delete` opens a dialog titled `Delete customer`.

The dialog body names the customer and its `customerNo`, then states that the customer will be permanently deleted. The footer contains:

- `Cancel`.
- `Delete`, styled as the danger action with a loading state while the request is in flight.

On success:

- The dialog closes.
- `reload()` refreshes the list.
- The row disappears because the database row was removed.

On failure:

- The dialog stays open.
- The row remains in the list.
- The error appears in the dialog body.

## Permission Model

Client-side gating uses `/api/auth/me`, which returns `{ user, newLeadAlertsEnabled }`.

Define a local helper in the client code:

`can(perm) = Boolean(me?.user?.isSuperAdmin || me?.user?.permissions?.includes(perm))`

Rules:

- `Edit` is visible only when `can('customers.update')`.
- `Delete` is visible only when `can('customers.delete')`.
- `hasPermission` from `src/lib/api.ts` is not imported into client code because that module imports server-only request and auth helpers.
- A 403 response is still handled in case the UI state is stale or the server scope check rejects the request.

Expected role behavior:

- Admin/super admin: sees both actions.
- Team leader: sees `Edit`, does not see `Delete`.
- Roles without `customers.update`: see neither action.

## Data Flow

### Edit

1. User clicks `Edit` on a row.
2. The row's `id`, `name`, `phone`, and `email` become the selected edit state.
3. The edit dialog opens with those values.
4. Submission calls `fetcher('/api/customers/[id]', { method: 'PATCH', body: JSON.stringify({ name, phone, email }) })`.
5. `PATCH /api/customers/[id]` requires `customers.update`, parses `customerUpdateSchema`, loads the customer, enforces owner scope, and applies a whitelisted patch.
6. On success, close the dialog and call `reload()` from `useApi`.
7. On failure, map the thrown error to an inline dialog message.

### Delete

1. User clicks `Delete` on a row.
2. The row's `id`, `name`, and `customerNo` become the selected delete state.
3. The confirmation dialog opens.
4. Confirmation calls `fetcher('/api/customers/[id]', { method: 'DELETE' })`.
5. `DELETE /api/customers/[id]` requires `customers.delete`, loads the customer, enforces owner scope, hard-deletes the row, and writes an audit record.
6. On success, close the dialog and call `reload()` from `useApi`.
7. On failure, keep the dialog open and show the mapped error.

## Error Handling

`fetcher` throws an `Error` with an optional numeric `status` and a message derived from `error.message` in API responses.

Edit error messages:

- 400 or 422: use the server message when present; otherwise `Check the entered details and try again.`
- 403: `You don’t have permission to edit customers.`
- 404: `Customer not found; refresh the list.`
- Any other failure: `Couldn’t save this customer. Try again.`

Delete error messages:

- 403: `You don’t have permission to delete customers.`
- 404: `Customer not found; refresh the list.`
- 500 or any other failure: `Couldn’t delete this customer. It may still be referenced by bookings or payments.`

No toast or global notification is added. Errors remain inside the relevant dialog so the user can read and retry in context.

## Loading and Interaction States

- Buttons use `disabled` and `loading` behavior to prevent duplicate submits while a request is active.
- Closing a dialog while a request is inactive clears the selected customer state.
- Closing a dialog does not cancel an in-flight request.
- After a successful mutation, the list reloads from the server; optimistic row removal or optimistic row mutation is not used.
- The current URL remains unchanged during edit and delete, preserving query state.

## Accessibility and Responsiveness

- Use native `button` elements with visible text for row actions and dialog actions.
- Use existing `Field` labels for all dialog inputs.
- Use the existing `Dialog` primitive for `role="dialog"`, `aria-modal="true"`, labelled title, close button, and backdrop close.
- Put error text inside the dialog body near the action that failed.
- Do not communicate danger by color alone; the delete button has explicit `Delete` text.
- The first editable field receives focus when the edit dialog opens.
- The table keeps its existing `overflow-x-auto` and `min-w-max` behavior, so the added column scrolls horizontally on narrow screens instead of compressing controls.
- Dialogs use the existing responsive padding and `max-w-lg` width.

## Implementation Notes

Likely touched files:

- `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx`: add the actions column, permission helper, selected state, dialogs, mutation handlers, and inline errors.
- A focused client component under `C:\Users\User\Music\crm\src\components` may be introduced if the list page becomes harder to read; behavior stays identical.

Reused modules:

- `Button`, `Dialog`, `Field`, `Input`, `Spinner`, `Table`, and `EmptyState` from `src/components/ui.tsx`.
- `fetcher` and `useApi` from `src/lib/fetcher.tsx`.
- `/api/auth/me` for client permission state.
- Existing `PATCH` and `DELETE` routes under `src/app/api/customers/[id]/route.ts`.

Implementation requirements:

- Do not add code comments.
- Do not import server-only modules into the client bundle.
- Do not change the API contract.
- Do not change shared UI primitives.
- Do not add dependencies.

## Verification

Manual UAT:

1. Sign in as admin/super admin and open `/customers`.
2. Confirm `Edit` and `Delete` are visible on each row.
3. Edit a disposable customer created for testing: change `name`, `phone`, and `email`, save, and confirm the list shows the new values after reload.
4. Reopen the edit dialog for the same customer and confirm the new values are prefilled.
5. Clear email and phone, save, and confirm blank optional values are accepted.
6. Enter an invalid email and confirm inline validation prevents or rejects the save.
7. Sign in as a role with `customers.update` but without `customers.delete` and confirm only `Edit` is visible.
8. Sign in as a role without `customers.update` and confirm neither action is visible.
9. Attempt to delete a disposable customer with no blocking bookings or payments and confirm the dialog closes, the row disappears, and the customer no longer exists in the database.
10. Attempt to delete a customer referenced by a booking or payment and confirm the dialog stays open with the reference error message and the row remains.
11. Confirm filters, `ownerId`, and page number survive both successful mutations.
12. Confirm keyboard and screen-reader users can reach labeled fields, labeled buttons, and dialog errors.

Automated checks:

- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`

Verification constraints:

- Use disposable/local test data only.
- Do not print secrets, `.env` contents, credentials, tokens, or admin login details.
- Do not bypass authentication with demo mode.
- Do not commit changes.

## Risks and Mitigations

- Risk: UI permissions become stale. Mitigation: server routes enforce permissions and owner scope; 403/404 errors are shown inline.
- Risk: hard delete fails due to foreign-key references. Mitigation: show a clear error and keep the row and dialog open; no optimistic removal.
- Risk: blank optional email reaches Zod as an empty string and fails validation. Mitigation: submit blank email and phone as `null`.
- Risk: client bundle accidentally imports server-only helpers. Mitigation: define the permission check locally from `/api/auth/me` data.
- Risk: the added column crowds narrow screens. Mitigation: reuse the table's existing horizontal scroll container and compact native buttons.

## Decision Log

- Placement: `Customers list row actions (Recommended)`.
- Edit UX: `Open an edit dialog on the list (Recommended)`.
- Edit fields: `Basic contact fields (Recommended)`.
- Delete confirmation: `Yes, confirm first (Recommended)`.
- Delete blockers: `Show a clear error after DELETE (Recommended)`.
- Delete access: `Only users with customers.delete (Recommended)`.

## Open Questions

None.
