import { and, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { users, type User } from './db/schema';
import { ROLES, ROLE_PERMISSIONS, type Role } from './constants';
import { ApiError } from './api';
import { verifyPassword } from './password';
import {
  createSession,
  destroySession,
  purgeExpiredSessions,
  readSessionToken,
  resolveSession,
  sessionTtlMs,
  touchSession,
} from './session';

/**
 * Session-based authentication against our own `users` table.
 *
 * The first factor is email + password, followed by an email OTP for every
 * interactive login. The session is an opaque token in an httpOnly cookie
 * backed by the `sessions` table (see ./session.ts).
 */

/** The subset of the user row the app is allowed to see. */
export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  permissions: string[];
  isSuperAdmin: boolean;
};

export const DEMO_EMAIL = 'demo@salespoint.in';

/**
 * Escape hatch for local UI work. Off unless AUTH_DEMO_MODE=true, and it never
 * creates a real session — it only short-circuits the current-user lookup.
 */
export function isDemoMode(): boolean {
  return process.env.AUTH_DEMO_MODE === 'true';
}

/** Synthetic actor used when AUTH_DEMO_MODE=true. Exported for the webhook actor. */
export const demoUser: CurrentUser = (() => {
  const role = ROLES[0]!;
  return {
    id: 'demo',
    name: 'Demo Admin',
    email: DEMO_EMAIL,
    role,
    permissions: ROLE_PERMISSIONS[role] ?? [],
    isSuperAdmin: role === 'ADMIN',
  };
})();

function toCurrentUser(row: Pick<User, 'id' | 'name' | 'email' | 'role'>): CurrentUser {
  const role = (ROLES as readonly string[]).includes(row.role)
    ? (row.role as Role)
    : ROLES[ROLES.length - 1]!;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role,
    permissions: ROLE_PERMISSIONS[role] ?? [],
    isSuperAdmin: role === 'ADMIN',
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Find a user by email, case-insensitively (matches users_email_lower_key). */
export async function findUserByEmail(email: string): Promise<User | null> {
  const needle = normalizeEmail(email);
  if (!needle) return null;
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${needle}`)
    .limit(1);
  return rows[0] ?? null;
}

export async function findUserById(id: string): Promise<User | null> {
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0] ?? null;
}

// ------------------------------------------------------------------
// Authentication
// ------------------------------------------------------------------

export type AuthFailure = 'invalid_credentials' | 'inactive' | 'no_password';

export type AuthResult =
  | { ok: true; user: User }
  | { ok: false; reason: AuthFailure };

/**
 * Verify a password against a stored user row. A missing account and a wrong
 * password are reported identically so the endpoint cannot be used to enumerate
 * registered addresses.
 */
export async function authenticate(email: string, password: string): Promise<AuthResult> {
  const user = await findUserByEmail(email);
  if (!user) {
    // Equalise timing against the "user exists, wrong password" path.
    await verifyPassword(password, null);
    return { ok: false, reason: 'invalid_credentials' };
  }
  if (!user.isActive) return { ok: false, reason: 'inactive' };
  if (!user.passwordHash) {
    // Service accounts (e.g. the Meta webhook bot) have no password and can
    // never authenticate interactively.
    await verifyPassword(password, null);
    return { ok: false, reason: 'no_password' };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return { ok: false, reason: 'invalid_credentials' };
  return { ok: true, user };
}

// ------------------------------------------------------------------
// Session lifecycle
// ------------------------------------------------------------------

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/** Create a session after the caller has verified the user's email OTP. */
export async function createSessionAfterOtp(
  userId: string,
  meta: RequestMeta = {},
): Promise<{ token: string; maxAgeSeconds: number; user: CurrentUser }> {
  const user = await findUserById(userId);
  if (!user || !user.isActive) {
    throw new ApiError(401, 'This account is no longer available', 'ACCOUNT_INACTIVE');
  }

  const session = await createSession(user.id, meta);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await purgeExpiredSessions().catch(() => undefined);

  return {
    token: session.token,
    maxAgeSeconds: session.maxAgeSeconds,
    user: toCurrentUser(user),
  };
}

/** Sign out: delete the session row for the current cookie and clear the cookie. */
export async function logout(): Promise<void> {
  const token = await readSessionToken();
  if (token) await destroySession(token);
}

// ------------------------------------------------------------------
// Current-user resolution
// ------------------------------------------------------------------

/**
 * The authenticated user for this request, or null.
 *
 * Resolves the cookie to a session row and returns the *live* user record, so
 * role changes and deactivation apply immediately. Only meant for the Node
 * runtime (it touches the database).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  if (isDemoMode()) return demoUser;

  const token = await readSessionToken();
  if (!token) return null;

  const session = await resolveSession(token);
  if (!session) return null;

  const row = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(and(eq(users.id, session.userId), eq(users.isActive, true)))
    .limit(1);

  const user = row[0];
  if (!user) return null;

  // Sliding expiry: only worth a write for sessions well inside their window.
  const remainingMs = session.expiresAt.getTime() - Date.now();
  if (remainingMs < sessionTtlMs() / 2) {
    await touchSession(session.id).catch(() => undefined);
  }

  return toCurrentUser(user);
}

/** Like getCurrentUser, but throws 401 instead of returning null. */
export async function requireUserOrThrow(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, 'Authentication required', 'UNAUTHENTICATED');
  return user;
}
