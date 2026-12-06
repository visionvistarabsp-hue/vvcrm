import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const select = vi.fn();
const update = vi.fn();
const insert = vi.fn();
const deleteRows = vi.fn();
const authenticate = vi.fn();
const createSessionAfterOtp = vi.fn();
const resolveSmtpConfig = vi.fn();
const sendEmailViaSmtp = vi.fn();

vi.mock('@/lib/db', () => ({ db: { select, update, insert, delete: deleteRows } }));
vi.mock('@/lib/auth', () => ({
  authenticate,
  createSessionAfterOtp,
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  normalizeEmail: (email: string) => email.trim().toLowerCase(),
}));
vi.mock('@/lib/resend', () => ({
  resolveSmtpConfig,
  sendEmailViaSmtp,
}));

const { beginLoginOtp, completeLoginOtp, completeSignupOtp, hashOtpCode } = await import('@/lib/auth-otp');

function selectChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = () => chain;
  chain.limit = () => chain;
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function updateChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  chain.set = () => chain;
  chain.where = () => chain;
  chain.returning = () => chain;
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function mutationChain(rows: unknown[] = [], onValues?: (value: unknown) => void) {
  const chain: Record<string, unknown> = {};
  chain.set = () => chain;
  chain.where = () => chain;
  chain.values = (value: unknown) => {
    onValues?.(value);
    return chain;
  };
  chain.onConflictDoNothing = () => chain;
  chain.returning = () => chain;
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function challenge(overrides: Record<string, unknown> = {}) {
  const id = 'a4d33653-57ee-47a2-9244-42c39eb6271f';
  return {
    id,
    email: 'user@example.com',
    purpose: 'LOGIN',
    codeHash: hashOtpCode(id, '004219'),
    userId: 'user-1',
    name: null,
    passwordHash: null,
    ip: null,
    attempts: 0,
    expiresAt: new Date(Date.now() + 60_000),
    consumedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'a'.repeat(64);
});

afterEach(() => {
  delete process.env.SETTINGS_ENCRYPTION_KEY;
  vi.clearAllMocks();
});

describe('login OTP verification', () => {
  it('rejects expired codes without creating a session', async () => {
    select.mockReturnValue(selectChain([challenge({ expiresAt: new Date(Date.now() - 1) })]));

    await expect(completeLoginOtp('a4d33653-57ee-47a2-9244-42c39eb6271f', '004219'))
      .rejects.toMatchObject({ code: 'INVALID_OTP' });

    expect(update).not.toHaveBeenCalled();
    expect(createSessionAfterOtp).not.toHaveBeenCalled();
  });

  it('records incorrect attempts and never creates a session for a wrong code', async () => {
    select.mockReturnValue(selectChain([challenge()]));
    update.mockReturnValue(updateChain([]));

    await expect(completeLoginOtp('a4d33653-57ee-47a2-9244-42c39eb6271f', '999999'))
      .rejects.toMatchObject({ code: 'INVALID_OTP' });

    expect(update).toHaveBeenCalledOnce();
    expect(createSessionAfterOtp).not.toHaveBeenCalled();
  });

  it('consumes a valid code before creating the session and rejects replay', async () => {
    const challengeId = 'a4d33653-57ee-47a2-9244-42c39eb6271f';
    select.mockReturnValueOnce(selectChain([challenge()]));
    update.mockReturnValueOnce(updateChain([{ id: challengeId }]));
    createSessionAfterOtp.mockResolvedValue({ token: 'session' });

    await expect(completeLoginOtp(challengeId, '004219')).resolves.toEqual({ token: 'session' });
    expect(update).toHaveBeenCalledOnce();
    expect(createSessionAfterOtp).toHaveBeenCalledWith('user-1', {});

    select.mockReturnValueOnce(selectChain([challenge({ consumedAt: new Date() })]));
    await expect(completeLoginOtp(challengeId, '004219')).rejects.toMatchObject({ code: 'INVALID_OTP' });
    expect(createSessionAfterOtp).toHaveBeenCalledOnce();
  });

  it('creates a TEAM_LEADER account only after consuming a valid signup code', async () => {
    const challengeId = 'a4d33653-57ee-47a2-9244-42c39eb6271f';
    const signupChallenge = challenge({
      purpose: 'SIGNUP',
      userId: null,
      name: 'New User',
      passwordHash: 'scrypt-hash',
    });
    select.mockReturnValueOnce(selectChain([signupChallenge]));
    update.mockReturnValueOnce(updateChain([{ id: challengeId }]));
    const insertedUsers: Record<string, unknown>[] = [];
    insert.mockReturnValueOnce(mutationChain(
      [{ id: 'user-2', email: 'user@example.com', role: 'TEAM_LEADER' }],
      (value) => insertedUsers.push(value as Record<string, unknown>),
    ));
    createSessionAfterOtp.mockResolvedValue({ token: 'signup-session' });

    await expect(completeSignupOtp(challengeId, '004219')).resolves.toEqual({ token: 'signup-session' });

    expect(insertedUsers[0]).toMatchObject({
      name: 'New User',
      email: 'user@example.com',
      passwordHash: 'scrypt-hash',
      role: 'TEAM_LEADER',
    });
    expect(createSessionAfterOtp).toHaveBeenCalledWith('user-2', {});
  });

  it('sends login codes through SMTP and stores only an HMAC digest', async () => {
    const smtp = {
      host: 'smtp.example.com',
      port: 465,
      secure: true,
      user: 'crm@example.com',
      appPassword: 'smtp-app-password',
      fromEmail: 'crm@example.com',
      fromName: 'CRM',
    };
    authenticate.mockResolvedValue({
      ok: true,
      user: { id: 'user-1', email: 'user@example.com', role: 'TEAM_LEADER' },
    });
    resolveSmtpConfig.mockResolvedValue(smtp);
    sendEmailViaSmtp.mockResolvedValue({ id: 'mail-1' });
    select
      .mockReturnValueOnce(selectChain([{ count: '0' }]))
      .mockReturnValueOnce(selectChain([]));
    deleteRows.mockReturnValueOnce(mutationChain());
    update.mockReturnValueOnce(mutationChain());
    const insertedChallenges: Record<string, unknown>[] = [];
    insert.mockReturnValueOnce(mutationChain([], (value) => {
      insertedChallenges.push(value as Record<string, unknown>);
    }));

    const result = await beginLoginOtp('user@example.com', 'Password123!', null);

    expect(result.challengeId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(resolveSmtpConfig).toHaveBeenCalledOnce();
    expect(sendEmailViaSmtp).toHaveBeenCalledOnce();
    const sentMessage = sendEmailViaSmtp.mock.calls[0]?.[1] as { text: string };
    const code = sentMessage.text.match(/\b(\d{6})\b/)?.[1];
    expect(code).toBeDefined();
    if (!code) throw new Error('SMTP message did not contain a six-digit OTP');
    expect(insertedChallenges[0]?.codeHash).toBe(hashOtpCode(result.challengeId, code));
    expect(insertedChallenges[0]).not.toHaveProperty('code');
    expect(sendEmailViaSmtp).toHaveBeenCalledWith(
      smtp,
      expect.objectContaining({ to: 'user@example.com', subject: expect.any(String) }),
    );
  });

  it('fails closed when SMTP is missing instead of falling back to another provider', async () => {
    authenticate.mockResolvedValue({
      ok: true,
      user: { id: 'user-1', email: 'user@example.com', role: 'TEAM_LEADER' },
    });
    resolveSmtpConfig.mockResolvedValue(null);

    await expect(beginLoginOtp('user@example.com', 'Password123!', null))
      .rejects.toMatchObject({ code: 'SMTP_NOT_CONFIGURED' });

    expect(sendEmailViaSmtp).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });
});
