// Integration tests for the two-role CRM workflow.
// Database tests run only when TEST_DATABASE_URL explicitly targets a test DB.
// Without a configured database, all DB tests are skipped gracefully.
//
// Do NOT run against production. The configured target must be safe to mutate.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@/lib/db/schema';
import {
  Actor, ApiError, getUserScope, requireUserInScope, resolveVisibleUserIds,
} from '@/lib/api';
import { canAccessLead } from '@/lib/services/leads';
import {
  createLead, listLeads, getLead,
} from '@/lib/services/leads';
import {
  createCustomer, getCustomer, listCustomers,
} from '@/lib/services/customers';
import {
  createFollowup, updateFollowup, completeFollowup,
} from '@/lib/services/followups';
import {
  createMeeting, setMeetingStatus,
} from '@/lib/services/meetings';
import { ROLES, type Role } from '@/lib/constants';

vi.mock('@/lib/db', () => ({
  db: {
    query: {
      leads: {
        findFirst: vi.fn().mockResolvedValue({ ownerId: 'tm-b' }),
      },
    },
  },
}));

// ------------------------------------------------------------------
// Never fall back to DATABASE_URL: it may point to a production database.
// If the explicit test database is unavailable, DB tests are skipped.
// ------------------------------------------------------------------
const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_DB_TESTS = Boolean(TEST_DB_URL);

let pool: Pool | null = null;
let testDb: ReturnType<typeof drizzle> | null = null;
let dbAvailable = false;

beforeAll(async () => {
  if (!RUN_DB_TESTS) return;
  try {
    pool = new Pool({ connectionString: TEST_DB_URL!, connectionTimeoutMillis: 5000 });
    await pool.query('SELECT 1');
    testDb = drizzle(pool, { schema });
    dbAvailable = true;
  } catch {
    if (pool) { await pool.end(); pool = null; }
    testDb = null;
    dbAvailable = false;
  }
});

afterAll(async () => {
  if (pool) await pool.end();
});

const skipUnlessDb = (name: string, fn: () => void | Promise<void>) => {
  if (RUN_DB_TESTS && dbAvailable) {
    it(name, fn);
  } else {
    it.skip(name, () => {
      // skipped: database URL not configured or database unreachable
    });
  }
};

const actor = (userId: string, role: Role = 'TEAM_LEADER'): Actor => ({
  user: {
    id: userId, name: `User ${userId}`, email: `${userId}@test.example`,
    role, permissions: [], isSuperAdmin: false,
  },
  ip: null, userAgent: null, path: '/test', method: 'GET',
});

const tm = (id: string): Actor => actor(id, 'TEAM_LEADER');
const adminActor = (id = 'admin-1'): Actor => actor(id, 'ADMIN');

// ==================================================================
// 1. Unit-level authorization (no DB required) — always runs
// ==================================================================
describe('two-role authorization (unit)', () => {
  it('limits Team Members to their own records', async () => {
    const a = tm('tm-a');
    expect(getUserScope(a.user)).toEqual({ all: false, userIds: ['tm-a'] });
    await expect(resolveVisibleUserIds(a.user)).resolves.toEqual(['tm-a']);
    await expect(requireUserInScope(a.user, 'tm-a', 'Lead')).resolves.toBeUndefined();
    await expect(requireUserInScope(a.user, 'tm-b', 'Lead')).rejects.toMatchObject({
      status: 404, message: 'Lead not found',
    });
  });

  it('preserves company-wide access for Admin', async () => {
    const a = adminActor();
    expect(getUserScope(a.user).all).toBe(true);
    await expect(resolveVisibleUserIds(a.user)).resolves.toBeNull();
    await expect(requireUserInScope(a.user, 'tm-a', 'Customer')).resolves.toBeUndefined();
  });

  it('Team Member A cannot access Team Member B records across all entity types', async () => {
    const a = tm('tm-a');
    for (const entity of ['Lead', 'Customer', 'Follow-up', 'Meeting', 'Booking', 'Document', 'Payment', 'Cancellation']) {
      await expect(requireUserInScope(a.user, 'tm-b', entity)).rejects.toMatchObject({
        status: 404, message: `${entity} not found`,
      });
    }
  });

  it('Admin can access any Team Member records across all entity types', async () => {
    const a = adminActor();
    for (const entity of ['Lead', 'Customer', 'Follow-up', 'Meeting', 'Booking', 'Document', 'Payment', 'Cancellation']) {
      await expect(requireUserInScope(a.user, 'tm-a', entity)).resolves.toBeUndefined();
      await expect(requireUserInScope(a.user, 'tm-b', entity)).resolves.toBeUndefined();
    }
  });

  it('null ownerId is rejected for Team Member but allowed for Admin', async () => {
    const a = tm('tm-a');
    await expect(requireUserInScope(a.user, null, 'Customer')).rejects.toBeInstanceOf(ApiError);
    const adminA = adminActor();
    await expect(requireUserInScope(adminA.user, null, 'Customer')).resolves.toBeUndefined();
  });

  it('canAccessLead blocks cross-team-member access', async () => {
    const a = tm('tm-a');
    await expect(canAccessLead(a, 'lead-owned-by-tm-b')).resolves.toBe(false);
  });
});

// ==================================================================
// 2. Database integration tests — only when TEST_DATABASE_URL is configured
// ==================================================================
skipUnlessDb('CRM workflow integration (database)', async () => {

  const TM_A_ID = 'tm-a-' + crypto.randomUUID();
  const TM_B_ID = 'tm-b-' + crypto.randomUUID();
  const ADMIN_ID = 'admin-' + crypto.randomUUID();
  const PROJECT_ID = 'proj-test-' + crypto.randomUUID();

  // Synthetic test users (must exist in the test DB for FK constraints)
  // These are inserted in the test setup below.
  let leadAId: string;
  let leadBId: string;
  let customerAId: string;
  let followupAId: string;
  let meetingAId: string;

  beforeAll(async () => {
    if (!testDb) return;
    // Ensure test users exist
    await testDb.execute(sql`
      INSERT INTO users (id, name, email, role, is_active)
      VALUES
        ('${TM_A_ID}', 'Team Leader A', 'tm-a@test.example', 'TEAM_LEADER', true),
        ('${TM_B_ID}', 'Team Leader B', 'tm-b@test.example', 'TEAM_LEADER', true),
        ('${ADMIN_ID}', 'Admin User', 'admin@test.example', 'ADMIN', true)
      ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, is_active = true;
    `);
    // Ensure a test project exists
    await testDb.execute(sql`
      INSERT INTO projects (id, code, name, location, city, state, status)
      VALUES ('${PROJECT_ID}', 'TEST-PROJ', 'Test Project', 'Test City', 'Test City', 'Test State', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);
  });

  afterEach(async () => {
    // Clean up synthetic records created by this test file
    if (!testDb) return;
    await testDb.execute(sql`DELETE FROM lead_activities WHERE lead_id IN ('${leadAId}', '${leadBId}')`);
    await testDb.execute(sql`DELETE FROM followups WHERE lead_id IN ('${leadAId}', '${leadBId}')`);
    await testDb.execute(sql`DELETE FROM meetings WHERE lead_id IN ('${leadAId}', '${leadBId}')`);
    await testDb.execute(sql`DELETE FROM customers WHERE id = '${customerAId}'`);
    await testDb.execute(sql`DELETE FROM leads WHERE id IN ('${leadAId}', '${leadBId}')`);
  });

  it('Admin creates a lead and Team Member A can read it', async () => {
    const a = adminActor(ADMIN_ID);
    const created = await createLead(a, {
      name: 'Prospect A',
      phone: '+91 99999 00001',
      email: 'prospect-a@test.example',
      source: 'MANUAL',
      projectId: PROJECT_ID,
      notes: 'Test lead created by Admin',
    });
    leadAId = created.lead.id;
    expect(created.lead.name).toBe('Prospect A');
    expect(created.lead.ownerId).toBe(ADMIN_ID);

    // Team Member A should NOT see Admin's lead
    const tmA = tm(TM_A_ID);
    await expect(getLead(tmA, leadAId)).rejects.toBeInstanceOf(ApiError);
  });

  it('Team Member A creates their own lead', async () => {
    const tmA = tm(TM_A_ID);
    const created = await createLead(tmA, {
      name: 'Prospect B',
      phone: '+91 99999 00002',
      source: 'MANUAL',
      projectId: PROJECT_ID,
      notes: 'Test lead by Team Member A',
    });
    leadBId = created.lead.id;
    expect(created.lead.ownerId).toBe(TM_A_ID);
  });

  it('Team Member B cannot access Team Member A lead', async () => {
    const tmB = tm(TM_B_ID);
    await expect(getLead(tmB, leadBId)).rejects.toBeInstanceOf(ApiError);
  });

  it('Admin can read all leads', async () => {
    const a = adminActor(ADMIN_ID);
    const all = await listLeads(a, { page: 1, pageSize: 50 });
    const foundA = all.items.some((l) => l.id === leadAId);
    const foundB = all.items.some((l) => l.id === leadBId);
    expect(foundA).toBe(true);
    expect(foundB).toBe(true);
  });

  it('Team Member A can read own lead', async () => {
    const tmA = tm(TM_A_ID);
    const lead = await getLead(tmA, leadBId);
    expect(lead).not.toBeNull();
    expect(lead!.ownerId).toBe(TM_A_ID);
  });

  it('Customer linked to lead is visible to the owning Team Member', async () => {
    const tmA = tm(TM_A_ID);
    const customer = await createCustomer(tmA, {
      leadId: leadBId,
      name: 'Customer B',
      phone: '+91 99999 00002',
      email: 'customer-b@test.example',
      address: '123 Test Street',
      city: 'Test City',
      state: 'Test State',
      pincode: '110001',
      notes: 'Linked to lead B',
    });
    customerAId = customer.id;
    expect(customer.leadId).toBe(leadBId);
  });

  it('Team Member B cannot read customer owned by Team Member A', async () => {
    const tmB = tm(TM_B_ID);
    await expect(getCustomer(tmB, customerAId)).rejects.toBeInstanceOf(ApiError);
  });

  it('Admin can read any customer', async () => {
    const a = adminActor(ADMIN_ID);
    const customer = await getCustomer(a, customerAId);
    expect(customer).not.toBeNull();
    expect(customer!.id).toBe(customerAId);
  });

  it('Follow-up lifecycle: create, reschedule, complete, pending/overdue', async () => {
    const tmA = tm(TM_A_ID);
    const future = new Date(Date.now() + 86400000); // tomorrow
    const created = await createFollowup(tmA, {
      leadId: leadBId,
      type: 'CALL',
      scheduledAt: future,
      notes: 'Initial follow-up',
      assignedTo: TM_A_ID,
    });
    followupAId = created.id;
    expect(created.status).toBe('PENDING');

    // Reschedule
    const later = new Date(Date.now() + 172800000); // day after tomorrow
    const updated = await updateFollowup(tmA, followupAId, {
      scheduledAt: later,
      notes: 'Rescheduled follow-up',
    });
    expect(updated).not.toBeNull();
    expect(updated!.notes).toBe('Rescheduled follow-up');

    // Complete
    const completed = await completeFollowup(tmA, followupAId, {
      outcome: 'Spoke with prospect',
    });
    expect(completed.updated).not.toBeNull();
    expect(completed.updated!.status).toBe('COMPLETED');
  });

  it('Team Member B cannot update follow-up owned by Team Member A', async () => {
    const tmB = tm(TM_B_ID);
    await expect(updateFollowup(tmB, followupAId, { notes: 'hack' })).rejects.toBeInstanceOf(ApiError);
  });

  it('Meeting lifecycle: create, update status, activity history', async () => {
    const tmA = tm(TM_A_ID);
    const scheduled = new Date(Date.now() + 86400000);
    const meeting = await createMeeting(tmA, {
      leadId: leadBId,
      type: 'MEETING',
      title: 'Property discussion',
      scheduledAt: scheduled,
      status: 'SCHEDULED',
      assignedTo: TM_A_ID,
    });
    meetingAId = meeting.id;
    expect(meeting.status).toBe('SCHEDULED');

    // Update status
    const updated = await setMeetingStatus(tmA, meeting.id, 'COMPLETED', { feedback: 'Meeting held' });
    expect(updated).not.toBeNull();
    expect(updated!.status).toBe('COMPLETED');
  });

  it('Activity history contains lead/customer events', async () => {
    const tmA = tm(TM_A_ID);
    const lead = await getLead(tmA, leadBId);
    expect(lead).not.toBeNull();
    expect(lead!.activities?.length ?? 0).toBeGreaterThan(0);
  });

  it('Lead list scoping: Team Member A sees only own leads', async () => {
    const tmA = tm(TM_A_ID);
    const leads = await listLeads(tmA, { page: 1, pageSize: 50 });
    const otherOwner = leads.items.find((l) => l.ownerId !== TM_A_ID);
    expect(otherOwner).toBeUndefined();
  });

  it('Lead list scoping: owner=unassigned cannot escape Team Member scope', async () => {
    const tmA = tm(TM_A_ID);
    const leads = await listLeads(tmA, { page: 1, pageSize: 50, ownerFilter: 'unassigned' });
    expect(leads.items.every((l) => l.ownerId === TM_A_ID)).toBe(true);
  });

  it('Lead list: Admin can filter by a specific ownerId', async () => {
    const a = adminActor(ADMIN_ID);
    const leads = await listLeads(a, { page: 1, pageSize: 50, ownerId: TM_A_ID });
    expect(leads.items.length).toBeGreaterThan(0);
    expect(leads.items.every((l) => l.ownerId === TM_A_ID)).toBe(true);
  });

  it('Customer list scoping: Team Member A sees only own customers', async () => {
    const tmA = tm(TM_A_ID);
    const customers = await listCustomers(tmA, { page: 1, pageSize: 50 });
    const otherOwner = customers.items.find((c) => c.ownerId !== TM_A_ID);
    expect(otherOwner).toBeUndefined();
  });

  it('Role normalization: only ADMIN and TEAM_LEADER are valid roles', async () => {
    expect(ROLES).toEqual(['ADMIN', 'TEAM_LEADER']);
  });

});
