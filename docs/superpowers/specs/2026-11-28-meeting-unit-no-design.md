# Meeting Unit Field Design

## Goal

Let a user enter a free-text `Unit` value when scheduling a meeting at `/meetings/new`, store it on the meeting as `unitNo`, and show it in the existing `Unit` column on `/meetings`.

## Decisions

- Add an optional `unitNo` text column to the `meetings` table.
- Use `unitNo` as the field name throughout validator, service, API payload, and form state to match the existing `/meetings` column binding `m.unitNo`.
- Make the input free text, not linked to the inventory `units` table and not auto-derived from the selected project.
- Normalize the value with trim and a 40-character limit, matching `bookingCreateSchema`'s `z.string().trim().max(40).optional()`; blank/whitespace-only values remain valid and are stored as `null` via `data.unitNo || null`.
- Add `unitNo` to `meetingCreateCore`, so `meetingCreateSchema`, `meetingUpdateSchema`, `buildMeetingEmailPreview`, normal creation, and the admin-email creation path all accept it consistently. No edit UI or update patch is added in this change.
- Store `data.unitNo || null` in `createMeeting()`; do not add bespoke mapping in the email-preview or send-email routes.
- Rely on `listMeetings()` row-spread to return `unitNo` to `/meetings`.
- Add a `Unit` input to `/meetings/new` near `Title` and `Location`, with the hint `Optional — e.g. A-1203`, and include the value in the existing `payload()` used by both preview and send.
- Add SQL migration `drizzle/0018_meeting_unit_no.sql` with `ALTER TABLE "meetings" ADD COLUMN IF NOT EXISTS "unit_no" text;` and a monotonic `drizzle/meta/_journal.json` entry.
- Do not change email subjects/bodies, notification queries, lead/customer/project logic, summary cards, or the inventory unit master.

## Components

- `src/lib/validators.ts`: add optional, trimmed, max-40 `unitNo` to `meetingCreateCore`.
- `src/lib/db/schema.ts`: add `unitNo: text('unit_no')` to the `meetings` table definition.
- `drizzle/0018_meeting_unit_no.sql`: add the nullable column idempotently.
- `drizzle/meta/_journal.json`: add journal entry `idx: 18`, tag `0018_meeting_unit_no`, with a fresh timestamp greater than `0017` and not in the future.
- `src/lib/services/meetings.ts`: persist `unitNo` in `createMeeting()`; inherited schemas and row-spread cover the remaining service paths.
- `src/app/(app)/meetings/new/page.tsx`: add `unitNo` to form state and `payload()`, plus the visible input.
- `src/app/(app)/meetings/page.tsx`: unchanged; already renders `m.unitNo ?? '—'`.
- `src/app/api/meetings/**`: unchanged; existing body forwarding and schema parsing carry the new field.
- `src/tests/meetingUnitNo.test.ts`: new focused regression test file.

## Data Flow

A user enters a Unit value on `/meetings/new`. `payload()` sends it with the meeting body to `/api/meetings/email-preview`, then the same `requestKey` and payload go to `/api/meetings/send-email`. `createMeetingForEmail()` passes the body to `createMeeting()`, where `meetingCreateSchema.parse()` trims and validates `unitNo` and the insert stores the value or `null`. `/api/meetings` returns the full meeting row, so `/meetings` displays the value in its existing `Unit` column.

## Error Handling

- Keep current required-field validation for lead/customer and scheduled time unchanged.
- No new required field or blocking validation is introduced; blank Unit is valid.
- If `unitNo` exceeds 40 characters, schema validation rejects the request with the standard API error path.
- Preserve existing email preview, queued/failed send states, retry behavior, and idempotency via `requestKey`.
- Migration is idempotent via `ADD COLUMN IF NOT EXISTS`; journal timestamps must stay monotonic and not be in the future because `src/lib/db/migrate.ts` fails loudly otherwise.

## Verification

- `src/tests/meetingUnitNo.test.ts` is written first and fails on current code:
  - `meetingCreateSchema` trims `unitNo`, accepts omission, and keeps whitespace-only input valid.
  - `createMeeting()` insert values include the trimmed `unitNo` or `null` for blank input.
  - `/meetings/new` markup contains the `Unit` label and `unitNo` input, if a stable SSR test is practical.
- After implementation: `npx vitest run src/tests/meetingUnitNo.test.ts src/tests/meetingNotifications.test.ts src/tests/meetingEmailSend.test.ts`.
- `npm run typecheck`, `npm run lint`, and `npm run build` pass.
- Manual browser check with existing credentials: create a meeting with Unit `A-1203`, confirm `/meetings` shows `A-1203`; create one with blank Unit, confirm `—`.
- Remove the generated `.playwright-mcp` snapshot created during manual verification.
- No commit without explicit user approval.

## Out of Scope

- Linking meeting Unit to the inventory `units` table or booking unit master.
- Adding an edit UI for Unit on existing meetings.
- Changing email text to mention Unit.
- Restyling `/meetings` or `/meetings/new` beyond adding the one input.
- Restoring deleted demo data or deleting the verification-created `PRJ-0002` record.
- Editing `CRM_Status_Report.md`, `.env`, or unrelated uncommitted work.

## Risks / Notes

- The working tree has broad uncommitted changes, including email preview/send code in `/meetings/new`; preserve them and make only additive edits.
- `meetingUpdateSchema` inherits `unitNo`, so `updateMeeting()` parses it but does not include it in the patch; no update UI is added in this change.
- Existing meeting notification tests fixture rows lack `unitNo`; because the column is optional and notification code does not select it, no fixture changes should be needed.
