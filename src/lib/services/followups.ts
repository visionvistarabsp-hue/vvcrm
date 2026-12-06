import { db } from '../db';
import { and, asc, eq, exists, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Followup } from '../db/schema';
import { customers, followups, leadActivities, leads, users } from '../db/schema';
import { followupCreateSchema, followupUpdateSchema, followupCompleteSchema } from '../validators';
import { scheduleFollowupReminder } from '../notifications';
import { runAutomations } from './automation';
import { startOfDay, endOfDay, addDays } from '../utils';
import { canAccessLead } from './leads';
import { requireUserInScope, resolveVisibleUserIds } from '../api';
import { writeAudit } from '../audit';
import { enqueueAdminNotificationEmail, getAdminNotificationEmails } from '../notifications';

export type FollowupView = 'today' | 'upcoming' | 'overdue' | 'done' | 'all';

/**
 * Compute the reminder instant from the scheduled time and the "remind me N
 * minutes before" preference. `remindBeforeMinutes = 10` for a 2:00 PM
 * follow-up yields 1:50 PM in the same timezone.
 */
export function computeReminderAt(scheduledAt: Date, remindBeforeMinutes: number | null | undefined): Date {
  const minutes =
    typeof remindBeforeMinutes === 'number' && Number.isFinite(remindBeforeMinutes) && remindBeforeMinutes >= 0
      ? remindBeforeMinutes
      : 60;
  return new Date(scheduledAt.getTime() - minutes * 60_000);
}

export interface FollowupListFilters {
  view: FollowupView;
  assignedTo?: string;
  leadId?: string;
  customerId?: string;
  page: number;
  pageSize: number;
}

export type FollowupWithExtras = Followup & {
  leadName: string | null;
  leadNo: string | null;
  contactName: string | null;
  contactPhone: string | null;
  assigneeName: string | null;
};

async function requireFollowupAccess(actor: Actor, row: Followup): Promise<void> {
  await requireUserInScope(actor.user, row.assignedTo, 'Follow-up');
  if (row.leadId && !(await canAccessLead(actor, row.leadId))) {
    throw new ApiError(404, 'Follow-up not found');
  }
  if (row.customerId) {
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, row.customerId),
      columns: { ownerId: true },
    });
    if (!customer) throw new ApiError(404, 'Follow-up not found');
    await requireUserInScope(actor.user, customer.ownerId, 'Follow-up');
  }
}

const WITH = {
  lead: { columns: { id: true, name: true, leadNo: true } },
  customer: { columns: { id: true, name: true, phone: true } },
  assignee: { columns: { id: true, name: true } },
} as const;

function formatFollowupTime(scheduledAt: Date | string | null): string {
  if (!scheduledAt) return 'Not scheduled';
  return new Date(scheduledAt).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function followupEmailBody(kind: 'created' | 'updated', scheduledAt: Date | string | null, status: string, type: string, notes: string | null, nextAction: string | null, extras: {
  clientName: string | null;
  clientPhone: string | null;
  tlName: string | null;
  tlEmail: string | null;
  adminEmails: string[];
}): string {
  const kindLabel = kind === 'created' ? 'Follow-up Created' : 'Follow-up Updated';
  const lines = [
    `SalesPoint CRM - ${kindLabel}`,
    '',
    `Client: ${extras.clientName ?? 'Unnamed client'}`,
    `Client phone: ${extras.clientPhone ?? '—'}`,
    `Responsible Team Leader: ${extras.tlName ?? '—'} (${extras.tlEmail ?? '—'})`,
    `Follow-up date & time: ${formatFollowupTime(scheduledAt)}`,
    `Type: ${type}`,
    `Status: ${status}`,
    `Notes: ${notes ?? '—'}`,
  ];
  if (nextAction) lines.push(`Next action: ${nextAction}`);
  lines.push('');
  lines.push(`Admin recipients: ${extras.adminEmails.join(', ') || '—'}`);
  return lines.join('\n');
}

async function getFollowupRecipientEmails(assignedTo: string | null): Promise<{ tlEmail: string | null; tlName: string | null; adminEmails: string[] }> {
  let tlEmail: string | null = null;
  let tlName: string | null = null;
  if (assignedTo) {
    const assignee = await db.query.users.findFirst({
      where: eq(users.id, assignedTo),
      columns: { id: true, name: true, email: true, role: true },
    });
    tlName = assignee?.name ?? null;
    tlEmail = assignee?.email?.trim() ?? null;
  }
  const adminEmails = await getAdminNotificationEmails();
  return { tlEmail, tlName, adminEmails };
}

async function queueFollowupNotification(
  kind: 'created' | 'updated',
  assignedTo: string | null,
  scheduledAt: Date | string | null,
  status: string,
  type: string,
  notes: string | null,
  nextAction: string | null,
  leadId: string | null,
  customerId: string | null,
  clientName: string | null,
  clientPhone: string | null,
): Promise<void> {
  try {
    const { tlEmail, tlName, adminEmails } = await getFollowupRecipientEmails(assignedTo);
    const body = followupEmailBody(kind, scheduledAt, status, type, notes, nextAction, { clientName, clientPhone, tlName, tlEmail, adminEmails });
    const kindLabel = kind === 'created' ? 'created' : 'updated';
    const recipients: string[] = [];
    for (const email of adminEmails) if (!recipients.includes(email)) recipients.push(email);

    const subject = `Follow-up ${kindLabel}: ${clientName ?? 'client'} - ${formatFollowupTime(scheduledAt)}`;
    const digestKey = `followup-${kind}:${assignedTo ?? 'unknown'}:${Date.now()}`;

    for (const to of recipients) {
      await enqueueAdminNotificationEmail(to, subject, body, {
        digestKey: `${digestKey}:${to}`,
        leadId: leadId ?? undefined,
        userId: assignedTo ?? undefined,
      });
    }
  } catch {
    /* notification failures must not fail the follow-up operation */
  }
}

export async function listFollowups(actor: Actor, f: FollowupListFilters): Promise<{ items: FollowupWithExtras[]; total: number }> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: any[] = [];
  const now = new Date();
  const todayStart = startOfDay();
  const todayEnd = endOfDay();

  if (ownerIds) {
    conds.push(inArray(followups.assignedTo, ownerIds));
    conds.push(or(
      isNull(followups.leadId),
      exists(db.select({ id: leads.id }).from(leads).where(and(sql`${leads.id} = ${followups.leadId}`, inArray(leads.ownerId, ownerIds))!)),
    )!);
    conds.push(or(
      isNull(followups.customerId),
      exists(db.select({ id: customers.id }).from(customers).where(and(sql`${customers.id} = ${followups.customerId}`, inArray(customers.ownerId, ownerIds))!)),
    )!);
  }
  if (f.assignedTo) conds.push(eq(followups.assignedTo, f.assignedTo));
  if (f.leadId) conds.push(eq(followups.leadId, f.leadId));
  if (f.customerId) conds.push(eq(followups.customerId, f.customerId));

  switch (f.view) {
    case 'today':
      conds.push(eq(followups.status, 'PENDING'), and(gte(followups.scheduledAt, todayStart), lte(followups.scheduledAt, todayEnd)));
      break;
    case 'upcoming':
      conds.push(eq(followups.status, 'PENDING'), gte(followups.scheduledAt, todayEnd));
      break;
    case 'overdue':
      conds.push(eq(followups.status, 'EXPIRED'), lte(followups.scheduledAt, now));
      break;
    case 'done':
      conds.push(eq(followups.status, 'COMPLETED'));
      break;
    case 'all':
      break;
  }

  // roll overdue statuses to EXPIRED
  if (f.view === 'overdue') {
    const overdueConds = [eq(followups.status, 'PENDING'), lte(followups.scheduledAt, now)];
    if (ownerIds) {
      overdueConds.push(inArray(followups.assignedTo, ownerIds));
      overdueConds.push(or(
        isNull(followups.leadId),
        exists(db.select({ id: leads.id }).from(leads).where(and(sql`${leads.id} = ${followups.leadId}`, inArray(leads.ownerId, ownerIds))!)),
      )!);
      overdueConds.push(or(
        isNull(followups.customerId),
        exists(db.select({ id: customers.id }).from(customers).where(and(sql`${customers.id} = ${followups.customerId}`, inArray(customers.ownerId, ownerIds))!)),
      )!);
    }
    await db.update(followups).set({ status: 'EXPIRED' }).where(and(...overdueConds));
  }

  const where = conds.length ? and(...conds) : undefined;
  const rows = await db.query.followups.findMany({
    where,
    with: WITH,
    orderBy: [asc(followups.scheduledAt)],
    limit: f.pageSize,
    offset: (f.page - 1) * f.pageSize,
  });
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(followups).where(where ?? sql`true`);

  return {
    items: rows.map((r) => {
      const { lead, customer, assignee, ...rest } = r;
      return {
        ...(rest as unknown as Followup),
        leadName: lead?.name ?? null,
        leadNo: lead?.leadNo ?? null,
        contactName: customer?.name ?? lead?.name ?? null,
        contactPhone: customer?.phone ?? null,
        assigneeName: assignee?.name ?? null,
      } as FollowupWithExtras;
    }),
    total: count,
  };
}

export async function createFollowup(actor: Actor, rawData: unknown): Promise<Followup> {
  const data = followupCreateSchema.parse(rawData);
  if (data.leadId) {
    const canAccess = await canAccessLead(actor, data.leadId);
    if (!canAccess) throw new ApiError(404, 'Lead not found');
  }
  if (data.customerId) {
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, data.customerId),
      columns: { ownerId: true, leadId: true },
    });
    if (!customer) throw new ApiError(404, 'Customer not found');
    await requireUserInScope(actor.user, customer.ownerId, 'Customer');
    if (data.leadId && customer.leadId && data.leadId !== customer.leadId) {
      throw new ApiError(422, 'Lead and customer do not match');
    }
  }
  const assignedTo = data.assignedTo ?? actor.user.id;
  await requireUserInScope(actor.user, assignedTo, 'Follow-up assignee');

  const scheduledAt = data.scheduledAt instanceof Date ? data.scheduledAt : new Date(data.scheduledAt);
  const reminderAt = data.reminderAt
    ? data.reminderAt instanceof Date
      ? data.reminderAt
      : new Date(data.reminderAt)
    : computeReminderAt(scheduledAt, data.remindBeforeMinutes);

  const [created] = await db
    .insert(followups)
    .values({
      leadId: data.leadId ?? null,
      customerId: data.customerId ?? null,
      type: data.type,
      scheduledAt,
      reminderAt,
      notes: data.notes ?? null,
      assignedTo,
      createdById: actor.user.id,
      remindBeforeMinutes: data.remindBeforeMinutes ?? 60,
    })
    .returning();

  if (data.leadId) {
    await db.insert(leadActivities).values({
      leadId: data.leadId,
      type: 'FOLLOWUP_CREATED',
      note: `Follow-up scheduled (${data.type}) at ${scheduledAt.toISOString()}`,
      performedById: actor.user.id,
      meta: { followupId: created.id, type: data.type },
    });
  }
  await scheduleFollowupReminder({
    followupId: created.id,
    userId: created.assignedTo ?? actor.user.id,
    scheduledAt: reminderAt.toISOString(),
    leadName: undefined,
  });
  await writeAudit({ actor, action: 'CREATE', entity: 'followup', entityId: created.id });

  // Notify the responsible Team Leader and all ADMINs about the new follow-up.
  const fuRow = await db.query.followups.findFirst({
    where: eq(followups.id, created.id),
    columns: { id: true, assignedTo: true, scheduledAt: true, status: true, type: true, notes: true, leadId: true, customerId: true },
  });
  if (fuRow) {
    let clientName: string | null = null;
    let clientPhone: string | null = null;
    if (fuRow.leadId) {
      const lead = await db.query.leads.findFirst({
        where: eq(leads.id, fuRow.leadId),
        columns: { id: true, name: true, phone: true },
      });
      clientName = lead?.name ?? null;
      clientPhone = lead?.phone ?? null;
    } else if (fuRow.customerId) {
      const customer = await db.query.customers.findFirst({
        where: eq(customers.id, fuRow.customerId),
        columns: { id: true, name: true, phone: true },
      });
      clientName = customer?.name ?? null;
      clientPhone = customer?.phone ?? null;
    }
    void queueFollowupNotification(
      'created',
      fuRow.assignedTo,
      fuRow.scheduledAt,
      fuRow.status,
      fuRow.type,
      fuRow.notes,
      null,
      fuRow.leadId,
      fuRow.customerId,
      clientName,
      clientPhone,
    );
  }

  if (data.leadId) await runAutomations('FOLLOWUP_DONE', { leadId: data.leadId, followupId: created.id, followupStatus: 'SCHEDULED' }, actor).catch(() => null);
  return created;
}

export async function updateFollowup(actor: Actor, id: string, rawData: unknown): Promise<Followup | null> {
  const data = followupUpdateSchema.parse(rawData);
  const existing = await db.query.followups.findFirst({ where: eq(followups.id, id) });
  if (!existing) throw new ApiError(404, 'Follow-up not found');
  await requireFollowupAccess(actor, existing);
  if (data.assignedTo !== undefined) await requireUserInScope(actor.user, data.assignedTo, 'Follow-up assignee');

  const patch: Record<string, unknown> = {};
  const scheduledAt = data.scheduledAt !== undefined
    ? data.scheduledAt instanceof Date ? data.scheduledAt : new Date(data.scheduledAt)
    : existing.scheduledAt;
  const reminderAt = data.reminderAt !== undefined
    ? data.reminderAt instanceof Date ? data.reminderAt : new Date(data.reminderAt)
    : data.scheduledAt !== undefined || data.remindBeforeMinutes !== undefined
      ? computeReminderAt(scheduledAt, data.remindBeforeMinutes ?? existing.remindBeforeMinutes)
      : existing.reminderAt;
  if (data.scheduledAt !== undefined) patch.scheduledAt = scheduledAt;
  if (data.reminderAt !== undefined || data.scheduledAt !== undefined) patch.reminderAt = reminderAt;
  if (data.type !== undefined) patch.type = data.type;
  if (data.notes !== undefined) patch.notes = data.notes ?? null;
  if (data.assignedTo !== undefined) patch.assignedTo = data.assignedTo;
  if (data.remindBeforeMinutes !== undefined) patch.remindBeforeMinutes = data.remindBeforeMinutes;
  if (data.scheduledAt !== undefined || data.reminderAt !== undefined) {
    if (existing.status === 'EXPIRED') patch.status = 'PENDING';
    patch.reminderSent = false;
  }

  const [updated] = await db.update(followups).set({ ...patch, updatedAt: new Date() }).where(eq(followups.id, id)).returning();
  const reminderChanged = updated &&
    (updated.reminderAt ?? updated.scheduledAt).getTime() !== (existing.reminderAt ?? existing.scheduledAt).getTime();
  const assigneeChanged = updated && updated.assignedTo !== existing.assignedTo;
  if (updated && (reminderChanged || assigneeChanged)) {
    await scheduleFollowupReminder({
      followupId: updated.id,
      userId: updated.assignedTo ?? actor.user.id,
      scheduledAt: (updated.reminderAt ?? updated.scheduledAt).toISOString(),
    });
  }
  await writeAudit({ actor, action: 'UPDATE', entity: 'followup', entityId: id });

  // Notify the responsible Team Leader and all ADMINs when the follow-up is updated.
  if (updated && (data.notes !== undefined || data.scheduledAt !== undefined || data.assignedTo !== undefined)) {
    const fuRow = await db.query.followups.findFirst({
      where: eq(followups.id, id),
      columns: { id: true, assignedTo: true, scheduledAt: true, status: true, type: true, notes: true, leadId: true, customerId: true },
    });
    if (fuRow) {
      let clientName: string | null = null;
      let clientPhone: string | null = null;
      if (fuRow.leadId) {
        const lead = await db.query.leads.findFirst({
          where: eq(leads.id, fuRow.leadId),
          columns: { id: true, name: true, phone: true },
        });
        clientName = lead?.name ?? null;
        clientPhone = lead?.phone ?? null;
      } else if (fuRow.customerId) {
        const customer = await db.query.customers.findFirst({
          where: eq(customers.id, fuRow.customerId),
          columns: { id: true, name: true, phone: true },
        });
        clientName = customer?.name ?? null;
        clientPhone = customer?.phone ?? null;
      }
      void queueFollowupNotification(
        'updated',
        fuRow.assignedTo,
        fuRow.scheduledAt,
        fuRow.status,
        fuRow.type,
        fuRow.notes,
        null,
        fuRow.leadId,
        fuRow.customerId,
        clientName,
        clientPhone,
      );
    }
  }

  return updated ?? null;
}

export async function completeFollowup(actor: Actor, id: string, rawData: unknown): Promise<{ updated: Followup | null; nextFollowup: Followup | null }> {
  const data = followupCompleteSchema.parse(rawData);
  const existing = await db.query.followups.findFirst({ where: eq(followups.id, id) });
  if (!existing) throw new ApiError(404, 'Follow-up not found');
  await requireFollowupAccess(actor, existing);

  const [updated] = await db
    .update(followups)
    .set({ status: 'COMPLETED', completedAt: new Date(), completedById: actor.user.id, notes: data.outcome ? existing.notes ? `${existing.notes}\n${data.outcome}` : data.outcome : existing.notes, updatedAt: new Date() })
    .where(and(eq(followups.id, id), eq(followups.status, 'PENDING')))
    .returning();
  if (!updated) throw new ApiError(409, 'Follow-up is no longer pending');

  let nextFollowup: Followup | null = null;
  if (data.nextFollowupAt) {
    const planned = data.nextFollowupAt instanceof Date ? data.nextFollowupAt : new Date(data.nextFollowupAt);
    const [nf] = await db
      .insert(followups)
      .values({
        leadId: existing.leadId,
        customerId: existing.customerId,
        type: data.nextFollowupType ?? 'CALL',
        scheduledAt: planned,
        reminderAt: planned,
        notes: data.nextFollowupNote ?? 'Next follow-up created after completion',
        assignedTo: existing.assignedTo,
        createdById: actor.user.id,
      })
      .returning();
    nextFollowup = nf;
    await db.update(followups).set({ nextFollowupId: nf.id, updatedAt: new Date() }).where(eq(followups.id, id));
    await scheduleFollowupReminder({ followupId: nf.id, userId: nf.assignedTo ?? actor.user.id, scheduledAt: planned.toISOString(), leadName: undefined });
  }

  if (existing.leadId) {
    await db.insert(leadActivities).values({
      leadId: existing.leadId,
      type: 'FOLLOWUP_CREATED',
      note: `Follow-up completed (${existing.type})${data.outcome ? ` — ${data.outcome}` : ''}`,
      performedById: actor.user.id,
      meta: { followupId: id, status: 'COMPLETED' },
    });
    await runAutomations('FOLLOWUP_DONE', { leadId: existing.leadId, followupId: id, followupStatus: 'COMPLETED' }, actor).catch(() => null);
  }
  await writeAudit({ actor, action: 'UPDATE', entity: 'followup', entityId: id, newValue: { status: 'COMPLETED' } });
  return { updated: updated ?? null, nextFollowup };
}

export async function deleteFollowup(actor: Actor, id: string): Promise<void> {
  const existing = await db.query.followups.findFirst({ where: eq(followups.id, id) });
  if (!existing) throw new ApiError(404, 'Follow-up not found');
  await requireFollowupAccess(actor, existing);
  await db.delete(followups).where(eq(followups.id, id));
  await writeAudit({ actor, action: 'DELETE', entity: 'followup', entityId: id });
}

/** Backfill overdue state (invoked opportunistically). */
export async function markOverdueFollowups(): Promise<number> {
  const res = await db
    .update(followups)
    .set({ status: 'EXPIRED', updatedAt: new Date() })
    .where(and(eq(followups.status, 'PENDING'), lte(followups.scheduledAt, new Date())));
  return res.rowCount ?? 0;
}

export { addDays };