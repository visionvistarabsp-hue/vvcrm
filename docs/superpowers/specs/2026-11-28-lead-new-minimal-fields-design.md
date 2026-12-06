# Minimal Fields on New Lead Form Design

## Goal

Reduce the `/leads/new` form to exactly seven user-facing fields so manual lead capture is fast: name, phone number, WhatsApp number, preferred location, interested property, requirement, and notes.

## Decisions

- Change only `src/app/(app)/leads/new/page.tsx`.
- Keep `Full name`, `Phone`, and `WhatsApp` as the contact fields; `name` and `phone` remain required, `whatsapp` remains optional.
- Interpret the user's "prepare location" as the existing `Preferred location` text input bound to `preferredLocation`.
- Keep `Interested property` as the existing project dropdown bound to `projectId`, with `No specific property` as the empty choice.
- Keep `Requirement` and `Notes` as full-width textareas.
- Remove `Email`, `Source`, `Campaign`, `Ad name`, `Budget (₹)`, `Property type`, and `Priority` inputs from the page.
- Keep the existing API, validator, service, and database schema unchanged so webhooks, imports, and integrations continue to send the removed fields.
- Send only the seven visible values in the POST body; `createLead` continues to default `source` to `MANUAL`, `priority` to `MEDIUM`, and `status` to `NEW`.
- Remove now-unused constant imports and state keys; keep the project-fetch `useApi` call because the interested-property dropdown needs it.

## Components

- `src/app/(app)/leads/new/page.tsx`: the only edited component; contains state, form JSX, submit payload, and error handling.
- `createLead` service: unchanged; supplies defaults for omitted fields.
- `createLeadSchema` and `/api/leads` route: unchanged; still accept the full lead payload for non-UI callers.

## Data Flow

User enters the seven visible fields. Submitting posts `{ name, phone, whatsapp, preferredLocation, projectId: form.projectId || null, requirement, notes }` to `/api/leads`. The service validates with `createLeadSchema`, resolves `projectId` when present, detects duplicates by phone/WhatsApp/email, creates the lead with `source='MANUAL'`, `priority='MEDIUM'`, and `status='NEW'`, then redirects to the lead detail page. Omitted fields are stored as their existing defaults or `null`.

## Error Handling

- Preserve the current required-field browser validation for `name` and `phone`.
- Preserve the current submit error banner and `saving` state.
- Keep the existing duplicate redirect (`?duplicates=1`).
- No new validation errors are introduced; `createLeadSchema` already accepts the reduced payload because `phone` is present.

## Verification

- `npm run typecheck` passes.
- `npm run lint` passes.
- Targeted lead tests pass.
- Manual UI check confirms `/leads/new` shows only the seven listed fields and a created lead retains `source=MANUAL` and `priority=MEDIUM`.

## Out of Scope

- Changing API/webhook validation or the lead database schema.
- Restoring removed fields elsewhere in the app.
- Restyling the form or changing page layout beyond removing fields.
- Committing changes without explicit user approval.
