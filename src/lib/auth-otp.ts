import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { authOtpChallenges, sessions, users, type AuthOtpPurpose } from './db/schema';
import { ApiError } from './api';
import {
  authenticate,
  createSessionAfterOtp,
  findUserByEmail,
  findUserById,
  normalizeEmail,
  type RequestMeta,
} from './auth';
import { checkPasswordPolicy, hashPassword } from './password';
import { resolveSmtpConfig, sendEmailViaSmtp, type SmtpConfig } from './resend';
import { isSecretEncryptionConfigured } from './secrets';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_RATE_WINDOW_MS = 60 * 60 * 1000;
const OTP_HISTORY_MS = 24 * 60 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_EMAIL_REQUESTS_PER_HOUR = 5;
const OTP_MAX_IP_REQUESTS_PER_HOUR = 20;

const INVALID_OTP = 'Invalid or expired verification code';

function otpPepper(): string {
  const key = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!key || !isSecretEncryptionConfigured()) {
    throw new ApiError(
      503,
      'Secure OTP verification is not configured. Set SETTINGS_ENCRYPTION_KEY before enabling email verification.',
      'OTP_NOT_CONFIGURED',
    );
  }
  return key;
}

export function hashOtpCode(challengeId: string, code: string): string {
  return createHmac('sha256', otpPepper()).update(`${challengeId}\0${code}`).digest('hex');
}

function hashesMatch(stored: string, candidate: string): boolean {
  const expected = Buffer.from(stored, 'hex');
  const actual = Buffer.from(candidate, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function smtpConfigOrThrow(): Promise<SmtpConfig> {
  const config = await resolveSmtpConfig();
  if (!config) {
    throw new ApiError(
      503,
      'SMTP email is not configured. Configure SMTP in CRM settings or set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_APP_PASSWORD.',
      'SMTP_NOT_CONFIGURED',
    );
  }
  return config;
}

async function enforceRequestLimits(email: string, purpose: AuthOtpPurpose, ip: string | null): Promise<void> {
  const now = Date.now();
  const oneHourAgo = new Date(now - OTP_RATE_WINDOW_MS);
  const cooldownStart = new Date(now - OTP_RESEND_COOLDOWN_MS);

  const [emailCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(authOtpChallenges)
    .where(and(
      eq(authOtpChallenges.email, email),
      eq(authOtpChallenges.purpose, purpose),
      gt(authOtpChallenges.createdAt, oneHourAgo),
    ));

  if (Number(emailCount?.count ?? 0) >= OTP_MAX_EMAIL_REQUESTS_PER_HOUR) {
    throw new ApiError(429, 'Too many verification requests. Try again later.', 'OTP_RATE_LIMITED');
  }

  const [recent] = await db
    .select({ id: authOtpChallenges.id })
    .from(authOtpChallenges)
    .where(and(
      eq(authOtpChallenges.email, email),
      eq(authOtpChallenges.purpose, purpose),
      gt(authOtpChallenges.createdAt, cooldownStart),
    ))
    .limit(1);

  if (recent) {
    throw new ApiError(429, 'Please wait one minute before requesting another code.', 'OTP_COOLDOWN');
  }

  if (ip) {
    const [ipCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(authOtpChallenges)
      .where(and(
        eq(authOtpChallenges.ip, ip),
        gt(authOtpChallenges.createdAt, oneHourAgo),
      ));

    if (Number(ipCount?.count ?? 0) >= OTP_MAX_IP_REQUESTS_PER_HOUR) {
      throw new ApiError(429, 'Too many verification requests. Try again later.', 'OTP_RATE_LIMITED');
    }
  }
}

async function sendOtpEmail(
  config: SmtpConfig,
  email: string,
  purpose: AuthOtpPurpose,
  code: string,
): Promise<void> {
  const action = purpose === 'LOGIN'
    ? 'sign in'
    : purpose === 'SIGNUP'
      ? 'verify your new account'
      : 'reset your password';

  await sendEmailViaSmtp(config, {
    to: email,
    subject: 'Your SalesPoint CRM verification code',
    text: `Use ${code} to ${action}. This code expires in 10 minutes and can only be used once. If you did not request this, you can ignore this email.`,
    html: `<p>Use this code to ${action}:</p><p style="font-size:24px;font-weight:700;letter-spacing:6px">${code}</p><p>This code expires in 10 minutes and can only be used once. If you did not request this, you can ignore this email.</p>`,
  });
}

async function issueChallenge(input: {
  email: string;
  purpose: AuthOtpPurpose;
  ip: string | null;
  smtp: SmtpConfig;
  deliverEmail: boolean;
  rateLimitChecked?: boolean;
  userId?: string | null;
  name?: string | null;
  passwordHash?: string | null;
}): Promise<string> {
  if (!input.rateLimitChecked) {
    await enforceRequestLimits(input.email, input.purpose, input.ip);
  }

  const now = new Date();
  await db
    .delete(authOtpChallenges)
    .where(lt(authOtpChallenges.createdAt, new Date(now.getTime() - OTP_HISTORY_MS)));
  await db
    .update(authOtpChallenges)
    .set({ consumedAt: now })
    .where(and(
      eq(authOtpChallenges.email, input.email),
      eq(authOtpChallenges.purpose, input.purpose),
      isNull(authOtpChallenges.consumedAt),
    ));

  const id = randomUUID();
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  await db.insert(authOtpChallenges).values({
    id,
    email: input.email,
    purpose: input.purpose,
    codeHash: hashOtpCode(id, code),
    userId: input.userId ?? null,
    name: input.name ?? null,
    passwordHash: input.passwordHash ?? null,
    ip: input.ip,
    expiresAt: new Date(now.getTime() + OTP_TTL_MS),
  });

  if (input.deliverEmail) {
    try {
      await sendOtpEmail(input.smtp, input.email, input.purpose, code);
    } catch (error) {
      await db
        .update(authOtpChallenges)
        .set({ consumedAt: new Date() })
        .where(eq(authOtpChallenges.id, id));
      console.error('[auth-otp] SMTP delivery failed', error);
      throw new ApiError(
        503,
        'Could not send the verification code through SMTP. Check the SMTP settings and try again.',
        'OTP_DELIVERY_FAILED',
      );
    }
  }

  return id;
}

async function consumeChallenge(id: string, purpose: AuthOtpPurpose, code: string) {
  const [challenge] = await db
    .select()
    .from(authOtpChallenges)
    .where(and(eq(authOtpChallenges.id, id), eq(authOtpChallenges.purpose, purpose)))
    .limit(1);

  const now = new Date();
  if (
    !challenge ||
    challenge.consumedAt ||
    challenge.expiresAt <= now ||
    challenge.attempts >= OTP_MAX_ATTEMPTS
  ) {
    throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
  }

  const candidate = hashOtpCode(id, code);
  if (!hashesMatch(challenge.codeHash, candidate)) {
    await db
      .update(authOtpChallenges)
      .set({ attempts: sql`${authOtpChallenges.attempts} + 1` })
      .where(and(
        eq(authOtpChallenges.id, id),
        eq(authOtpChallenges.purpose, purpose),
        isNull(authOtpChallenges.consumedAt),
        gt(authOtpChallenges.expiresAt, now),
        lt(authOtpChallenges.attempts, OTP_MAX_ATTEMPTS),
      ));
    throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
  }

  const [consumed] = await db
    .update(authOtpChallenges)
    .set({ consumedAt: now })
    .where(and(
      eq(authOtpChallenges.id, id),
      eq(authOtpChallenges.purpose, purpose),
      eq(authOtpChallenges.codeHash, challenge.codeHash),
      isNull(authOtpChallenges.consumedAt),
      gt(authOtpChallenges.expiresAt, now),
      lt(authOtpChallenges.attempts, OTP_MAX_ATTEMPTS),
    ))
    .returning({ id: authOtpChallenges.id });

  if (!consumed) throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
  return challenge;
}

export async function beginLoginOtp(
  email: string,
  password: string,
  selectedRole: 'ADMIN' | 'TEAM_LEADER' | null,
  meta: RequestMeta = {},
): Promise<{ challengeId: string }> {
  const result = await authenticate(email, password);
  if (!result.ok) {
    const message = result.reason === 'inactive'
      ? 'This account has been deactivated'
      : 'Invalid email or password';
    throw new ApiError(
      401,
      message,
      result.reason === 'inactive' ? 'ACCOUNT_INACTIVE' : 'INVALID_CREDENTIALS',
    );
  }

  if (selectedRole && result.user.role !== selectedRole) {
    throw new ApiError(
      401,
      `Account is registered as a ${result.user.role === 'ADMIN' ? 'Admin' : 'Team Leader'}, not a ${selectedRole === 'ADMIN' ? 'Admin' : 'Team Leader'}`,
      'ROLE_MISMATCH',
    );
  }

  const smtp = await smtpConfigOrThrow();
  const challengeId = await issueChallenge({
    email: normalizeEmail(result.user.email),
    purpose: 'LOGIN',
    userId: result.user.id,
    ip: meta.ip ?? null,
    smtp,
    deliverEmail: true,
  });
  return { challengeId };
}

export async function completeLoginOtp(
  challengeId: string,
  code: string,
  meta: RequestMeta = {},
) {
  const challenge = await consumeChallenge(challengeId, 'LOGIN', code);
  if (!challenge.userId) throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
  return createSessionAfterOtp(challenge.userId, meta);
}

export async function beginSignupOtp(input: {
  name: string;
  email: string;
  password: string;
}, ip: string | null): Promise<{ challengeId: string }> {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  if (name.length < 2) throw new ApiError(422, 'Name must be at least 2 characters', 'INVALID_NAME');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(422, 'Enter a valid email address', 'INVALID_EMAIL');
  }
  const policyError = checkPasswordPolicy(input.password);
  if (policyError) throw new ApiError(422, policyError, 'WEAK_PASSWORD');

  await enforceRequestLimits(email, 'SIGNUP', ip);
  if (await findUserByEmail(email)) {
    throw new ApiError(409, 'An account with that email already exists', 'EMAIL_TAKEN');
  }

  const smtp = await smtpConfigOrThrow();
  const passwordHash = await hashPassword(input.password);
  const challengeId = await issueChallenge({
    email,
    purpose: 'SIGNUP',
    ip,
    smtp,
    deliverEmail: true,
    rateLimitChecked: true,
    name,
    passwordHash,
  });
  return { challengeId };
}

export async function completeSignupOtp(
  challengeId: string,
  code: string,
  meta: RequestMeta = {},
) {
  const challenge = await consumeChallenge(challengeId, 'SIGNUP', code);
  if (!challenge.name || !challenge.passwordHash) {
    throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
  }

  const [user] = await db
    .insert(users)
    .values({
      name: challenge.name,
      email: challenge.email,
      passwordHash: challenge.passwordHash,
      role: 'TEAM_LEADER',
    })
    .onConflictDoNothing()
    .returning();

  if (!user) {
    throw new ApiError(409, 'An account with that email already exists', 'EMAIL_TAKEN');
  }

  return createSessionAfterOtp(user.id, meta);
}

export async function beginPasswordResetOtp(emailInput: string, ip: string | null) {
  const email = normalizeEmail(emailInput);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(422, 'Enter a valid email address', 'INVALID_EMAIL');
  }

  await enforceRequestLimits(email, 'PASSWORD_RESET', ip);
  const smtp = await smtpConfigOrThrow();
  const user = await findUserByEmail(email);
  const resettableUser = user?.isActive && user.passwordHash ? user : null;
  const challengeId = await issueChallenge({
    email,
    purpose: 'PASSWORD_RESET',
    userId: resettableUser?.id ?? null,
    ip,
    smtp,
    deliverEmail: Boolean(resettableUser),
    rateLimitChecked: true,
  });

  return {
    challengeId,
    message: 'If an active account exists for this email, a verification code has been sent.',
  };
}

export async function completePasswordResetOtp(
  challengeId: string,
  code: string,
  newPassword: string,
): Promise<void> {
  const policyError = checkPasswordPolicy(newPassword);
  if (policyError) throw new ApiError(422, policyError, 'WEAK_PASSWORD');

  const challenge = await consumeChallenge(challengeId, 'PASSWORD_RESET', code);
  if (!challenge.userId) throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');

  const passwordHash = await hashPassword(newPassword);
  const userId = challenge.userId;
  const now = new Date();
  const [updated] = await db.transaction(async (tx) => {
    const rows = await tx
      .update(users)
      .set({ passwordHash, updatedAt: now })
      .where(and(eq(users.id, userId), eq(users.isActive, true)))
      .returning({ id: users.id });
    if (!rows[0]) return [undefined];

    await tx
      .update(authOtpChallenges)
      .set({ consumedAt: now })
      .where(and(
        eq(authOtpChallenges.userId, userId),
        eq(authOtpChallenges.purpose, 'LOGIN'),
        isNull(authOtpChallenges.consumedAt),
      ));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return rows;
  });

  if (!updated) throw new ApiError(400, INVALID_OTP, 'INVALID_OTP');
}
