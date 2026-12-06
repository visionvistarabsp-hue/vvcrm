# Single `.env` Configuration Design

## Goal

Make `.env` the only configuration file for development, scripts, and tests. Any key or token the user adds to `.env` must apply everywhere without copying it into another env file.

## Decisions

- Keep exactly one environment file: `.env` at the project root.
- Preserve every existing real value in `.env`.
- Merge into `.env` any keys declared in `.env.example` and `.env.test.example` that are not already present; add missing keys with empty values.
- Delete `.env.example`, `.env.test.example`, and `.env.tmp`.
- Update `.gitignore` to ignore `.env*` with no exceptions.
- Update npm scripts to use `--env-file=.env` instead of `--env-file-if-exists=.env`.
- Update Vitest to load `.env` directly.
- Use `DATABASE_URL` from `.env` for tests. Keep `TEST_DATABASE_URL` optional as an explicit override; if absent, the existing integration test falls back to `DATABASE_URL`.
- Change the DB error message to instruct the user to configure `.env`.
- Rewrite the env coverage test to validate `.env` as the single source of truth.
- Update docs and local prompt text so they no longer instruct copying templates.
- Do not print or commit `.env` values.

## Components

- `.env`: single source of truth; contains all runtime, script, and test keys.
- `package.json`: all DB/demo scripts load `.env`.
- `vitest.config.ts`: loads `.env` with `dotenv/config` and does not override `DATABASE_URL` with a dummy value.
- `src/tests/envExample.test.ts`: updated to single-env coverage; reads `.env`.
- `src/tests/integration/auth-workflow.test.ts`: uses `TEST_DATABASE_URL || DATABASE_URL`.
- `src/lib/db/index.ts`: updated error message.
- Docs and `OPENCODE_PROMPT.md`: single-file instructions.
- `.gitignore`: ignore all `.env*`.

## Data Flow

`process.env` is populated from `.env` for Next.js, npm scripts, standalone tsx scripts, Vitest, and integration tests. No secondary env file is read. If a key is missing, add it once to `.env`.

## Error Handling

- Missing `.env` or `DATABASE_URL`: fail with a message naming `.env`.
- Missing optional keys: keep current behavior; empty values remain empty.
- Integration tests: if no database URL is configured or reachable, skip database tests gracefully.

## Verification

- `.env` has all required keys; existing values unchanged.
- No `.env.example`, `.env.test.example`, or `.env.tmp` remains.
- Typecheck, lint, full Vitest suite, build, and `check:meta` pass.
- Demo DB checks are not treated as a regression because demo data was intentionally deleted; report that separately.

## Out of Scope

- Reseeding demo data.
- Rotating secrets.
- Committing `.env`.
- Changing platform-level deployment secret configuration outside this repository.
