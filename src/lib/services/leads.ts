import { db } from '../db';
import { and, asc, desc, eq, gte, lte, or, ilike, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Lead, LeadInsert } from '../db/schema';
import {
  leadActivities,
  leadStatusHistory,
  leadDuplicates,
  leadAssignments,
  leads,
  followups,
  meetings,
  projects,
  users,
  customers,
} from '../db/schema';
import { nextNumber } from './counters';
import { normalizePhone, normalizeEmail, parseDateBound } from '../utils';
import { createLeadSchema, updateLeadSchema, statusChangeSchema, activityCreateSchema } from '../validators';
import { validateStatusChange, canReopen } from './statusMachine';
import { resolveVisibleUserIds } from '../api';
import { writeAudit } from '../audit';
import { assignLead } from './assignment';
import { runAutomations } from './automation';
import { notifyUser } from '../notifications';
import { enqueueAdminNotificationEmail, getAdminNotificationEmails } from '../notifications';
import { markLeadTouched, notifyOwnerOfNewLead } from '../leadAlerts';
import { ACTIVITY_TYPES, LEAD_SOURCES, type LeadStatus } from '../constants';

export interface LeadFilters {
  status?: string;
  source?: string;
  priority?: string;
  projectId?: string;
  ownerFilter?: 'mine' | 'unassigned' | 'all';
  ownerId?: string;
  duplicate?: boolean;
  followUpDue?: boolean;
  sort?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface LeadListFilters extends LeadFilters {
  page: number;
  pageSize: number;
}

export interface LeadWithExtras extends Lead {
  ownerName: string | null;
  projectName: string | null;
  nextFollowupAt: Date | null;
  activities?: unknown[];
  statusHistory?: unknown[];
  followupsList?: unknown[];
  /** Customer record generated from this lead, when one exists. */
  customer?: { id: string; customerNo: string; name: string } | null;
}

const LEAD_SELECT = {
  id: true, leadNo: true, name: true, phone: true, whatsapp: true, email: true,
  source: true, campaign: true, adName: true, projectId: true, budget: true,
  preferredLocation: true, propertyType: true, requirement: true, ownerId: true,
  priority: true, status: true, tags: true, isDuplicate: true, duplicateOfId: true,
  notes: true, sourceRef: true, metadata: true, createdById: true, firstSeenAt: true,
  createdAt: true, updatedAt: true, assignedAt: true,
} as const;

const OPEN_STATUS_SET = ['NEW','CONTACT_PENDING','CONTACTED','QUALIFIED','FOLLOW_UP','MEETING','SITE_VISIT_1','SITE_VISIT_2','SITE_VISIT_3','NEGOTIATION','BOOKING','DOCUMENT_COLLECTION'];
const CLOSED_STATUS_SET = ['DEAL_COMPLETED','NOT_INTERESTED','CALL_BACK_LATER','WRONG_NUMBER','DUPLICATE','LOST','CANCELLED'];

export function leadOrderBy(sort?: string): SQL[] {
  switch (sort) {
    case 'oldest':
      return [asc(leads.createdAt)];
    case 'name':
      return [asc(leads.name)];
    case 'updated':
      return [desc(leads.updatedAt)];
    default:
      return [desc(leads.createdAt)];
  }
}

async function leadFilterWhere(actor: Actor, filters: LeadFilters): Promise<SQL | undefined> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: SQL[] = [];

  if (ownerIds) {
    conds.push(inArray(leads.ownerId, ownerIds));
  } else if (filters.ownerId) {
    conds.push(eq(leads.ownerId, filters.ownerId));
  } else if (filters.ownerFilter === 'mine') {
    conds.push(eq(leads.ownerId, actor.user.id));
  } else if (filters.ownerFilter === 'unassigned') {
    conds.push(isNull(leads.ownerId));
  }

  if (filters.status) {
    if (filters.status === 'OPEN') conds.push(inArray(leads.status, OPEN_STATUS_SET));
    else if (filters.status === 'CLOSED') conds.push(inArray(leads.status, CLOSED_STATUS_SET));
    else conds.push(eq(leads.status, filters.status));
  }
  if (filters.source) conds.push(eq(leads.source, filters.source));
  if (filters.priority) conds.push(eq(leads.priority, filters.priority));
  if (filters.projectId) conds.push(eq(leads.projectId, filters.projectId));
  if (filters.duplicate) conds.push(eq(leads.isDuplicate, true));
  if (filters.followUpDue) {
    conds.push(
      sql`exists (select 1 from ${followups} where ${followups.leadId} = ${leads.id} and ${followups.scheduledAt} <= now() and ${followups.status} = 'PENDING')`,
    );
  }

  const from = parseDateBound(filters.from, false);
  const to = parseDateBound(filters.to, true);
  if (from) conds.push(gte(leads.createdAt, from));
  if (to) conds.push(lte(leads.createdAt, to));

  if (filters.search) {
    const q = `%${filters.search}%`;
    conds.push(
      or(ilike(leads.name, q), ilike(leads.phone, q), ilike(leads.email, q), ilike(leads.leadNo, q), ilike(leads.preferredLocation, q))!,
    );
  }

  return conds.length ? and(...conds) : undefined;
}

export async function listLeads(actor: Actor, filters: LeadListFilters): Promise<{ items: LeadWithExtras[]; total: number }> {
  const where = await leadFilterWhere(actor, filters);

  const rows = await db.query.leads.findMany({
    where,
    with: { owner: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
    orderBy: leadOrderBy(filters.sort),
    limit: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  });

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where ?? sql`true`);

  const items: LeadWithExtras[] = rows.map((r) => ({
    ...(r as unknown as Lead),
    ownerName: r.owner?.name ?? null,
    projectName: r.project?.name ?? null,
    nextFollowupAt: null,
  }));

  await attachNextFollowups(items);
  return { items, total: count };
}

async function attachNextFollowups(items: LeadWithExtras[]): Promise<void> {
  if (!items.length) return;
  const fups = await db
    .select({ leadId: followups.leadId, scheduledAt: followups.scheduledAt })
    .from(followups)
    .where(and(inArray(followups.leadId, items.map((i) => i.id)), eq(followups.status, 'PENDING'), gte(followups.scheduledAt, new Date(0))))
    .orderBy(asc(followups.scheduledAt));
  const firstByLead = new Map<string, Date>();
  for (const f of fups) {
    if (!firstByLead.has(f.leadId!)) firstByLead.set(f.leadId!, f.scheduledAt);
  }
  for (const item of items) item.nextFollowupAt = firstByLead.get(item.id) ?? null;
}

export async function exportLeads(actor: Actor, filters: LeadFilters): Promise<LeadWithExtras[]> {
  const where = await leadFilterWhere(actor, filters);
  const rows = await db.query.leads.findMany({
    where,
    with: { owner: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
    orderBy: leadOrderBy(filters.sort),
  });
  const items: LeadWithExtras[] = rows.map((r) => ({
    ...(r as unknown as Lead),
    ownerName: r.owner?.name ?? null,
    projectName: r.project?.name ?? null,
    nextFollowupAt: null,
  }));
  await attachNextFollowups(items);
  return items;
}

export async function getLead(actor: Actor, id: string): Promise<LeadWithExtras | null> {
  const canAccess = await canAccessLead(actor, id);
  if (!canAccess) throw new ApiError(404, 'Lead not found');
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const row = await db.query.leads.findFirst({
    where: eq(leads.id, id),
    with: {
      owner: { columns: { id: true, name: true, email: true, phone: true } },
      project: { columns: { id: true, name: true } },
      activities: { orderBy: (a, { desc: d }) => [d(a.createdAt)] },
      statusHistory: { orderBy: (h, { desc: d }) => [d(h.createdAt)] },
      followups: {
        ...(ownerIds ? { where: (f, { inArray }) => inArray(f.assignedTo, ownerIds) } : {}),
        orderBy: (f, { asc: a }) => [a(f.scheduledAt)],
      },
    },
  });
  if (!row) return null;

  const next = row.followups.find((f) => f.status === 'PENDING');
  // Surface the customer record generated from this lead (if any) so the lead
  // page can link to it without fabricating a duplicate customer.
  const customer = await db.query.customers.findFirst({
    where: eq(customers.leadId, id),
    columns: { id: true, customerNo: true, name: true },
  });
  const { activities, statusHistory, followups: fups, owner, project, ...rest } = row;
  return {
    ...(rest as unknown as Lead),
    ownerName: owner?.name ?? null,
    projectName: project?.name ?? null,
    nextFollowupAt: next?.scheduledAt ?? null,
    activities: activities as unknown[],
    statusHistory: statusHistory as unknown[],
    followupsList: fups as unknown[],
    customer: customer ?? null,
  };
}

export async function canAccessLead(actor: Actor, leadId: string): Promise<boolean> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  if (!ownerIds) return true;
  const row = await db.query.leads.findFirst({ where: eq(leads.id, leadId), columns: { ownerId: true } });
  if (!row) return false;
  if (!row.ownerId) return false;
  return ownerIds.includes(row.ownerId);
}

export async function searchLeads(actor: Actor, q: string, limit = 6): Promise<LeadWithExtras[]> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const where = ownerIds
    ? and(inArray(leads.ownerId, ownerIds), or(ilike(leads.name, `%${q}%`), ilike(leads.phone, `%${q}%`), ilike(leads.leadNo, `%${q}%`), ilike(leads.email, `%${q}%`)))
    : or(ilike(leads.name, `%${q}%`), ilike(leads.phone, `%${q}%`), ilike(leads.leadNo, `%${q}%`), ilike(leads.email, `%${q}%`));
  const rows = await db.query.leads.findMany({
    where,
    with: { owner: { columns: { id: true, name: true } } },
    limit,
    orderBy: [desc(leads.createdAt)],
  });
  return rows.map((r) => ({
    ...(r as unknown as Lead),
    ownerName: r.owner?.name ?? null,
    projectName: null,
    nextFollowupAt: null,
  }));
}

export async function findDuplicateLeadsByIdentity(
  identity: { phone?: string | null; whatsapp?: string | null; email?: string | null },
  excludeId?: string,
): Promise<Array<{ lead: { id: string; leadNo: string; name: string; phone: string | null; email: string | null }; rule: string }>> {
  const cPhone = normalizePhone(identity.phone) ?? normalizePhone(identity.whatsapp);
  const cEmail = normalizeEmail(identity.email);
  const conds: any[] = [];
  if (cPhone) conds.push(or(eq(leads.phone, cPhone), eq(leads.whatsapp, cPhone)));
  if (cEmail) conds.push(eq(leads.email, cEmail));
  if (!conds.length) return [];
  if (excludeId) conds.push(ne(leads.id, excludeId));

  const rows = await db.query.leads.findMany({
    where: and(...conds),
    columns: { id: true, leadNo: true, name: true, phone: true, email: true },
    limit: 25,
  });
  return rows.map((r) => ({ lead: r, rule: cEmail && r.email === cEmail ? 'EMAIL' : 'PHONE' }));
}

export async function createLead(
  actor: Actor,
  rawData: unknown,
): Promise<{
  lead: Lead;
  duplicates: Array<{ lead: { id: string; leadNo: string; name: string; phone: string | null; email: string | null }; rule: string }>;
  /**
   * False when `sourceRef` was already claimed by an earlier delivery, in which
   * case `lead` is the pre-existing row and nothing was inserted, reassigned,
   * automated or alerted. Callers on a webhook path must check this: a
   * re-delivery is success, not a new lead.
   */
  created: boolean;
}> {
  const data = createLeadSchema.parse(rawData);
  if (data.projectId) {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, data.projectId),
      columns: { id: true },
    });
    if (!project) throw new ApiError(422, 'Property not found');
  }

  // Fast path for a redelivery. The insert below also carries the same
  // guarantee for the case where two deliveries race, but checking first keeps
  // the common retry from burning a lead number and re-running side effects.
  if (data.sourceRef) {
    const claimed = await db.query.leads.findFirst({ where: eq(leads.sourceRef, data.sourceRef) });
    if (claimed) return { lead: claimed, duplicates: [], created: false };
  }

  const duplicates = await findDuplicateLeadsByIdentity(data);
  const leadNo = await nextNumber('lead', 'LD');

  const insert: LeadInsert = {
    leadNo,
    name: data.name,
    phone: data.phone ? normalizePhone(data.phone) : null,
    whatsapp: data.whatsapp ? normalizePhone(data.whatsapp) ?? data.whatsapp : null,
    email: data.email ? normalizeEmail(data.email) : null,
    source: data.source ?? 'MANUAL',
    campaign: data.campaign ?? null,
    adName: data.adName ?? null,
    projectId: data.projectId ?? null,
    budget: data.budget != null ? String(data.budget) : null,
    preferredLocation: data.preferredLocation ?? null,
    propertyType: data.propertyType ?? null,
    requirement: data.requirement ?? null,
    priority: data.priority ?? 'MEDIUM',
    status: 'NEW',
    tags: data.tags ?? [],
    notes: data.notes ?? null,
    sourceRef: data.sourceRef ?? null,
    isDuplicate: duplicates.length > 0,
    metadata: data.meta ?? {},
    createdById: actor.user.id,
    firstSeenAt: new Date(),
  };

  // The pre-check above is an optimisation, not the guarantee: two deliveries
  // of the same ref can both pass it. The unique index is what actually
  // decides, and DO NOTHING turns the loser's insert into a no-op instead of a
  // 500. A lead without a sourceRef can never conflict, since NULLs are
  // distinct in the index, so the clause is only attached when one is present.
  let inserted: Lead | undefined;
  let claimedByRace = false;
  await db.transaction(async (tx) => {
    const q = insert.sourceRef
      ? tx.insert(leads).values(insert).onConflictDoNothing({ target: leads.sourceRef })
      : tx.insert(leads).values(insert);
    const [c] = await q.returning();
    if (!c) {
      claimedByRace = true;
      return;
    }
    inserted = c;
    await tx.insert(leadStatusHistory).values({
      leadId: c.id,
      toStatus: 'NEW',
      changedById: actor.user.id,
      meta: { source: insert.source },
    });
    await tx.insert(leadActivities).values({
      leadId: c.id,
      type: 'NOTE',
      note: `Lead created from ${insert.source}`,
      performedById: actor.user.id,
      meta: { source: insert.source, isDuplicate: insert.isDuplicate },
    });
  });

  if (claimedByRace) {
    // Another delivery inserted the same ref between the pre-check and here.
    // Re-read it and report the redelivery as such. Returning inside the same
    // function keeps the loser from running assignment, automations, audit or
    // the owner alert, which is what would otherwise turn a retry into a
    // duplicate email to a real owner.
    const winner = await db.query.leads.findFirst({ where: eq(leads.sourceRef, insert.sourceRef!) });
    if (!winner) throw new ApiError(500, 'Failed to create lead');
    return { lead: winner, duplicates: [], created: false };
  }

  if (!inserted) throw new ApiError(500, 'Failed to create lead');
  const created: Lead = inserted;

  if (duplicates.length) {
    for (const d of duplicates) {
      await db.insert(leadDuplicates).values({
        leadId: created.id,
        duplicateOfId: d.lead.id,
        ruleType: d.rule,
        confidence: d.rule === 'EMAIL' ? 100 : 95,
        status: 'OPEN',
      });
    }
  }

  const assignment = await assignLead({
    lead: created,
    actor,
    skipIfAssigned: false,
    ...(actor.user.role === 'TEAM_LEADER' ? { forcedUserId: actor.user.id } : {}),
  });
  const assignedLead = assignment.userId
    ? await db.query.leads.findFirst({ where: eq(leads.id, created.id) })
    : created;
  if (!assignedLead) throw new ApiError(500, 'Created lead could not be reloaded');
  await runAutomations('LEAD_CREATED', { leadId: assignedLead.id }, actor);
  await writeAudit({
    actor,
    action: 'CREATE',
    entity: 'lead',
    entityId: assignedLead.id,
    newValue: { leadNo, name: assignedLead.name, source: assignedLead.source },
  });

  // Detached on purpose: an alert failure must never fail or roll back a real
  // lead. Fires after assignment so the alert can resolve the owner.
  void notifyOwnerOfNewLead(assignedLead).catch((err) =>
    console.error('[leadAlerts] owner alert failed', err),
  );

  // Notify ADMINs of the new lead assignment. Best-effort, idempotent per lead.
  let owner: { id: string; name: string; email: string } | null = null;
  if (assignedLead.ownerId) {
    try {
      owner = (await db.query.users.findFirst({
        where: eq(users.id, assignedLead.ownerId),
        columns: { id: true, name: true, email: true },
      })) ?? null;
    } catch {
      /* owner lookup is best-effort for notification context */
    }
  }

  try {
    const adminEmails = await getAdminNotificationEmails();
    if (adminEmails.length) {
      for (const to of adminEmails) {
        await enqueueAdminNotificationEmail(
          to,
          `New lead assigned: ${assignedLead.name}`,
          [
            `A new lead has been assigned in the CRM.`,
            '',
            `Lead: ${assignedLead.name}`,
            `Number: ${assignedLead.leadNo}`,
            `Source: ${assignedLead.source}`,
            `Status: ${assignedLead.status}`,
            `Assigned to: ${owner?.name ?? '—'} (${owner?.email ?? '—'})`,
            assignedLead.phone ? `Phone: ${assignedLead.phone}` : null,
            assignedLead.email ? `Email: ${assignedLead.email}` : null,
            assignedLead.notes ? `Notes: ${assignedLead.notes}` : null,
          ].filter(Boolean).join('\n'),
          {
            digestKey: `lead-new:${assignedLead.id}:${to}`,
            leadId: assignedLead.id,
            userId: assignedLead.ownerId ?? undefined,
          },
        );
      }
    }
  } catch {
    /* email failures must not fail the lead */
  }

  // In-app notification to every ADMIN with a clickable link to the lead detail page.
  try {
    const adminUsers = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
    for (const admin of adminUsers) {
      await notifyUser(admin.id, {
        type: 'LEAD_CREATED',
        title: 'New lead created',
        body: `Lead ${assignedLead.leadNo} (${assignedLead.name}) created by ${actor.user.name ?? 'a team member'} and assigned to ${owner?.name ?? '—'}.`,
        entityType: 'lead',
        entityId: assignedLead.id,
        meta: {
          leadNo: assignedLead.leadNo,
          name: assignedLead.name,
          source: assignedLead.source,
          assignedTo: owner?.name ?? null,
          url: `/leads/${assignedLead.id}`,
        },
      });
    }
  } catch {
    /* in-app notification failures must not fail the lead */
  }

  return { lead: assignedLead, duplicates, created: true };
}

export async function updateLead(actor: Actor, id: string, rawData: unknown): Promise<Lead | null> {
  const canAccess = await canAccessLead(actor, id);
  if (!canAccess) throw new ApiError(404, 'Lead not found');
  const data = updateLeadSchema.parse(rawData);
  if (data.projectId) {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, data.projectId),
      columns: { id: true },
    });
    if (!project) throw new ApiError(422, 'Property not found');
  }
  const existing = await db.query.leads.findFirst({ where: eq(leads.id, id) });
  if (!existing) throw new ApiError(404, 'Lead not found');

  const patch: Record<string, unknown> = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.phone !== undefined) patch.phone = data.phone ? normalizePhone(data.phone) : null;
  if (data.whatsapp !== undefined) patch.whatsapp = data.whatsapp ? normalizePhone(data.whatsapp) ?? data.whatsapp : null;
  if (data.email !== undefined) patch.email = data.email ? normalizeEmail(data.email) : null;
  if (data.campaign !== undefined) patch.campaign = data.campaign ?? null;
  if (data.adName !== undefined) patch.adName = data.adName ?? null;
  if (data.projectId !== undefined) patch.projectId = data.projectId ?? null;
  if (data.budget !== undefined) patch.budget = data.budget != null ? String(data.budget) : null;
  if (data.preferredLocation !== undefined) patch.preferredLocation = data.preferredLocation ?? null;
  if (data.propertyType !== undefined) patch.propertyType = data.propertyType ?? null;
  if (data.requirement !== undefined) patch.requirement = data.requirement ?? null;
  if (data.priority !== undefined) patch.priority = data.priority;
  if (data.tags !== undefined) patch.tags = data.tags;
  if (data.notes !== undefined) patch.notes = data.notes ?? null;
  if (data.sourceRef !== undefined) patch.sourceRef = data.sourceRef ?? null;

  // source_ref carries a unique index, so only one real claim may exist.
  // A 409 beats a raw unique-violation 500, and the NOT EXISTS guard below
  // keeps the check race-safe: the claim only lands when no other lead (this
  // one included) holds the ref, so a concurrent claimant wins cleanly.
  let where: ReturnType<typeof eq> | ReturnType<typeof and> = eq(leads.id, id);
  if (patch.sourceRef) {
    const claimant = await db.query.leads.findFirst({
      where: and(eq(leads.sourceRef, patch.sourceRef as string), ne(leads.id, id)),
      columns: { id: true, leadNo: true },
    });
    if (claimant) {
      throw new ApiError(409, `Source reference is already claimed by ${claimant.leadNo}`, 'SOURCE_REF_CONFLICT');
    }
    where = and(eq(leads.id, id), sql`not exists (select 1 from ${leads} l where l.source_ref = ${patch.sourceRef} and l.id <> ${id})`);
  }
  const [updated] = await db.update(leads).set({ ...patch, updatedAt: new Date() }).where(where).returning();

  if (patch.sourceRef && !updated) {
    const owner = await db.query.leads.findFirst({ where: eq(leads.sourceRef, patch.sourceRef as string), columns: { leadNo: true } });
    throw new ApiError(409, `Source reference is already claimed by ${owner?.leadNo ?? 'another lead'}`, 'SOURCE_REF_CONFLICT');
  }

  await db.insert(leadActivities).values({
    leadId: id,
    type: 'NOTE',
    note: 'Lead details updated',
    performedById: actor.user.id,
    meta: { fields: Object.keys(patch) },
  });
  await writeAudit({ actor, action: 'UPDATE', entity: 'lead', entityId: id, oldValue: existing, newValue: updated });
  await markLeadTouched(id);
  return updated ?? null;
}

export async function changeStatus(actor: Actor, id: string, rawData: unknown): Promise<Lead> {
  const canAccess = await canAccessLead(actor, id);
  if (!canAccess) throw new ApiError(404, 'Lead not found');
  const data = statusChangeSchema.parse(rawData);
  const existing = await db.query.leads.findFirst({ where: eq(leads.id, id) });
  if (!existing) throw new ApiError(404, 'Lead not found');

  const result = validateStatusChange(existing.status, data.status);
  const adminReopen = !result.ok && canReopen(actor.user.role) && data.status === 'NEW';
  if (!result.ok && !adminReopen) {
    throw new ApiError(422, result.reason ?? 'Invalid status transition');
  }

  const from = existing.status;
  const to = data.status;
  const [updated] = await db.update(leads).set({ status: to, updatedAt: new Date() }).where(eq(leads.id, id)).returning();

  await db.insert(leadStatusHistory).values({
    leadId: id,
    fromStatus: from,
    toStatus: to,
    reason: data.reason ?? null,
    changedById: actor.user.id,
  });
  await db.insert(leadActivities).values({
    leadId: id,
    type: 'STATUS_CHANGE',
    note: `Status moved ${from} → ${to}${data.reason ? ` — ${data.reason}` : ''}`,
    performedById: actor.user.id,
    meta: { from, to, reason: data.reason ?? null },
  });
  if (data.note) {
    await db.insert(leadActivities).values({
      leadId: id,
      type: 'NOTE',
      note: data.note,
      performedById: actor.user.id,
    });
  }
  await writeAudit({ actor, action: 'STATUS_CHANGE', entity: 'lead', entityId: id, oldValue: { status: from }, newValue: { status: to } });
  await markLeadTouched(id);
  return updated as Lead;
}

export async function addLeadActivity(actor: Actor, id: string, rawData: unknown): Promise<void> {
  const canAccess = await canAccessLead(actor, id);
  if (!canAccess) throw new ApiError(404, 'Lead not found');
  const data = activityCreateSchema.parse(rawData);
  await db.insert(leadActivities).values({
    leadId: id,
    type: data.type,
    note: data.note ?? null,
    performedById: actor.user.id,
    meta: data.meta ?? {},
  });
  await markLeadTouched(id);
}

export async function mergeLeads(actor: Actor, sourceId: string, targetId: string): Promise<Lead> {
  if (sourceId === targetId) throw new ApiError(422, 'Cannot merge a lead into itself');
  const source = await db.query.leads.findFirst({ where: eq(leads.id, sourceId) });
  const target = await db.query.leads.findFirst({ where: eq(leads.id, targetId) });
  if (!source || !target) throw new ApiError(404, 'Lead not found');
  if (!(await canAccessLead(actor, sourceId)) || !(await canAccessLead(actor, targetId))) {
    throw new ApiError(404, 'Lead not found');
  }

  await db.transaction(async (tx) => {
    await tx.update(leadActivities).set({ leadId: targetId }).where(eq(leadActivities.leadId, sourceId));
    await tx.update(leadStatusHistory).set({ leadId: targetId }).where(eq(leadStatusHistory.leadId, sourceId));
    await tx.update(leadAssignments).set({ leadId: targetId }).where(eq(leadAssignments.leadId, sourceId));
    await tx.update(followups).set({ leadId: targetId }).where(eq(followups.leadId, sourceId));
    await tx.update(meetings).set({ leadId: targetId }).where(eq(meetings.leadId, sourceId));

    const merged: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of ['phone', 'whatsapp', 'email', 'campaign', 'adName', 'budget', 'preferredLocation', 'propertyType', 'requirement', 'notes'] as const) {
      const empty = target[field] === null || target[field] === '' || target[field] === undefined;
      if (empty && source[field] != null) merged[field] = source[field];
    }
    await tx.update(leads).set(merged).where(eq(leads.id, targetId));

    await tx
      .update(leads)
      .set({ status: 'DUPLICATE', isDuplicate: true, duplicateOfId: targetId, ownerId: null, assignedAt: null, updatedAt: new Date() })
      .where(eq(leads.id, sourceId));

    await tx
      .update(leadDuplicates)
      .set({ status: 'MERGED', resolvedAt: new Date(), resolvedById: actor.user.id })
      .where(eq(leadDuplicates.leadId, sourceId));
    await tx
      .update(leadDuplicates)
      .set({ status: 'MERGED', resolvedAt: new Date(), resolvedById: actor.user.id })
      .where(eq(leadDuplicates.leadId, targetId));

    await tx.insert(leadActivities).values({
      leadId: targetId,
      type: 'MERGE',
      note: `Merged duplicate lead ${source.leadNo} (${source.name}) into ${target.leadNo}`,
      performedById: actor.user.id,
      meta: { sourceId, sourceLeadNo: source.leadNo },
    });
  });

  await writeAudit({
    actor,
    action: 'MERGE',
    entity: 'lead',
    entityId: targetId,
    newValue: { mergedSource: sourceId },
    meta: { sourceLeadNo: source.leadNo, targetLeadNo: target.leadNo },
  });
  await notifyUser(actor.user.id, {
    type: 'SYSTEM',
    title: 'Leads merged',
    body: `${source.leadNo} merged into ${target.leadNo}`,
    entityType: 'lead',
    entityId: targetId,
  });
  return db.query.leads.findFirst({ where: eq(leads.id, targetId) }) as Promise<Lead>;
}

export async function resolveDuplicateV2(
  actor: Actor,
  leadId: string,
  duplicateOfId: string,
  resolution: 'IGNORE' | 'MERGE' | 'NOT_DUPLICATE',
): Promise<void> {
  if (!(await canAccessLead(actor, leadId)) || !(await canAccessLead(actor, duplicateOfId))) {
    throw new ApiError(404, 'Lead not found');
  }
  await db
    .update(leadDuplicates)
    .set({
      status: resolution === 'MERGE' ? 'MERGED' : resolution === 'IGNORE' ? 'IGNORED' : 'NOT_DUPLICATE',
      resolvedAt: new Date(),
      resolvedById: actor.user.id,
    })
    .where(and(eq(leadDuplicates.leadId, leadId), eq(leadDuplicates.duplicateOfId, duplicateOfId)));
  if (resolution !== 'MERGE') {
    await db.update(leads).set({ isDuplicate: false, updatedAt: new Date() }).where(eq(leads.id, leadId));
  }
  await writeAudit({ actor, action: 'MERGE', entity: 'lead', entityId: leadId, newValue: { resolution, duplicateOfId } });
}

export async function deleteLead(actor: Actor, id: string): Promise<void> {
  const existing = await db.query.leads.findFirst({ where: eq(leads.id, id) });
  if (!existing) throw new ApiError(404, 'Lead not found');
  if (!(await canAccessLead(actor, id))) throw new ApiError(404, 'Lead not found');
  await db.delete(leads).where(eq(leads.id, id));
  await writeAudit({ actor, action: 'DELETE', entity: 'lead', entityId: id, newValue: { leadNo: existing.leadNo } });
}

export { ACTIVITY_TYPES, LEAD_SOURCES, type LeadStatus };