import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Gmail SMTP sender resolution.
 *
 * The active ADMIN's database email must be used as the sender for
 * notification mail (so From === To), with `SMTP_USER` as the fallback when no
 * ADMIN row exists. These tests pin that precedence and the validation rules
 * that make `resolveSmtpConfig` degrade to `null` instead of throwing.
 */
const h = vi.hoisted(() => ({
  integrationsFindFirst: vi.fn(async (..._a: unknown[]) => undefined),
  usersFindFirst: vi.fn(async (..._a: unknown[]) => undefined as { email: string } | undefined),
  getSetting: vi.fn(async (_key: string, fallback = '') => fallback),
}));

vi.mock('@/lib/db', () => ({
  db: {
    query: {
      integrations: { findFirst: (...a: unknown[]) => h.integrationsFindFirst(...a) },
      users: { findFirst: (...a: unknown[]) => h.usersFindFirst(...a) },
    },
  },
}));

vi.mock('@/lib/settings', () => ({
  getSetting: (...a: unknown[]) => h.getSetting(...(a as [string, string?])),
}));

vi.mock('@/lib/secrets', () => ({
  looksEncrypted: (value: string) => typeof value === 'string' && value.startsWith('enc:'),
  decryptSecret: (value: string) => value.replace(/^enc:/, ''),
}));

const { resolveSmtpConfig, missingEmailEnvVars } = await import('@/lib/resend');

const ENV_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_APP_PASSWORD', 'EMAIL_FROM', 'RESEND_API_KEY'] as const;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  h.integrationsFindFirst.mockReset();
  h.integrationsFindFirst.mockResolvedValue(undefined);
  h.usersFindFirst.mockReset();
  h.usersFindFirst.mockResolvedValue(undefined);
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('resolveSmtpConfig', () => {
  it('uses the active ADMIN database email as the sender', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';
    h.usersFindFirst.mockResolvedValue({ email: 'admin@gmail.com' });

    await expect(resolveSmtpConfig()).resolves.toMatchObject({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: 'admin@gmail.com',
      fromEmail: 'admin@gmail.com',
    });
  });

  it('falls back to SMTP_USER when no ADMIN email is stored', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';
    h.usersFindFirst.mockResolvedValue(undefined);

    await expect(resolveSmtpConfig()).resolves.toMatchObject({ fromEmail: 'admin@gmail.com' });
  });

  it('ignores an invalid ADMIN email and falls back to SMTP_USER', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';
    h.usersFindFirst.mockResolvedValue({ email: 'not-an-email' });

    await expect(resolveSmtpConfig()).resolves.toMatchObject({ fromEmail: 'admin@gmail.com' });
  });

  it('treats port 587 as STARTTLS (not implicit TLS)', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';

    await expect(resolveSmtpConfig()).resolves.toMatchObject({ port: 587, secure: false });
  });

  it('returns null when the SMTP host is missing', async () => {
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';

    await expect(resolveSmtpConfig()).resolves.toBeNull();
  });

  it('returns null when the SMTP user is missing', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';

    await expect(resolveSmtpConfig()).resolves.toBeNull();
  });

  it('returns null when the app password is missing', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_USER = 'admin@gmail.com';

    await expect(resolveSmtpConfig()).resolves.toBeNull();
  });

  it('returns null for an out-of-range port', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '70000';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';

    await expect(resolveSmtpConfig()).resolves.toBeNull();
  });
});

describe('missingEmailEnvVars', () => {
  it('names every unset SMTP/Resend variable', () => {
    expect(missingEmailEnvVars()).toEqual([
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_APP_PASSWORD',
      'RESEND_API_KEY',
    ]);
  });

  it('is empty when a full SMTP config is present', () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_USER = 'admin@gmail.com';
    process.env.SMTP_APP_PASSWORD = 'app-password';

    expect(missingEmailEnvVars()).toEqual([]);
  });
});