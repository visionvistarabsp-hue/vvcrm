# Deployment Guide

## VPS / Node hosting

The app runs as a standard Next.js server. Build with dev dependencies present, then optionally prune them before starting.

```bash
npm ci                       # includes build tooling (TypeScript, Tailwind, ESLint)
npm run db:migrate           # apply schema + constraints
npm run build
npm prune --omit=dev         # optional; next is a runtime dependency
npm run start                # or: npm run start -- -p 3000
```

`npm ci --omit=dev` before `npm run build` will fail because Tailwind/TypeScript/ESLint tooling is a dev dependency. `next` itself is a **runtime** dependency so `npm run start` still works after pruning.

Serve HTTP with your reverse proxy and terminate TLS there. `/api/health` must return `200`.

## Environment

Set production values in `.env` (or your host's secret manager) before building:

- `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct, for migrations); optional `DB_POOL_MAX`
- `AUTH_DEMO_MODE=false` — never enable in production; it bypasses sessions and RBAC
- `SESSION_TTL_DAYS`, `APP_TIMEZONE`, `SIMPLE_UI_ENABLED`, `NEXT_PUBLIC_APP_URL`
- `LOCAL_STORAGE_DIR` or `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL`
- `EMAIL_FROM`, `EMAIL_FROM_NAME`, plus either `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_APP_PASSWORD` or `RESEND_API_KEY`
- `WEBHOOK_SECRET`, `CRON_SECRET`, `SETTINGS_ENCRYPTION_KEY`
- SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_APP_PASSWORD`) is required for login, signup, and password-reset OTP; OTP does not fall back to Resend.
- Optional integrations: `FB_PAGE_ACCESS_TOKEN`, `FB_PAGE_ID`, `META_APP_SECRET`, `META_LEADS_VERIFY_TOKEN`, `META_FB_PAGE_ID`, `IG_BUSINESS_ACCOUNT_ID`, `META_FORM_SOURCES`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `GROQ_API_KEY`, `GROQ_MODEL`, `TALLY_CRM_URL`, `TALLYERP9_AGENT_TOKEN`, `TALLY_HTTP_URL`, `TALLY_COMPANY`, `TALLY_RELEASE`, `TALLY_AGENT_POLL_MS`

## First ADMIN

There is exactly one ADMIN account. Bootstrap it only if no ADMIN exists:

```bash
npm run db:ensure-admin -- admin@example.com 'a-strong-password' 'Admin Name'
```

If an ADMIN already exists, the command reports it and does nothing. PASSWORD is never hardcoded in the repo. Use `npm run db:reset-admin-password -- admin@example.com` (interactive TTY) to rotate it.

## Email delivery

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_APP_PASSWORD`; senders come from `EMAIL_FROM` and `EMAIL_FROM_NAME`. Use a Gmail App Password when `SMTP_HOST=smtp.gmail.com`. If SMTP is unset, set `RESEND_API_KEY` or emails are logged to the console instead of sent.

## Background jobs

Due follow-up jobs are drained by `POST /api/internal/process-queue` (25 per run), which requires `Authorization: Bearer $CRON_SECRET`. Keep `CRON_SECRET` set.

- The repository's GitHub Actions workflow (`.github/workflows/cron-process-queue.yml`) calls this endpoint every five minutes. Configure the repository Actions secret `CRON_SECRET` to match the deployed app and the Actions variable `APP_URL` to the deployed origin (without a trailing slash).
- Scheduled GitHub Actions run from the default branch and may be delayed during high load. On Vercel Pro, you can instead configure a Vercel Cron and disable the GitHub Actions schedule to avoid duplicate invocations.

## Vercel

`vercel.json` sets `framework: "nextjs"`. The queue schedule is handled by GitHub Actions so it also works on Vercel Hobby. Configure all environment variables in the Vercel dashboard, then deploy normally. `next start` is available after `npm run build`; serverless deployments use Next's own handler.

## Simple UI

`SIMPLE_UI_ENABLED=true` redirects TEAM_LEADER accounts to `/home`, which exposes only dashboard, leads, follow-ups, meetings, and bookings. ADMIN keeps full access. This flag does not change API permissions; RBAC remains authoritative.

## QA before go-live

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run check:meta
npm run demo:verify
```

HTTP smoke checks against the deployed origin:

```bash
$env:VERIFY_BASE="https://your-crm.example.com"
$env:VERIFY_EMAIL="bymeown2@gmail.com"; $env:VERIFY_PASSWORD="<real-password>"; npm run verify
$env:VERIFY_EMAIL="teamlead1@salespoint.in"; $env:VERIFY_PASSWORD="<demo-password>"; npm run verify:features
```

Set `VERIFY_EMAIL` / `VERIFY_PASSWORD` explicitly; the script defaults are legacy placeholders. With `AUTH_DEMO_MODE=true`, set the same variable on both server and verifier process and expect replayed post-logout tokens to remain valid (demo bypass).

## Security checklist

- `AUTH_DEMO_MODE=false` in production.
- Rotate `WEBHOOK_SECRET`, `CRON_SECRET`, and `SETTINGS_ENCRYPTION_KEY`.
- Use a dedicated least-privilege Neon role; keep pooled and direct URLs separate.
- Restrict R2 credentials to the single bucket; keep `R2_PUBLIC_URL` empty when documents must be authenticated.
- Never commit `.env`; it is the single local source of app, script, and test configuration.
- Run `npm run db:ensure-admin -- <email> <password> <name>` with a strong password and store it outside the repo.
