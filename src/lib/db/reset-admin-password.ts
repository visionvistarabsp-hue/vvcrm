/**
 * Reset the password of the existing ADMIN account by email.
 * Run with:  npm run db:reset-admin-password -- <email>
 *
 * Prompts for the new password interactively (input is not echoed, so it is
 * never written to shell history or visible in process arguments).
 *
 * Only updates the ADMIN's passwordHash and updatedAt. Does not create another
 * ADMIN, change any role, or touch CRM data. Requires exactly one ADMIN to
 * already exist and the supplied email to match that ADMIN.
 *
 * Hashes with the same scrypt-based method used by login authentication
 * (src/lib/password.ts), so the new password works immediately at /login.
 */
import { pool } from './index';
import { db } from './index';
import { users } from './index';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../password';
import { checkPasswordPolicy } from '../password-policy';

function readPassword(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error('Interactive terminal required for password prompt'));
      return;
    }
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    let input = '';
    const onData = (chunk: Buffer) => {
      const char = chunk.toString();
      if (char === '\r' || char === '\n') {
        stdin.removeListener('data', onData);
        stdin.setRawMode(false);
        stdin.pause();
        process.stdout.write('\n');
        resolve(input);
      } else if (char === '\u0003') {
        // Ctrl+C
        stdin.removeListener('data', onData);
        stdin.setRawMode(false);
        stdin.pause();
        process.stdout.write('\n');
        process.exit(130);
      } else if (char === '\u007f' || char === '\b') {
        // Backspace
        if (input.length > 0) {
          input = input.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else if (char.length === 1 && char >= ' ') {
        input += char;
        process.stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const email = process.argv[2] ?? process.env.ADMIN_RESET_EMAIL;
  if (!email) {
    console.error('Usage: npm run db:reset-admin-password -- <email>');
    console.error('   or: ADMIN_RESET_EMAIL=<email> npm run db:reset-admin-password');
    process.exit(1);
  }

  const normalized = email.trim().toLowerCase();

  // Confirm exactly one ADMIN exists and that its email matches the argument.
  const [admin] = await db
    .select({ id: users.id, email: users.email, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.role, 'ADMIN'))
    .limit(1);

  if (!admin) {
    console.error('No ADMIN account exists in the database.');
    console.error('Create one first with: npm run db:ensure-admin -- <email> <password> <name>');
    process.exit(1);
  }

  if (admin.email.toLowerCase() !== normalized) {
    console.error(`The existing ADMIN account is registered under ${admin.email}.`);
    console.error('Refusing to reset a different email to avoid creating a second ADMIN.');
    process.exit(1);
  }

  if (!admin.isActive) {
    console.error(`ADMIN account ${admin.email} is inactive.`);
    process.exit(1);
  }

  // Prompt interactively for the new password and confirmation.
  const password = await readPassword('Enter new ADMIN password: ');
  const confirm = await readPassword('Confirm new ADMIN password: ');

  if (!password) {
    console.error('\nPassword must not be empty.');
    process.exit(1);
  }

  if (password !== confirm) {
    console.error('\nPasswords do not match. Aborted.');
    process.exit(1);
  }

  const policy = checkPasswordPolicy(password);
  if (policy) {
    console.error(`\n${policy}`);
    process.exit(1);
  }

  // Hash using the exact authentication-compatible scrypt method.
  const passwordHash = await hashPassword(password);

  // Update only the password hash and the update timestamp.
  const [updated] = await db
    .update(users)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(users.id, admin.id))
    .returning({ id: users.id, email: users.email, role: users.role });

  console.log(`\nPassword reset successful for ADMIN account: ${updated.email}`);
  console.log(`  Role: ${updated.role} (unchanged)`);
  console.log(`  Sign in at /login with ${updated.email}`);

  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed to reset admin password:', err.message);
  process.exit(1);
});
