import { db, pool } from '../src/lib/db/index';
import { projects, projectEntries } from '../src/lib/db/schema';
import { sql } from 'drizzle-orm';

async function main() {
  // 1. Current project assignments (visible/non-archived)
  const rows = await db.execute(sql`
    SELECT code, name, salesperson_id, (metadata->>'archived') AS archived
    FROM projects
    WHERE (metadata->>'archived') IS DISTINCT FROM 'true'
    ORDER BY name
  `);
  console.log('=== CURRENT PROJECT ASSIGNMENTS (visible) ===');
  for (const p of rows.rows as any[]) {
    console.log(`  ${p.code} | ${p.name} | salesperson_id=${p.salesperson_id ?? 'NULL (unassigned)'} | archived=${p.archived}`);
  }

  // 2. Check project_entries created_by_id for any existing entries
  const entries = await db.execute(sql`
    SELECT pe.id, pe.project_id, pe.customer_name, pe.created_by_id, p.name as project_name
    FROM project_entries pe
    JOIN projects p ON p.id = pe.project_id
    ORDER BY pe.created_at
  `);
  console.log(`\n=== PROJECT ENTRIES (${entries.rows.length}) ===')`);
  for (const e of entries.rows as any[]) {
    console.log(`  entry=${e.id} | project=${e.project_name} | customer=${e.customer_name} | created_by_id=${e.created_by_id ?? 'NULL'}`);
  }

  // 3. Show all TEAM_LEADER user IDs for cross-reference
  const { users } = await import('../src/lib/db/schema');
  const teamLeaders = await db.query.users.findMany({
    where: sql`${users.role} = 'TEAM_LEADER'`,
    columns: { id: true, name: true, email: true },
  });
  console.log('\n=== TEAM_LEADER USER IDS ===');
  for (const u of teamLeaders) {
    console.log(`  ${u.name} (${u.email}) id=${u.id}`);
  }

  await pool.end();
}

main().catch((e) => { console.error('FAIL:', e); process.exit(1); });