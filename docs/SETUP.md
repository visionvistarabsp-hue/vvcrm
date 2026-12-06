# Setup Guide

Requires **Node.js 22.x** and PostgreSQL (Neon works well). Environment variables are defined in one local file: `.env`. Add every key and token there; app, scripts, and tests all load that same file.

## Environment

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Pooled connection string from Neon (`sslmode=verify-full`) |
| `DATABASE_URL_UNPOOLED` | Direct connection string, required by `drizzle-kit` migrations |
| `DB_POOL_MAX` | Optional connection cap; defaults to 2 on serverless and 20 on long-lived Node processes |
| `AUTH_DEMO_MODE` | `true` skips login and uses a synthetic `Demo Admin` (ADMIN) actor. Keep `false` in production. |
| `SESSION_TTL_DAYS` | Session lifetime in days (default 7) |
| `SIMPLE_UI_ENABLED` | `true` redirects TEAM_LEADER accounts to `/home`, showing only dashboard, leads, follow-ups, meetings, and bookings |
| `APP_TIMEZONE` | IANA timezone for "today" and the 09:00 reminder digest (default `Asia/Kolkata`) |
| `LOCAL_STORAGE_DIR`, `R2_*`, `R2_PUBLIC_URL` | Local disk or Cloudflare R2 settings; leave `R2_*` empty for local storage |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Default sender address and name |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_APP_PASSWORD` | Gmail SMTP App Password transport; `SMTP_APP_PASSWORD` is required, not `SMTP_PASSWORD` |
| `RESEND_API_KEY` | Optional fallback email transport for notifications; authentication OTP always uses SMTP |
| `WEBHOOK_SECRET`, `CRON_SECRET` | Bearer secrets for the lead webhook and queue drainer |
| `SETTINGS_ENCRYPTION_KEY` | Required for secure OTP code hashing and encrypted settings; generate once and do not rotate without re-encrypting settings |
| `NEXT_PUBLIC_APP_URL` | Public origin used in generated links |
| `FB_PAGE_ACCESS_TOKEN`, `FB_PAGE_ID`, `META_APP_SECRET`, `META_LEADS_VERIFY_TOKEN`, `META_FB_PAGE_ID`, `IG_BUSINESS_ACCOUNT_ID`, `META_FORM_SOURCES` | Optional Meta lead webhook integration |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_FROM_PHONE`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE` | Optional WhatsApp lead alerts |
| `GROQ_API_KEY`, `GROQ_MODEL` | Optional AI lead summaries |
| `TALLY_*`, `TALLYERP9_AGENT_TOKEN` | Optional Tally ERP 9 Windows agent |
| `ADMIN_RESET_EMAIL` | Optional email override for `npm run db:reset-admin-password` |
| `VERIFY_BASE`, `VERIFY_EMAIL`, `VERIFY_PASSWORD`, `VERIFY_SIGNUP` | Optional HTTP smoke-test configuration |
| `TEST_DATABASE_URL` | Optional override for integration tests; when omitted they use `DATABASE_URL` from `.env` |

No external identity provider or auth secret is used. Passwords are hashed with `scrypt`; sessions are opaque rows in `sessions`.

## Database setup

```bash
npm install
# create/fill .env           # the only env file; see the table above
npm run db:migrate          # schema + constraints (idempotent)
npm run db:seed             # demo data; preserves a single ADMIN
```

`db:seed` is destructive to all CRM tables. It requires `--force` when the database is not empty:

```bash
npm run db:seed -- --force
```

## Demo mode / seeded accounts

`AUTH_DEMO_MODE=true` bypasses login entirely and uses a synthetic in-memory `Demo Admin` actor with the ADMIN role. It does **not** create or use a second database ADMIN, and it intentionally ignores session revocation — including replayed cookies after logout. Never enable it in production.

For real logins, use an account from the seed. Generated team accounts have the TEAM_LEADER role and use the password `SalesPoint@123` (set by `SEED_PASSWORD` in `seed.ts`):

- `teamlead1@salespoint.in` … `teamlead8@salespoint.in`
- `exec1@salespoint.in` … `exec8@salespoint.in`
- `admin@salespoint.in`, `docs@salespoint.in`, `demo@salespoint.in`

`bymeown2@gmail.com` is the bootstrap ADMIN and can access payouts/settings. Its password is **not** stored in the repo.

`AUTH_DEMO_MODE` is read server-side at process start; restart `next dev` after toggling it.

## First ADMIN

There is exactly one ADMIN account. Bootstrap it only if no ADMIN exists:

```bash
npm run db:ensure-admin -- admin@example.com 'a-strong-password' 'Admin Name'
```

Automation can supply `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, and `ADMIN_BOOTSTRAP_NAME` instead of the three arguments; CLI arguments are preferred because they keep the password out of env files.

If an ADMIN already exists, the command reports it and does nothing. To reset that ADMIN's password interactively:

```bash
npm run db:reset-admin-password -- admin@example.com
```

## Signup and roles

Roles are exactly `ADMIN` and `TEAM_LEADER`. Self-service signup (and `auth.registerUser`) always creates a **TEAM_LEADER**; ignore any `role` field sent by the client. ADMIN can only be created via the one-time bootstrap above, and the app enforces a single ADMIN with a partial unique index.

- `ADMIN`: full access to every module, including payouts and settings.
- `TEAM_LEADER`: scoped to their own records (lead ownership, projects, bookings, payments, reports); cannot access payouts settings.

`SIMPLE_UI_ENABLED=true` gives TEAM_LEADER accounts a reduced `/home` experience; ADMIN keeps the full UI.

## Validation

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run check:meta
npm run demo:verify
```

`npm run demo:verify` checks the deterministic dataset, foreign keys, CHECK constraints, and the two-role RBAC/scoping rules against the live database.

Optional HTTP smoke checks (run against a local server, or set `VERIFY_BASE` to a deployed origin):

```bash
$env:VERIFY_EMAIL="bymeown2@gmail.com"; $env:VERIFY_PASSWORD="<real-password>"; npm run verify
$env:VERIFY_EMAIL="teamlead1@salespoint.in"; $env:VERIFY_PASSWORD="SalesPoint@123"; npm run verify:features
```

Both scripts read `VERIFY_EMAIL` and `VERIFY_PASSWORD` from the environment; set them explicitly rather than relying on the legacy defaults. When verifying with `AUTH_DEMO_MODE=true`, set that variable for both the server and the script process.
