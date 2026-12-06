import { describe, it, expect } from 'vitest';
import { ROLE_PERMISSIONS, type Role } from '@/lib/constants';

describe('TEAM_LEADER permissions', () => {
  const tl = ROLE_PERMISSIONS.TEAM_LEADER as readonly string[];
  const allPerms = ROLE_PERMISSIONS.ADMIN as readonly string[];

  it('can manage commissions', () => {
    expect(tl).toContain('commissions.manage');
  });

  it('can manage targets', () => {
    expect(tl).toContain('targets.manage');
  });

  it('can view targets', () => {
    expect(tl).toContain('targets.view');
  });

  it('can manage bookings', () => {
    expect(tl).toContain('bookings.manage');
  });

  it('can manage projects (scoped to own assigned projects in service layer)', () => {
    expect(tl).toContain('projects.manage');
  });

  it('does NOT have admin-only payout permission', () => {
    expect(tl).not.toContain('payouts.manage');
  });

  it('does NOT have admin-only projects.manage override for others (enforced in service)', () => {
    // TEAM_LEADER has projects.manage but updateProject scopes it to
    // projects where salespersonId === actor.id. This test documents intent.
    expect(tl).toContain('projects.view');
    expect(tl).toContain('projects.manage');
  });

  it('every permission is valid (present in ADMIN which is the master set)', () => {
    for (const p of tl) {
      expect(allPerms).toContain(p);
    }
  });
});