import { eq, sql } from 'drizzle-orm';
import { db } from './index';
import { users } from './schema';
import { hashPassword } from '../password';

/**
 * Bootstrap the first ADMIN account. Only succeeds when no ADMIN exists in the
 * system. Uses a transaction-level advisory lock so concurrent bootstrap
 * attempts cannot create multiple ADMIN accounts.
 *
 * After the first ADMIN is established, every subsequent call returns the
 * existing ADMIN without creating a new one — the bootstrap is effectively
 * permanently disabled by the persistent presence of the ADMIN row.
 *
 * No hardcoded credentials: name, email, and password are required parameters.
 */
export async function bootstrapAdminUser(
  email: string,
  password: string,
  name: string,
): Promise<{ id: string; email: string; created: boolean }> {
  const normalized = email.trim().toLowerCase();

  const result = await db.transaction(async (tx) => {
    // Transaction-level advisory lock serializes concurrent bootstrap attempts.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-bootstrap'))`);

    // If any ADMIN already exists, bootstrap is disabled — return it unchanged.
    const existingAdmin = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.role, 'ADMIN'))
      .limit(1);

    if (existingAdmin.length > 0) {
      return { id: existingAdmin[0].id, email: existingAdmin[0].email, created: false };
    }

    // If the given email already exists as a TEAM_LEADER, promote it to ADMIN
    // (only when no ADMIN exists, which we've just confirmed above).
    const existingUser = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${normalized}`)
      .limit(1);

    if (existingUser.length > 0) {
      const [updated] = await tx
        .update(users)
        .set({
          name,
          role: 'ADMIN',
          isActive: true,
          passwordHash: await hashPassword(password),
        })
        .where(eq(users.id, existingUser[0].id))
        .returning({ id: users.id, email: users.email });
      return { id: updated.id, email: updated.email, created: true };
    }

    // Otherwise create a fresh ADMIN account.
    const [created] = await tx
      .insert(users)
      .values({
        name,
        email: normalized,
        passwordHash: await hashPassword(password),
        role: 'ADMIN',
        isActive: true,
      })
      .returning({ id: users.id, email: users.email });

    return { id: created.id, email: created.email, created: true };
  });

  return result;
}
