import { db } from '../db';
import { users } from '../db/schema';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CurrentUser } from '../auth';
import { ApiError } from '../api';
import { ROLES, type Role } from '../constants';
import { resolveVisibleUserIds } from '../api';

export type TeamMember = typeof users.$inferSelect;

const ASSIGNABLE_ROLES: Role[] = ['TEAM_LEADER'];

export async function listAssignableUsers(): Promise<TeamMember[]> {
  return db.query.users.findMany({
    where: (u, { and, eq, inArray }) =>
      and(eq(u.isActive, true), inArray(u.role, ASSIGNABLE_ROLES)),
    orderBy: (u, { asc }) => asc(u.name),
  });
}

export type AssignableUserOption = { id: string; name: string; role: Role };

export async function listAssignableUsersForPicker(actor: CurrentUser): Promise<AssignableUserOption[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(
      actor.role === 'TEAM_LEADER'
        ? and(eq(users.id, actor.id), eq(users.isActive, true))
        : eq(users.isActive, true),
    )
    .orderBy(asc(users.name));
  return rows.map((row) => ({ id: row.id, name: row.name, role: row.role as Role }));
}

/** Columns the team UI needs. Never include passwordHash — this list is served to the browser. */
export type TeamListMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
  avatar: string | null;
  isActive: boolean;
  managerId: string | null;
  managerName: string | null;
};

export async function listTeam(): Promise<TeamListMember[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      phone: users.phone,
      avatar: users.avatar,
      isActive: users.isActive,
      managerId: users.managerId,
    })
    .from(users)
    .orderBy(asc(users.name));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return rows.map((r) => ({
    ...r,
    managerName: r.managerId ? byId.get(r.managerId)?.name ?? null : null,
  }));
}

export async function getUserById(id: string): Promise<TeamMember | null> {
  const found = await (db.query.users as any).findFirst({ where: eq(users.id, id) });
  return found ?? null;
}

/** Ensure a target user is a valid assignment target. */
export async function assertAssignableTarget(
  actor: CurrentUser,
  targetId: string,
): Promise<TeamMember> {
  const target = await getUserById(targetId);
  if (!target || !target.isActive) throw new ApiError(422, 'Assignee is not active');
  const roleOk = ASSIGNABLE_ROLES.includes(target.role as Role);
  if (!roleOk && actor.role !== 'ADMIN') {
    throw new ApiError(422, 'Target is not assignable');
  }
  if (actor.role === 'TEAM_LEADER' && target.id !== actor.id) {
    throw new ApiError(403, 'Team members can only assign records to themselves');
  }
  return target;
}

export async function canManageUser(actor: CurrentUser, target: TeamMember): Promise<boolean> {
  if (actor.role === 'ADMIN') return target.role === 'TEAM_LEADER';
  return false;
}

export { resolveVisibleUserIds, ROLES };