import { describe, it, expect, vi, beforeEach } from 'vitest';

// ------------------------------------------------------------------
// Mock the db module so these tests run without a real database.
// ------------------------------------------------------------------
const insert = vi.fn();
const select = vi.fn();
const update = vi.fn();
const execute = vi.fn();
const transaction = vi.fn(async (fn: any) => fn({
  select: select,
  update: update,
  insert: insert,
  execute: execute,
}));

vi.mock('@/lib/db', () => ({
  db: {
    insert,
    select,
    update,
    execute,
    transaction,
  },
  pool: {},
}));

vi.mock('@/lib/password', () => ({
  hashPassword: async (p: string) => `hash:${p}`,
  checkPasswordPolicy: (p: string) => null,
}));

// Build a Drizzle-style thenable chain: select().from().where().limit() -> then(rows)
const makeChain = (rows: unknown[]) => {
  const c: Record<string, unknown> = { args: undefined };
  c.from = () => c;
  c.where = () => c;
  c.limit = () => c;
  c.returning = () => c;
  c.onConflictDoNothing = () => c;
  c.values = (v: unknown) => { c.args = v; return c; };
  c.set = (v: unknown) => { c.args = v; return c; };
  c.then = (r: (v: unknown) => unknown) => Promise.resolve(r(rows));
  return c;
};

const lastInsert = () => (insert.mock.results[insert.mock.results.length - 1]?.value as { args: any })?.args;
const lastUpdate = () => (update.mock.results[update.mock.results.length - 1]?.value as { args: any })?.args;

const { bootstrapAdminUser } = await import('@/lib/db/ensure-admin');
const { registerUser } = await import('@/lib/auth');
const { userUpdateSchema } = await import('@/lib/validators');

describe('single-ADMIN enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('bootstrapAdminUser', () => {
    it('creates the first ADMIN when none exists', async () => {
      select.mockReturnValue(makeChain([])); // no ADMIN exists
      insert.mockReturnValue(makeChain([{ id: 'admin-1', email: 'admin@example.com' }]));

      const result = await bootstrapAdminUser('admin@example.com', 'Secret123!', 'First Admin');

      expect(result.created).toBe(true);
      expect(result.id).toBe('admin-1');
      expect(result.email).toBe('admin@example.com');
      expect(lastInsert().role).toBe('ADMIN');
      expect(lastInsert().isActive).toBe(true);
      expect(lastInsert().email).toBe('admin@example.com');
      expect(lastInsert().name).toBe('First Admin');
    });

    it('returns existing ADMIN without creating a second one', async () => {
      select.mockReturnValue(makeChain([{ id: 'admin-1', email: 'existing@example.com' }]));

      const result = await bootstrapAdminUser('admin@example.com', 'Secret123!', 'First Admin');

      expect(result.created).toBe(false);
      expect(result.id).toBe('admin-1');
      expect(result.email).toBe('existing@example.com');
      expect(insert).not.toHaveBeenCalled();
    });

    it('bootstrap remains disabled after initialization (repeat call returns existing)', async () => {
      select.mockReturnValue(makeChain([{ id: 'admin-1', email: 'existing@example.com' }]));

      const r1 = await bootstrapAdminUser('admin@example.com', 'Secret123!', 'First Admin');
      const r2 = await bootstrapAdminUser('admin@example.com', 'Secret123!', 'First Admin');

      expect(r1.created).toBe(false);
      expect(r2.created).toBe(false);
      expect(r1.id).toBe(r2.id);
      expect(insert).not.toHaveBeenCalled();
    });

    it('promotes an existing TEAM_LEADER to ADMIN when no ADMIN exists', async () => {
      select
        .mockReturnValueOnce(makeChain([])) // no ADMIN exists
        .mockReturnValueOnce(makeChain([{ id: 'user-1' }])); // email exists as TEAM_LEADER
      update.mockReturnValue(makeChain([{ id: 'user-1', email: 'user@example.com' }]));

      const result = await bootstrapAdminUser('user@example.com', 'Secret123!', 'Promoted User');

      expect(result.created).toBe(true);
      expect(result.id).toBe('user-1');
      expect(lastUpdate().role).toBe('ADMIN');
    });
  });

  describe('registerUser always assigns TEAM_LEADER', () => {
    it('ignores any role input and creates TEAM_LEADER', async () => {
      select.mockReturnValue(makeChain([])); // no existing user with that email
      insert.mockReturnValue(makeChain([{ id: 'user-1', email: 'new@example.com', role: 'TEAM_LEADER' }]));

      const user = await registerUser({
        name: 'New User',
        email: 'new@example.com',
        password: 'Secret123!',
      });

      expect(user.role).toBe('TEAM_LEADER');
      expect(lastInsert().role).toBe('TEAM_LEADER');
    });
  });

  describe('userUpdateSchema rejects ADMIN role', () => {
    it('accepts TEAM_LEADER as a valid role value', async () => {
      await expect(userUpdateSchema.parseAsync({ role: 'TEAM_LEADER' })).resolves.toEqual({ role: 'TEAM_LEADER' });
    });

    it('rejects ADMIN as a role value', async () => {
      await expect(userUpdateSchema.parseAsync({ role: 'ADMIN' })).rejects.toThrow();
    });
  });
});
