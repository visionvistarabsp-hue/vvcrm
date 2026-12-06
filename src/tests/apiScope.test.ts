import { describe, expect, it } from 'vitest';
import { ApiError, getUserScope, requireUserInScope, resolveVisibleUserIds } from '@/lib/api';
import type { CurrentUser } from '@/lib/auth';
import type { Role } from '@/lib/constants';

function user(role: Role, id = 'sales-a'): CurrentUser {
  return {
    id,
    name: id,
    email: `${id}@example.test`,
    role,
    permissions: [],
    isSuperAdmin: false,
  };
}

function tl(id: string): CurrentUser {
  return user('TEAM_LEADER', id);
}

function admin(id = 'admin-1'): CurrentUser {
  return user('ADMIN', id);
}

describe('record ownership scope', () => {
  it('limits Team Leaders to their own records', async () => {
    const actor = tl('tl-a');

    expect(getUserScope(actor)).toEqual({ all: false, userIds: ['tl-a'] });
    await expect(resolveVisibleUserIds(actor)).resolves.toEqual(['tl-a']);
    await expect(requireUserInScope(actor, 'tl-a', 'Lead')).resolves.toBeUndefined();
    await expect(requireUserInScope(actor, 'tl-b', 'Lead')).rejects.toMatchObject({
      status: 404,
      message: 'Lead not found',
    } satisfies Partial<ApiError>);
  });

  it('preserves company-wide access for Admin', async () => {
    const actor = admin();
    expect(getUserScope(actor).all).toBe(true);
    await expect(resolveVisibleUserIds(actor)).resolves.toBeNull();
    await expect(requireUserInScope(actor, 'sales-b', 'Customer')).resolves.toBeUndefined();
  });

  it('does not expand Team Leader scope to other team leaders', async () => {
    const actor = tl('tl-a');

    await expect(requireUserInScope(actor, 'report-1', 'Meeting')).rejects.toBeInstanceOf(ApiError);
  });

  it('Team Leader A cannot access Team Leader B records across all entity types', async () => {
    const actor = tl('tl-a');
    const otherId = 'tl-b';

    for (const entity of ['Lead', 'Customer', 'Follow-up', 'Meeting', 'Booking', 'Document', 'Payment', 'Cancellation']) {
      await expect(requireUserInScope(actor, otherId, entity)).rejects.toMatchObject({
        status: 404,
        message: `${entity} not found`,
      } satisfies Partial<ApiError>);
    }
  });

  it('Team Leader B cannot access Team Leader A records across all entity types', async () => {
    const actor = tl('tl-b');
    const otherId = 'tl-a';

    for (const entity of ['Lead', 'Customer', 'Follow-up', 'Meeting', 'Booking', 'Document', 'Payment', 'Cancellation']) {
      await expect(requireUserInScope(actor, otherId, entity)).rejects.toMatchObject({
        status: 404,
        message: `${entity} not found`,
      } satisfies Partial<ApiError>);
    }
  });

  it('Admin can access any Team Leader records across all entity types', async () => {
    const actor = admin();

    for (const entity of ['Lead', 'Customer', 'Follow-up', 'Meeting', 'Booking', 'Document', 'Payment', 'Cancellation']) {
      await expect(requireUserInScope(actor, 'tl-a', entity)).resolves.toBeUndefined();
      await expect(requireUserInScope(actor, 'tl-b', entity)).resolves.toBeUndefined();
    }
  });

  it('null ownerId is rejected for Team Leader but allowed for Admin', async () => {
    const actor = tl('tl-a');
    await expect(requireUserInScope(actor, null, 'Customer')).rejects.toBeInstanceOf(ApiError);

    const adminActor = admin();
    await expect(requireUserInScope(adminActor, null, 'Customer')).resolves.toBeUndefined();
  });

  it('Team Leader can only require scope for their own ID', async () => {
    const actor = tl('tl-a');

    await expect(requireUserInScope(actor, 'tl-a', 'Lead')).resolves.toBeUndefined();
    await expect(requireUserInScope(actor, 'tl-b', 'Lead')).rejects.toBeInstanceOf(ApiError);
    await expect(requireUserInScope(actor, 'unknown', 'Lead')).rejects.toBeInstanceOf(ApiError);
  });
});
