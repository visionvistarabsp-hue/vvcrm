import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@/lib/api';

const mocks = vi.hoisted(() => ({
  findRule: vi.fn(),
  findProject: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  writeAudit: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    query: {
      commissionRules: { findFirst: mocks.findRule },
      projects: { findFirst: mocks.findProject },
    },
    insert: mocks.insert,
    update: mocks.update,
  },
}));
vi.mock('@/lib/audit', () => ({ writeAudit: mocks.writeAudit }));

import { updateCommissionRule } from '@/lib/services/commissions';

const actor = (role: 'ADMIN' | 'TEAM_LEADER', id: string): Actor => ({
  user: {
    id,
    name: id,
    email: `${id}@example.test`,
    role,
    permissions: [],
    isSuperAdmin: role === 'ADMIN',
  },
  ip: null,
  userAgent: null,
  path: '/',
  method: 'PATCH',
});

describe('updateCommissionRule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRule.mockResolvedValue({
      id: 'rule-1',
      createdById: 'tl-1',
      personId: 'tl-1',
      version: 1,
      name: 'Team leader commission',
      type: 'FIXED',
      payableTo: 'TEAM_MEMBER',
    });
  });

  it('prevents a team leader from reassigning their commission rule', async () => {
    await expect(
      updateCommissionRule(actor('TEAM_LEADER', 'tl-1'), 'rule-1', { personId: 'other-user' }),
    ).rejects.toMatchObject({ status: 403 });

    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
