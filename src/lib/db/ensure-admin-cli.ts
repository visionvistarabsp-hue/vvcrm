/**
 * Standalone, one-time bootstrap of the first ADMIN account.
 * Run with:  npm run db:ensure-admin -- <email> <password> <name>
 *
 * Requires email, password, and name as arguments (or ADMIN_BOOTSTRAP_EMAIL,
 * ADMIN_BOOTSTRAP_PASSWORD, ADMIN_BOOTSTRAP_NAME env vars). No hardcoded
 * credentials are used.
 *
 * Safe to run repeatedly — if an ADMIN already exists, the bootstrap reports
 * the existing account and does not create another.
 */
import { pool } from './index';
import { bootstrapAdminUser } from './ensure-admin';

function envOrArg(name: string, idx: number): string | undefined {
  return process.env[name] ?? process.argv[idx];
}

async function main() {
  const email = envOrArg('ADMIN_BOOTSTRAP_EMAIL', 2);
  const password = envOrArg('ADMIN_BOOTSTRAP_PASSWORD', 3);
  const name = envOrArg('ADMIN_BOOTSTRAP_NAME', 4);

  if (!email || !password || !name) {
    console.error(
      'Usage: npm run db:ensure-admin -- <email> <password> <name>',
      '',
      'Or set ADMIN_BOOTSTRAP_EMAIL, ADMIN_BOOTSTRAP_PASSWORD, ADMIN_BOOTSTRAP_NAME',
    );
    process.exit(1);
  }

  const result = await bootstrapAdminUser(email, password, name);
  if (result.created) {
    console.log(`Created first ADMIN account: ${result.email}`);
    console.log(`  Sign in at /login with ${result.email}`);
  } else {
    console.log(`ADMIN account already exists: ${result.email}`);
    console.log('  Bootstrap is disabled — no additional ADMIN can be created.');
  }
  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed to bootstrap admin user:', err);
  process.exit(1);
});
