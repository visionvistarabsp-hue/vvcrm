# Simple-First UI for All Roles Design

## Goal

Make the CRM usable by first-time, low-literacy users: a short Roman-Hindi home screen is the default for both `ADMIN` and `TEAM_LEADER`, with only the actions that role can actually perform. The detailed UI stays available as an "Advanced" view. No new data model is introduced.

## Approved decisions

- Simple UI is the default for both roles; the existing full UI remains reachable as Advanced.
- Text is Roman Hindi / Hinglish with a short English hint where a technical term is unavoidable.
- `TEAM_LEADER` may record a payment on a booking in their scope. `receipts.issue` stays admin-only; the existing automatic receipt on payment is unchanged.
- Verification may create one temporary lead/booking/payment, which is deleted afterwards. The database ends with only the three existing users.
- No git commit is made; the working tree already contains uncommitted changes.

## Architecture and routing

- `src/app/(app)/page.tsx`: authenticated users land on `/home` unless they open `/?advanced=1`. The root dashboard remains the Advanced entry point. This is a default-screen switch only; API authorization is unchanged.
- `src/app/(easy)/layout.tsx`: remove the `SIMPLE_UI_ENABLED` check and the `TEAM_LEADER`-only restriction; allow any authenticated user.
- `src/components/EasyShell.tsx`: allow `ADMIN` as well as `TEAM_LEADER`; build tiles and bottom navigation from the current user's permissions/role so a leader never sees an admin-only tile. Add a visible `Advanced` link.
- `src/components/AppShell.tsx`: filter navigation items by permission instead of showing one static list, and add a `Simple view` link back to `/home`.
- `src/app/login/LoginForm.tsx`: remove the role dropdown. The backend already derives the authoritative role from the stored user; stop sending the optional `role` hint. Leave the API's optional `role` field for compatibility with existing callers.

## Components and content

- `src/app/(easy)/home/page.tsx`, `today`, `my-leads`, `new-lead`, `new-payment`: replace user-facing labels and hints with short Roman Hindi (for example `Aaj ka kaam`, `Nayi lead`, `Payment lo`, `Naam aur phone — bas itna kaafi hai`). Keep the existing English field names where a backend value must stay exact.
- Reuse `Field`, `EmptyState`, `Dialog`, and `sonner` from the current UI kit. Add one small shared confirmation dialog rather than repeating confirmation markup on each financial page.
- Apply confirmation before: booking cancellation, instalment-plan replacement, payout process/finalize, and void/receipt-sensitive actions. Keep one-tap completion (`Mark done`) fast, with no dialog.
- Replace `window.prompt` / `alert` calls with in-page dialog or toast so the flow stays inside the app.
- Keep touch targets around 44px, show a chevron on selects, and give icon-only header buttons visible text where space allows. Replace raw permission errors (`Permission denied: settings.manage`) with a plain-language message; the server still returns 403.

## Data flow

Simple screens keep calling the existing REST APIs; no new endpoint, table, or migration is added. The Payment tile posts to `/api/easy/payment`; after adding `payments.record` to `TEAM_LEADER` in `src/lib/constants.ts`, the route's permission check passes, while `recordPayment` continues to enforce `requireUserInScope` against the booking's salesperson. Receipt numbering and auto-issue remain in the existing collections service. Admin-only screens (payouts, team, settings, integrations, incoming receipts) are hidden from leader navigation but keep their server-side permission checks.

## Error handling and safety

- Hiding navigation is cosmetic only; every API route keeps its current `requirePermission` and scope checks.
- Validation stays server-side. The simple forms keep their current inline checks and show API error messages in a readable panel with a Retry action.
- Destructive/financial actions require an explicit confirm; a failed request leaves the original state untouched and shows a plain message.
- Login no longer asks the user to self-classify, removing the `ROLE_MISMATCH` dead end for admins.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test` (targeted role/permission and simple-UI tests added where a branch is introduced).
- Chrome DevTools walkthrough as `ADMIN` and as `TEAM_LEADER`: login, simple home tiles, `Advanced` link and back, new lead, follow-up, payment/receipt, confirmation dialogs, and leader denial screens. Check network panel for unexpected 4xx/5xx and console for errors.
- Delete the temporary test records and confirm the DB again holds exactly three users and no CRM data.

## Out of scope

- Redesigning every dense Advanced page.
- Translating all screens, reports, and raw webhook/integration details.
- Schema changes, migrations, API/webhook contract changes, or altering server-side scoping rules beyond the one leader payment permission.
- Committing changes.
