import { db } from './db';
import { notifications, users, followups, leads, customers } from './db/schema';
import { inArray, isNull, eq, and } from 'drizzle-orm';
import { enqueueJobOnce, enqueueJobOnceDetailed, type EnqueueOutcome, hasJobHandler, registerJobHandler } from './queue';
import { isValidEmail } from './resend';

export interface NotifyArgs {
  type: string;
  title: string;
  body?: string;
  entityType?: string;
  entityId?: string;
  meta?: Record<string, unknown>;
}

/** Deterministic IST rendering for reminder text (server and client agree). */
function formatReminderTime(value: Date | string | null): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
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

/** Insert an in-app notification for one user. */
export async function notifyUser(userId: string, args: NotifyArgs): Promise<void> {
  try {
    await db.insert(notifications).values({
      userId,
      type: args.type,
      title: args.title,
      body: args.body,
      entityType: args.entityType,
      entityId: args.entityId,
      meta: args.meta,
    });
  } catch {
    /* notifications are best-effort */
  }
}

/** Insert notifications for many users. */
export async function notifyMany(userIds: string[], args: NotifyArgs): Promise<void> {
  if (!userIds.length) return;
  try {
    await db.insert(notifications).values(userIds.map((userId) => ({ userId, ...args }))).onConflictDoNothing();
  } catch {
    /* best-effort */
  }
}

/**
 * Insert the same notification for many users, but never twice for the same
 * user + type + entity. Use this for reminder/background-job notifications so a
 * retried job cannot produce duplicate in-app alerts.
 */
export async function notifyManyOnce(userIds: string[], args: NotifyArgs): Promise<void> {
  for (const userId of [...new Set(userIds)]) {
    await notifyUserOnce(userId, args);
  }
}

/**
 * Insert a notification for one user only if an equivalent one does not already
 * exist. The `notifications` table has no unique constraint, so this explicit
 * check is what keeps a retried request from producing duplicates.
 */
export async function notifyUserOnce(userId: string, args: NotifyArgs): Promise<void> {
  if (args.entityId) {
    try {
      const conds = [eq(notifications.userId, userId), eq(notifications.type, args.type)];
      if (args.entityType) conds.push(eq(notifications.entityType, args.entityType));
      conds.push(eq(notifications.entityId, args.entityId));
      const existing = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(...conds))
        .limit(1);
      if (existing.length > 0) return;
    } catch {
      /* fall through to the insert */
    }
  }
  await notifyUser(userId, args);
}

/** Notify an entire sales team (all active sales users). */
export async function notifyTeam(args: NotifyArgs): Promise<void> {
  try {
    const team = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.role, ['TEAM_LEADER']));
    await notifyMany(team.map((u) => u.id), args);
  } catch {
    /* best-effort */
  }
}

/**
 * Create the same in-app notification for every active ADMIN.
 *
 * Idempotent per admin: when `entityType` + `entityId` are supplied, an admin
 * who already has a notification of this `type` for that entity is skipped, so
 * a retried request cannot produce duplicate in-app notifications.
 */
export async function notifyAdmins(args: NotifyArgs): Promise<void> {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
    for (const admin of admins) {
      if (args.entityId) {
        const conds = [eq(notifications.userId, admin.id), eq(notifications.type, args.type)];
        if (args.entityType) conds.push(eq(notifications.entityType, args.entityType));
        conds.push(eq(notifications.entityId, args.entityId));
        const existing = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(and(...conds))
          .limit(1);
        if (existing.length > 0) continue;
      }
      await notifyUser(admin.id, args);
    }
  } catch {
    /* notifications are best-effort */
  }
}

export interface ReminderPayload {
  followupId: string;
  leadName?: string;
  userId: string;
  scheduledAt: string;
}

/** Enqueue a follow-up reminder that will fire an in-app notification at the right time. */
export async function scheduleFollowupReminder(p: ReminderPayload): Promise<void> {
  const at = new Date(p.scheduledAt);
  if (isNaN(at.getTime())) return;
  await enqueueJobOnce('REMINDER', p as unknown as Record<string, unknown>, {
    runAt: at,
    priority: 2,
    digestKey: `followup-reminder:${p.followupId}:${p.userId}:${at.toISOString()}`,
  });
}

export async function registerReminderHandler(): Promise<void> {
  if (!hasJobHandler('REMINDER')) {
    registerJobHandler('REMINDER', async (payload) => {
      const p = payload as unknown as ReminderPayload;
      const row = await db.query.followups.findFirst({
        where: (f, { eq }) => eq(f.id, p.followupId),
        columns: {
          status: true,
          assignedTo: true,
          scheduledAt: true,
          reminderAt: true,
          reminderSent: true,
          leadId: true,
          customerId: true,
          notes: true,
          type: true,
        },
      });
      const currentReminderAt = row?.reminderAt ?? row?.scheduledAt;
      if (
        !row ||
        !['PENDING', 'EXPIRED'].includes(row.status) ||
        row.assignedTo !== p.userId ||
        currentReminderAt?.toISOString() !== p.scheduledAt
      ) return;

      // Claim the reminder atomically: only the first execution proceeds, so a
      // retried job or a duplicate scheduler tick cannot send the alert twice.
      const claimed = await db
        .update(followups)
        .set({ reminderSent: true })
        .where(and(eq(followups.id, p.followupId), eq(followups.reminderSent, false)))
        .returning({ id: followups.id });
      if (claimed.length === 0) return;

      // Resolve a human-friendly client name and deep link for the alert.
      let clientName = p.leadName ?? null;
      let leadEmail: string | null = null;
      let customerEmail: string | null = null;
      let href = '/followups';
      const leadId = row.leadId;
      const customerId = row.customerId;
      if (leadId) {
        const lead = await db.query.leads.findFirst({
          where: (l, { eq }) => eq(l.id, leadId),
          columns: { name: true, leadNo: true, email: true },
        });
        if (lead) {
          clientName = lead.name ?? clientName;
          leadEmail = lead.email ?? null;
          href = `/leads/${leadId}`;
        }
      }
      if (customerId) {
        const customer = await db.query.customers.findFirst({
          where: (c, { eq }) => eq(c.id, customerId),
          columns: { name: true, customerNo: true, email: true },
        });
        if (customer) {
          clientName = clientName ?? customer.name ?? null;
          customerEmail = customer.email ?? null;
          if (!leadId) href = `/customers/${customerId}`;
        }
      }
      const clientEmail = [customerEmail, leadEmail]
        .map((value) => value?.trim())
        .find((value): value is string => typeof value === 'string' && Boolean(value) && isValidEmail(value));

      const when = formatReminderTime(currentReminderAt ?? row.scheduledAt);
      const body = [
        `A follow-up with ${clientName ?? 'a client'} is due soon.`,
        `Scheduled for: ${when}`,
        row.type ? `Channel: ${row.type}` : null,
        row.notes ? `Notes: ${row.notes}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      // In-app notification to the responsible TEAM_LEADER.
      await notifyUserOnce(p.userId, {
        type: 'FOLLOWUP_REMINDER',
        title: 'Follow-up due soon',
        body,
        entityType: 'followup',
        entityId: p.followupId,
        meta: {
          followupId: p.followupId,
          leadId: row.leadId,
          customerId: row.customerId,
          scheduledAt: (currentReminderAt ?? row.scheduledAt)?.toISOString() ?? null,
          url: href,
        },
      });

      // In-app notification to ADMIN (the single ADMIN account), independent of
      // the assignee's manager relationship.
      await notifyAdmins({
        type: 'FOLLOWUP_REMINDER',
        title: 'Follow-up due soon',
        body,
        entityType: 'followup',
        entityId: p.followupId,
        meta: {
          followupId: p.followupId,
          leadId: row.leadId,
          customerId: row.customerId,
          scheduledAt: (currentReminderAt ?? row.scheduledAt)?.toISOString() ?? null,
          url: href,
        },
      });

      // Keep the existing manager email path (idempotent by digest key).
      const assignee = await db.query.users.findFirst({
        where: (u, { eq }) => eq(u.id, p.userId),
        columns: { managerId: true, email: true, role: true, isActive: true },
      });
      if (assignee?.isActive && assignee.role === 'TEAM_LEADER' && assignee.email && isValidEmail(assignee.email)) {
        const outcome = await enqueueNotificationEmail(
          assignee.email.trim(),
          `Follow-up reminder: ${clientName ?? 'client'}`,
          body,
          {
            digestKey: `followup-assignee-reminder:${p.followupId}:${p.userId}:${p.scheduledAt}`,
            leadId: row.leadId ?? undefined,
            userId: p.userId,
          },
        );
        if (outcome.status === 'failed') {
          console.error(`[followup-reminder] could not queue assignee email for followup=${p.followupId}`);
        }
      }

      if (clientEmail && isValidEmail(clientEmail)) {
        const clientBody = [
          `Hello ${clientName ?? 'there'},`,
          '',
          'This is a reminder about your upcoming follow-up with SalesPoint CRM.',
          `Scheduled for: ${when}`,
          row.type ? `Contact method: ${row.type}` : null,
          '',
          'Please contact your SalesPoint representative if you need to make any changes.',
        ].filter(Boolean).join('\n');
        const outcome = await enqueueNotificationEmail(
          clientEmail.trim(),
          `Follow-up reminder: ${clientName ?? 'client'}`,
          clientBody,
          {
            digestKey: `followup-client-reminder:${p.followupId}:${clientEmail.trim()}:${p.scheduledAt}`,
            leadId: row.leadId ?? undefined,
            userId: p.userId,
          },
        );
        if (outcome.status === 'failed') {
          console.error(`[followup-reminder] could not queue client email for followup=${p.followupId}`);
        }
      }

      const managerId = assignee?.managerId;
      if (managerId) {
        const manager = await db.query.users.findFirst({
          where: (u, { eq }) => eq(u.id, managerId),
          columns: { id: true, role: true, isActive: true, email: true },
        });
        if (manager?.isActive && manager.role === 'ADMIN' && manager.email) {
          await enqueueJobOnceDetailed(
            'EMAIL',
            {
              to: manager.email,
              subject: `Follow-up reminder: ${clientName ?? 'lead'}`,
              text: body,
              leadId: row.leadId ?? undefined,
              userId: manager.id,
            },
            {
              digestKey: `followup-manager-reminder:${p.followupId}:${manager.id}:${p.scheduledAt}`,
              priority: 2,
              maxAttempts: 3,
            },
          );
        }
      }
    });
  }

  if (!hasJobHandler('NOTIFY')) {
    registerJobHandler('NOTIFY', async (payload) => {
      const data = payload as unknown as NotifyArgs & { userId: string; userIds?: string[] };
      if (data.userIds?.length) await notifyMany(data.userIds, { ...data });
      else if (data.userId) await notifyUser(data.userId, { ...data });
    });
  }
}

/** Resolve the configured ADMIN notification email addresses. */
export async function getAdminNotificationEmails(): Promise<string[]> {
  try {
    const rows = await db
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
    return rows
      .map((r) => r.email?.trim())
      .filter((e): e is string => Boolean(e) && isValidEmail(e));
  } catch {
    return [];
  }
}

/**
 * Enqueue a notification email to an ADMIN recipient. Idempotent per
 * recipient + digest key via `enqueueJobOnceDetailed`, so a retried producer
 * cannot double-send.
 */
export async function enqueueAdminNotificationEmail(
  to: string,
  subject: string,
  text: string,
  opts: NotificationEmailOptions,
): Promise<EnqueueOutcome> {
  return enqueueNotificationEmail(to, subject, text, opts);
}

export interface NotificationEmailOptions {
  digestKey: string;
  priority?: number;
  maxAttempts?: number;
  leadId?: string;
  userId?: string;
  html?: string;
  /** Sender override; meeting mail sets this to the verified CRM address. */
  from?: string;
  /** Display name for the From header, e.g. "Aadarsh Ojha via CRM". */
  fromName?: string;
  /** Reply-To for the message, e.g. the creating TEAM_LEADER's address. */
  replyTo?: string;
  /** Set for meeting emails so the handler can record delivery on the meeting. */
  meetingId?: string;
  /** Team member to notify in-app about the delivery outcome. */
  notifyUserId?: string;
  /** Skip the opportunistic drain so the caller can drain deterministically. */
  skipDrain?: boolean;
}

/** Enqueue any recipient email with the same idempotent CRM email-job behavior. */
export async function enqueueNotificationEmail(
  to: string,
  subject: string,
  text: string,
  opts: NotificationEmailOptions,
): Promise<EnqueueOutcome> {
  return enqueueJobOnceDetailed(
    'EMAIL',
    {
      to,
      subject,
      text,
      leadId: opts.leadId,
      userId: opts.userId,
      ...(opts.html ? { html: opts.html } : {}),
      ...(opts.from ? { from: opts.from } : {}),
      ...(opts.fromName ? { fromName: opts.fromName } : {}),
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(opts.meetingId ? { meetingId: opts.meetingId } : {}),
      ...(opts.notifyUserId ? { notifyUserId: opts.notifyUserId } : {}),
    },
    {
      digestKey: opts.digestKey,
      priority: opts.priority ?? 2,
      maxAttempts: opts.maxAttempts ?? 3,
      skipDrain: opts.skipDrain,
    },
  );
}

/**
 * Notify every configured ADMIN recipient by email. Best-effort: failures do
 * not propagate to the caller.
 */
export async function notifyAdminsByEmail(
  subject: string,
  text: string,
  opts: {
    digestKeyPrefix: string;
    priority?: number;
    maxAttempts?: number;
    leadId?: string;
    userId?: string;
    html?: string;
    from?: string;
    fromName?: string;
    replyTo?: string;
    meetingId?: string;
    notifyUserId?: string;
    skipDrain?: boolean;
  },
): Promise<void> {
  const emails = await getAdminNotificationEmails();
  for (const to of emails) {
    await enqueueAdminNotificationEmail(
      to,
      subject,
      text,
      {
        digestKey: `${opts.digestKeyPrefix}:${to}`,
        priority: opts.priority ?? 2,
        maxAttempts: opts.maxAttempts ?? 3,
        leadId: opts.leadId,
        userId: opts.userId,
        html: opts.html,
        from: opts.from,
        fromName: opts.fromName,
        replyTo: opts.replyTo,
        meetingId: opts.meetingId,
        notifyUserId: opts.notifyUserId,
        skipDrain: opts.skipDrain,
      },
    );
  }
}