import { db } from '../db';
import { and, asc, desc, eq, exists, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Meeting, Lead } from '../db/schema';
import { backgroundJobs, customers, meetings, leadActivities, leads, projects, users } from '../db/schema';
import { meetingCreateSchema, meetingUpdateSchema } from '../validators';
import { canAccessLead, changeStatus } from './leads';
import { runAutomations } from './automation';
import { requireUserInScope, resolveVisibleUserIds } from '../api';
import { writeAudit } from '../audit';
import { enqueueAdminNotificationEmail, enqueueNotificationEmail, getAdminNotificationEmails, notifyAdmins, notifyUserOnce } from '../notifications';
import { processDueJobs } from '../queue';
import { isValidEmail, senderDisplayName } from '../resend';

export interface MeetingListFilters {
  type: 'MEETING' | 'SITE_VISIT' | 'ALL';
  status?: string;
  from?: string;
  to?: string;
  q?: string;
  page: number;
  pageSize: number;
}

export type MeetingWithExtras = Meeting & {
  leadName: string | null;
  leadNo: string | null;
  contactName: string | null;
  projectName: string | null;
  assigneeName: string | null;
};

const WITH = {
  lead: { columns: { id: true, name: true, leadNo: true } },
  customer: { columns: { id: true, name: true, phone: true } },
  project: { columns: { id: true, name: true } },
  assignee: { columns: { id: true, name: true } },
} as const;

function formatMeetingTime(scheduledAt: Date | string | null): string {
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

function meetingEmailBody(kind: 'created' | 'rescheduled' | 'cancelled' | 'completed', meeting: {
  id: string;
  scheduledAt: Date | string | null;
  status: string;
  type: string;
  location: string | null;
  notes: string | null;
  feedback: string | null;
  nextAction: string | null;
  createdAt?: Date | string | null;
}, extras: {
  clientName: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  tlName: string | null;
  tlEmail: string | null;
  senderName: string | null;
  senderEmail: string | null;
  adminEmails: string[];
}): string {
  const kindLabel = {
    created: 'Meeting Scheduled',
    rescheduled: 'Meeting Rescheduled',
    cancelled: 'Meeting Cancelled',
    completed: 'Meeting Completed',
  }[kind];
  const kindVerb = {
    created: 'scheduled',
    rescheduled: 'rescheduled',
    cancelled: 'cancelled',
    completed: 'completed',
  }[kind];
  const actorLabel = kind === 'created' ? 'Meeting created by' : 'Meeting updated by';
  const lines = [
    `SalesPoint CRM - ${kindLabel}`,
    '',
    `Client: ${extras.clientName ?? 'Unnamed client'}`,
    `Client phone: ${extras.clientPhone ?? '—'}`,
    `Client email: ${extras.clientEmail ?? '—'}`,
    `${actorLabel}: ${extras.senderName ?? '—'}`,
    `Team Leader Email: ${extras.senderEmail ?? '—'}`,
    `Responsible Team Leader: ${extras.tlName ?? '—'} (${extras.tlEmail ?? '—'})`,
    `Meeting date & time: ${formatMeetingTime(meeting.scheduledAt)}`,
    `Location / link: ${meeting.location ?? '—'}`,
    `Purpose / notes: ${meeting.notes ?? '—'}`,
    `Status: ${meeting.status}`,
    `Meeting type: ${meeting.type}`,
    ...(meeting.createdAt ? [`Created at: ${formatMeetingTime(meeting.createdAt)}`] : []),
  ];
  if (meeting.feedback) lines.push(`Feedback: ${meeting.feedback}`);
  if (meeting.nextAction) lines.push(`Next action: ${meeting.nextAction}`);
  lines.push('');
  lines.push(`Admin recipients: ${extras.adminEmails.join(', ') || '—'}`);
  return lines.join('\n');
}

function clientMeetingEmailBody(
  kind: 'created' | 'rescheduled' | 'cancelled' | 'completed',
  meeting: { scheduledAt: Date | string | null; type: string; location: string | null },
  clientName: string | null,
): string {
  const verb = {
    created: 'scheduled',
    rescheduled: 'rescheduled',
    cancelled: 'cancelled',
    completed: 'completed',
  }[kind];
  const meetingName = meeting.type === 'SITE_VISIT' ? 'site visit' : 'meeting';
  return [
    `Hello ${clientName ?? 'there'},`,
    '',
    `Your ${meetingName} has been ${verb}.`,
    `Date & time: ${formatMeetingTime(meeting.scheduledAt)}`,
    meeting.location ? `Location: ${meeting.location}` : null,
    '',
    'Please contact your SalesPoint representative if you have any questions.',
  ].filter(Boolean).join('\n');
}

function meetingEmailHtml(kind: 'created' | 'rescheduled' | 'cancelled' | 'completed', meeting: {
  id: string;
  scheduledAt: Date | string | null;
  status: string;
  type: string;
  location: string | null;
  notes: string | null;
  feedback: string | null;
  nextAction: string | null;
  createdAt?: Date | string | null;
}, extras: {
  clientName: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  tlName: string | null;
  tlEmail: string | null;
  senderName: string | null;
  senderEmail: string | null;
  adminEmails: string[];
}): string {
  const kindLabel = {
    created: 'Meeting Scheduled',
    rescheduled: 'Meeting Rescheduled',
    cancelled: 'Meeting Cancelled',
    completed: 'Meeting Completed',
  }[kind];
  const kindAccent = {
    created: '#0f766e',
    rescheduled: '#b45309',
    cancelled: '#b91c1c',
    completed: '#047857',
  }[kind];
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || '';
  const meetingsUrl = appUrl ? `${appUrl}/meetings` : '/meetings';
  const rows: { label: string; value: string }[] = [
    { label: 'Client', value: extras.clientName ?? 'Unnamed client' },
    { label: 'Client phone', value: extras.clientPhone ?? '—' },
    { label: 'Client email', value: extras.clientEmail ?? '—' },
    { label: kind === 'created' ? 'Meeting created by' : 'Meeting updated by', value: extras.senderName ?? '—' },
    { label: 'Team Leader Email', value: extras.senderEmail ?? '—' },
    { label: 'Responsible Team Leader', value: `${extras.tlName ?? '—'}${extras.tlEmail ? ` (${extras.tlEmail})` : ''}` },
    { label: 'Meeting date & time', value: formatMeetingTime(meeting.scheduledAt) },
    { label: 'Location / link', value: meeting.location ?? '—' },
    { label: 'Purpose / notes', value: meeting.notes ?? '—' },
    { label: 'Status', value: meeting.status },
    { label: 'Meeting type', value: meeting.type },
    ...(meeting.createdAt ? [{ label: 'Created at', value: formatMeetingTime(meeting.createdAt) }] : []),
    ...(meeting.feedback ? [{ label: 'Feedback', value: meeting.feedback }] : []),
    ...(meeting.nextAction ? [{ label: 'Next action', value: meeting.nextAction }] : []),
  ];
  const tableRows = rows
    .map(
      (row) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;vertical-align:top;font-weight:600;color:#111827;width:32%;">${row.label}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;vertical-align:top;color:#374151;">${row.value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')}</td>
        </tr>`,
    )
    .join('');
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8fafc;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background-color:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
            <tr>
              <td style="background-color:${kindAccent};padding:20px 24px;">
                <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:-0.01em;">SalesPoint CRM</p>
                <p style="margin:6px 0 0 0;color:#ffffff;font-size:14px;opacity:0.9;">${kindLabel}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <p style="margin:0 0 16px 0;font-size:15px;color:#111827;">Hello,</p>
                <p style="margin:0 0 20px 0;font-size:15px;color:#374151;line-height:1.5;">A ${
                  kind === 'created' ? 'new meeting has been scheduled' : `meeting has been ${kind}`
                }. Here are the details:</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e5e7eb;border-radius:6px;">
                  ${tableRows}
                </table>
                ${
                  appUrl
                    ? `<p style="margin:24px 0 0 0;"><a href="${meetingsUrl}" style="display:inline-block;background-color:${kindAccent};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;">View in CRM</a></p>`
                    : ''
                }
                <p style="margin:24px 0 0 0;font-size:13px;color:#6b7280;">You are receiving this because you are an admin or the responsible team leader for this meeting.</p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#f9fafb;padding:16px 24px;border-top:1px solid #e5e7eb;">
                <p style="margin:0;font-size:12px;color:#9ca3af;">SalesPoint CRM — automated notification. Do not reply to this email.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function getMeetingRecipientEmails(assignedTo: string | null): Promise<{ tlEmail: string | null; tlName: string | null; adminEmails: string[] }> {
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

/**
 * The TEAM_LEADER who triggered a meeting email, resolved from the database.
 * The authenticated actor's id is the key; a browser can never supply it.
 */
export interface MeetingSender {
  name: string | null;
  email: string | null;
}

/**
 * Load a user's registered name and email from the database.
 *
 * Meeting notifications must identify the real account that performed the
 * action, so the identity always comes from the `users` row (never from the
 * request body). `fallbackName` only covers a missing/renamed user row.
 */
export async function loadUserIdentity(
  userId: string | null | undefined,
  fallbackName?: string | null,
): Promise<MeetingSender> {
  if (userId) {
    const row = await db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true },
    });
    if (row) {
      return {
        name: row.name?.trim() || fallbackName?.trim() || null,
        email: row.email?.trim() || null,
      };
    }
  }
  return { name: fallbackName?.trim() || null, email: null };
}

/**
 * Compute the per-message sender headers for a meeting notification.
 *
 * The envelope `From` stays on the verified CRM mailbox (the transport resolves
 * it), while the display name and Reply-To carry the TEAM_LEADER identity. No
 * arbitrary user address is ever used as the actual sender.
 */
export function meetingSenderHeaders(sender: MeetingSender): { fromName: string; replyTo?: string } {
  return {
    fromName: senderDisplayName(sender.name),
    ...(sender.email ? { replyTo: sender.email } : {}),
  };
}

async function queueMeetingNotification(
  kind: 'created' | 'rescheduled' | 'cancelled' | 'completed',
  meeting: {
    id: string;
    assignedTo: string | null;
    scheduledAt: Date | string | null;
    status: string;
    type: string;
    location: string | null;
    notes: string | null;
    feedback: string | null;
    nextAction: string | null;
    leadId: string | null;
    customerId: string | null;
    createdAt?: Date | string | null;
  },
  clientName: string | null,
  clientPhone: string | null,
  clientEmail: string | null,
  sender: MeetingSender,
): Promise<void> {
  try {
    const { tlEmail, tlName, adminEmails } = await getMeetingRecipientEmails(meeting.assignedTo);
    const { fromName, replyTo } = meetingSenderHeaders(sender);
    const body = meetingEmailBody(kind, meeting, {
      clientName,
      clientPhone,
      clientEmail,
      tlName,
      tlEmail,
      senderName: sender.name,
      senderEmail: sender.email,
      adminEmails,
    });
    const html = meetingEmailHtml(kind, meeting, {
      clientName,
      clientPhone,
      clientEmail,
      tlName,
      tlEmail,
      senderName: sender.name,
      senderEmail: sender.email,
      adminEmails,
    });
    const kindVerb = {
      created: 'scheduled',
      rescheduled: 'rescheduled',
      cancelled: 'cancelled',
      completed: 'completed',
    }[kind];

    const recipients: string[] = [];
    for (const email of adminEmails) if (!recipients.includes(email)) recipients.push(email);

    const subject = kind === 'created'
      ? `New Meeting Created — ${clientName ?? 'client'}`
      : `Meeting ${kindVerb}: ${clientName ?? 'client'} - ${formatMeetingTime(meeting.scheduledAt)}`;
    const digestKey = `meeting-${kind}:${meeting.id}`;

    if (recipients.length === 0) {
      console.warn(`[meeting-email] no active ADMIN recipients configured for meeting=${meeting.id}`);
    }
    for (const to of recipients) {
      try {
        const outcome = await enqueueAdminNotificationEmail(to, subject, body, {
          digestKey: `${digestKey}:${to}`,
          leadId: meeting.leadId ?? undefined,
          userId: meeting.assignedTo ?? undefined,
          html,
          // Envelope sender stays on the verified CRM mailbox; the transport
          // resolves it. `fromName` and `replyTo` carry the TEAM_LEADER identity
          // without spoofing an unauthorized address.
          fromName,
          replyTo,
        });
        if (outcome.status !== 'queued') {
          console.warn(`[meeting-email] ${outcome.status} meeting=${meeting.id} to=${to}`);
        }
      } catch (err) {
        console.error(`[meeting-email] failed to enqueue ADMIN email for meeting=${meeting.id} to=${to}`, err);
      }
    }
    const customerEmail = clientEmail?.trim();
    if (customerEmail && isValidEmail(customerEmail)) {
      const customerSubject = `Your ${meeting.type === 'SITE_VISIT' ? 'site visit' : 'meeting'} has been ${kindVerb}`;
      try {
        const outcome = await enqueueNotificationEmail(
          customerEmail,
          customerSubject,
          clientMeetingEmailBody(kind, meeting, clientName),
          {
            digestKey: `meeting-client-${kind}:${meeting.id}:${customerEmail}`,
            leadId: meeting.leadId ?? undefined,
            userId: meeting.assignedTo ?? undefined,
            fromName,
            replyTo,
          },
        );
        if (outcome.status !== 'queued') {
          console.warn(`[meeting-email] ${outcome.status} customer copy meeting=${meeting.id}`);
        }
      } catch (err) {
        console.error(`[meeting-email] failed to enqueue customer copy for meeting=${meeting.id}`, err);
      }
    }
  } catch (err) {
    console.error(`[meeting-email] failed to enqueue notification for meeting=${meeting.id}`, err);
  }
}

async function resolveMeetingClient(
  leadId: string | null,
  customerId: string | null,
): Promise<{ name: string | null; phone: string | null; email: string | null }> {
  const [lead, customer] = await Promise.all([
    leadId
      ? db.query.leads.findFirst({
          where: eq(leads.id, leadId),
          columns: { id: true, name: true, phone: true, email: true },
        })
      : Promise.resolve(null),
    customerId
      ? db.query.customers.findFirst({
          where: eq(customers.id, customerId),
          columns: { id: true, name: true, phone: true, email: true },
        })
      : Promise.resolve(null),
  ]);
  const email = [lead?.email, customer?.email]
    .map((value) => value?.trim())
    .find((value): value is string => typeof value === 'string' && Boolean(value) && isValidEmail(value));
  return {
    name: lead?.name ?? customer?.name ?? null,
    phone: lead?.phone ?? customer?.phone ?? null,
    email: email ?? null,
  };
}

/** Access checks shared by the create and email-preview paths (no DB writes). */
async function assertMeetingDraftAccess(actor: Actor, data: { leadId?: string; customerId?: string }): Promise<void> {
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
}

export interface MeetingEmailPreview {
  /** ADMIN address the notification will be sent to (from the database). */
  to: string;
  /** Envelope sender address; the configured provider must authorize it. */
  from: string;
  /** Display name for the From header, e.g. "Aadarsh Ojha via CRM". */
  fromName: string;
  /** Reply-To address (the creating TEAM_LEADER's registered email). */
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
  adminEmails: string[];
  clientEmail: string | null;
  meeting: {
    id: string;
    type: string;
    scheduledAt: string;
    status: string;
    location: string | null;
    notes: string | null;
    createdAt: string;
  };
}

/**
 * Build the "Send Email to Admin" preview without writing anything.
 *
 * The ADMIN recipient comes from the database, and the subject/body are produced
 * by the same renderers the real send uses, so what the TEAM_LEADER reviews is
 * exactly what will be delivered.
 */
export async function buildMeetingEmailPreview(actor: Actor, rawData: unknown): Promise<MeetingEmailPreview> {
  const data = meetingCreateSchema.parse(rawData);
  await assertMeetingDraftAccess(actor, data);
  const assignedTo = data.assignedTo ?? actor.user.id;
  await requireUserInScope(actor.user, assignedTo, 'Meeting assignee');

  const scheduledAt = data.scheduledAt instanceof Date ? data.scheduledAt : new Date(data.scheduledAt);
  const client = await resolveMeetingClient(data.leadId ?? null, data.customerId ?? null);
  const { tlEmail, tlName, adminEmails } = await getMeetingRecipientEmails(assignedTo);
  // The preview must show the identity of the authenticated TEAM_LEADER, read
  // from the database - never a value supplied by the browser.
  const sender = await loadUserIdentity(actor.user.id, actor.user.name);
  const { fromName, replyTo } = meetingSenderHeaders(sender);
  const createdAt = new Date();
  const meetingLike = {
    id: 'preview',
    scheduledAt,
    status: data.status,
    type: data.type,
    location: data.location ?? null,
    notes: data.notes ?? null,
    feedback: data.feedback ?? null,
    nextAction: data.nextAction ?? null,
    createdAt,
  };
  const subject = `New Meeting Created — ${client.name ?? 'client'}`;
  const extras = {
    clientName: client.name,
    clientPhone: client.phone,
    clientEmail: client.email,
    tlName,
    tlEmail,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };

  const to = adminEmails[0] ?? '';
  return {
    to,
    from: to,
    fromName,
    replyTo: replyTo ?? null,
    subject,
    text: meetingEmailBody('created', meetingLike, extras),
    html: meetingEmailHtml('created', meetingLike, extras),
    adminEmails,
    clientEmail: client.email?.trim() && isValidEmail(client.email.trim()) ? client.email.trim() : null,
    meeting: {
      id: 'preview',
      type: data.type,
      scheduledAt: scheduledAt.toISOString(),
      status: data.status,
      location: data.location ?? null,
      notes: data.notes ?? null,
      createdAt: createdAt.toISOString(),
    },
  };
}

export type MeetingEmailStatus = 'SENT' | 'FAILED' | 'QUEUED';

export interface MeetingEmailSendResult {
  status: MeetingEmailStatus;
  to: string | null;
  error: string | null;
}

/**
 * Send (or retry) the ADMIN notification email for an existing meeting.
 *
 * The job is enqueued with the opportunistic drain disabled and then drained
 * explicitly, so the returned status is a real provider outcome (SENT / FAILED)
 * rather than "enqueued". Re-running is safe: the digest key deduplicates the
 * job, and a previously FAILED job is reset so an explicit retry can run again.
 */
export async function sendMeetingEmail(
  actor: Actor,
  meetingId: string,
  opts: { notifyUserId?: string } = {},
): Promise<MeetingEmailSendResult> {
  const existing = await db.query.meetings.findFirst({ where: eq(meetings.id, meetingId) });
  if (!existing) throw new ApiError(404, 'Meeting not found');
  await requireMeetingAccess(actor, existing);

  const meetingRow = await db.query.meetings.findFirst({
    where: eq(meetings.id, meetingId),
    columns: {
      id: true,
      assignedTo: true,
      scheduledAt: true,
      status: true,
      type: true,
      location: true,
      notes: true,
      leadId: true,
      customerId: true,
      feedback: true,
      nextAction: true,
      createdAt: true,
      createdById: true,
    },
  });
  if (!meetingRow) throw new ApiError(404, 'Meeting not found');

  const client = await resolveMeetingClient(meetingRow.leadId, meetingRow.customerId);
  const { tlEmail, tlName, adminEmails } = await getMeetingRecipientEmails(meetingRow.assignedTo);
  if (adminEmails.length === 0) {
    throw new ApiError(422, 'No active ADMIN email is configured to receive the meeting notification.');
  }

  const notifyUserId = opts.notifyUserId ?? meetingRow.assignedTo ?? actor.user.id;
  // The retry must identify the original creator, resolved from the DB by the
  // stored createdById (falling back to the actor only for legacy rows).
  const sender = await loadUserIdentity(meetingRow.createdById, actor.user.name);
  const { fromName, replyTo } = meetingSenderHeaders(sender);

  const subject = `New Meeting Created — ${client.name ?? 'client'}`;
  const extras = {
    clientName: client.name,
    clientPhone: client.phone,
    clientEmail: client.email,
    tlName,
    tlEmail,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };
  const text = meetingEmailBody('created', meetingRow, extras);
  const html = meetingEmailHtml('created', meetingRow, extras);

  const digestKeys: string[] = [];
  let enqueueError: string | null = null;

  for (const to of adminEmails) {
    const digestKey = `meeting-created:${meetingId}:${to}`;
    digestKeys.push(digestKey);
    const outcome = await enqueueAdminNotificationEmail(to, subject, text, {
      digestKey,
      leadId: meetingRow.leadId ?? undefined,
      userId: meetingRow.assignedTo ?? undefined,
      html,
      // Envelope sender is the verified CRM mailbox; `fromName`/`replyTo`
      // carry the TEAM_LEADER identity without spoofing From.
      fromName,
      replyTo,
      meetingId,
      notifyUserId,
      skipDrain: true,
    });
    if (outcome.status === 'failed') {
      enqueueError = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
      continue;
    }
    if (outcome.status === 'duplicate') {
      // A previous attempt may have exhausted its retries; reset it so the
      // explicit drain below can try again instead of silently doing nothing.
      const job = await db.query.backgroundJobs.findFirst({
        where: eq(backgroundJobs.digestKey, digestKey),
        columns: { id: true, status: true },
      });
      if (job?.status === 'FAILED') {
        await db
          .update(backgroundJobs)
          .set({ status: 'PENDING', attempts: 0, lastError: null, runAt: new Date(), updatedAt: new Date() })
          .where(eq(backgroundJobs.id, job.id));
      }
    }
  }

  const customerEmail = client.email?.trim();
  if (customerEmail && isValidEmail(customerEmail)) {
    const digestKey = `meeting-client-created:${meetingId}:${customerEmail}`;
    digestKeys.push(digestKey);
    const outcome = await enqueueNotificationEmail(
      customerEmail,
      `Your ${meetingRow.type === 'SITE_VISIT' ? 'site visit' : 'meeting'} has been scheduled`,
      clientMeetingEmailBody('created', meetingRow, client.name),
      {
        digestKey,
        leadId: meetingRow.leadId ?? undefined,
        userId: meetingRow.assignedTo ?? undefined,
        fromName,
        replyTo,
        skipDrain: true,
      },
    );
    if (outcome.status === 'failed') {
      enqueueError = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
    } else if (outcome.status === 'duplicate') {
      const job = await db.query.backgroundJobs.findFirst({
        where: eq(backgroundJobs.digestKey, digestKey),
        columns: { id: true, status: true },
      });
      if (job?.status === 'FAILED') {
        await db
          .update(backgroundJobs)
          .set({ status: 'PENDING', attempts: 0, lastError: null, runAt: new Date(), updatedAt: new Date() })
          .where(eq(backgroundJobs.id, job.id));
      }
    }
  }

  try {
    await processDueJobs(50);
  } catch (err) {
    enqueueError = err instanceof Error ? err.message : String(err);
  }

  const jobs = await db
    .select({ status: backgroundJobs.status, lastError: backgroundJobs.lastError })
    .from(backgroundJobs)
    .where(inArray(backgroundJobs.digestKey, digestKeys));

  const failed = jobs.find((j) => j.status === 'FAILED');
  let status: MeetingEmailStatus;
  let error: string | null = enqueueError;
  if (failed) {
    status = 'FAILED';
    error = failed.lastError ?? error ?? 'Email delivery failed';
  } else if (enqueueError) {
    status = 'FAILED';
    error = enqueueError;
  } else if (jobs.length > 0 && jobs.every((j) => j.status === 'DONE')) {
    status = 'SENT';
    error = null;
  } else {
    status = 'QUEUED';
  }

  return { status, to: adminEmails[0] ?? null, error };
}

const MEETING_REQUEST_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Idempotently create the meeting that a "Send Email to Admin" request belongs
 * to. A client-supplied `requestKey` is persisted in `meetings.meta`, so a retry
 * after a lost response returns the same meeting instead of creating a duplicate.
 */
export async function createMeetingForEmail(actor: Actor, rawData: unknown, requestKey?: string): Promise<Meeting> {
  if (requestKey !== undefined && (typeof requestKey !== 'string' || !MEETING_REQUEST_KEY_RE.test(requestKey))) {
    throw new ApiError(422, 'Invalid request key');
  }
  return createMeeting(actor, rawData, { skipEmail: true, requestKey });
}

async function requireMeetingAccess(actor: Actor, row: Meeting): Promise<void> {
  await requireUserInScope(actor.user, row.assignedTo, 'Meeting');
  if (row.leadId && !(await canAccessLead(actor, row.leadId))) {
    throw new ApiError(404, 'Meeting not found');
  }
  if (row.customerId) {
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, row.customerId),
      columns: { ownerId: true, leadId: true },
    });
    if (!customer) throw new ApiError(404, 'Meeting not found');
    await requireUserInScope(actor.user, customer.ownerId, 'Meeting');
    if (row.leadId && customer.leadId && row.leadId !== customer.leadId) {
      throw new ApiError(404, 'Meeting not found');
    }
  }
}

export async function listMeetings(actor: Actor, f: MeetingListFilters): Promise<{ items: MeetingWithExtras[]; total: number }> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: any[] = [];
  if (ownerIds) {
    conds.push(inArray(meetings.assignedTo, ownerIds));
    conds.push(or(
      isNull(meetings.leadId),
      exists(db.select({ id: leads.id }).from(leads).where(and(sql`${leads.id} = ${meetings.leadId}`, inArray(leads.ownerId, ownerIds)))),
    ));
    conds.push(or(
      isNull(meetings.customerId),
      exists(db.select({ id: customers.id }).from(customers).where(and(sql`${customers.id} = ${meetings.customerId}`, inArray(customers.ownerId, ownerIds)))),
    ));
  }
  if (f.type !== 'ALL') conds.push(eq(meetings.type, f.type));
  if (f.status) conds.push(eq(meetings.status, f.status));
  if (f.from) conds.push(sql`${meetings.scheduledAt} >= ${new Date(f.from)}`);
  if (f.to) conds.push(sql`${meetings.scheduledAt} <= ${new Date(f.to)}`);
  if (f.q?.trim()) {
    const pattern = `%${f.q.trim()}%`;
    conds.push(or(
      ilike(meetings.title, pattern),
      ilike(meetings.location, pattern),
      ilike(meetings.notes, pattern),
      ilike(meetings.unitNo, pattern),
      exists(db.select({ id: leads.id }).from(leads).where(and(sql`${leads.id} = ${meetings.leadId}`, ilike(leads.name, pattern)))),
      exists(db.select({ id: customers.id }).from(customers).where(and(sql`${customers.id} = ${meetings.customerId}`, ilike(customers.name, pattern)))),
      exists(db.select({ id: projects.id }).from(projects).where(and(sql`${projects.id} = ${meetings.projectId}`, ilike(projects.name, pattern)))),
      exists(db.select({ id: users.id }).from(users).where(and(sql`${users.id} = ${meetings.assignedTo}`, ilike(users.name, pattern)))),
    )!);
  }

  const where = conds.length ? and(...conds) : undefined;
  const rows = await db.query.meetings.findMany({
    where,
    with: WITH,
    orderBy: [asc(meetings.scheduledAt)],
    limit: f.pageSize,
    offset: (f.page - 1) * f.pageSize,
  });
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(meetings).where(where ?? sql`true`);

  return {
    items: rows.map((r) => {
      const { lead, customer, project, assignee, ...rest } = r;
      return {
        ...(rest as unknown as Meeting),
        leadName: lead?.name ?? null,
        leadNo: lead?.leadNo ?? null,
        contactName: customer?.name ?? lead?.name ?? null,
        projectName: project?.name ?? null,
        assigneeName: assignee?.name ?? null,
      } as MeetingWithExtras;
    }),
    total: count,
  };
}

export interface CreateMeetingOptions {
  /** Skip enqueueing the ADMIN notification email (the caller sends it explicitly). */
  skipEmail?: boolean;
  /** Idempotency key persisted in `meetings.meta` so a retry returns the same row. */
  requestKey?: string;
}

export async function createMeeting(
  actor: Actor,
  rawData: unknown,
  opts: CreateMeetingOptions = {},
): Promise<Meeting> {
  // Idempotency: a retried "send email to admin" request must not create a second
  // meeting. The key lives in the JSONB `meta` column, keyed on the creator.
  if (opts.requestKey) {
    const existing = await db
      .select()
      .from(meetings)
      .where(sql`${meetings.meta} ->> 'requestKey' = ${opts.requestKey}`)
      .limit(1);
    const prior = existing[0];
    if (prior && prior.createdById === actor.user.id) return prior;
  }

  const data = meetingCreateSchema.parse(rawData);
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
  if (data.projectId) {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, data.projectId),
      columns: { id: true },
    });
    if (!project) throw new ApiError(404, 'Property not found');
  }
  const assignedTo = data.assignedTo ?? actor.user.id;
  await requireUserInScope(actor.user, assignedTo, 'Meeting assignee');

  const scheduledAt = data.scheduledAt instanceof Date ? data.scheduledAt : new Date(data.scheduledAt);
  const [created] = await db
    .insert(meetings)
    .values({
      leadId: data.leadId ?? null,
      customerId: data.customerId ?? null,
      projectId: data.projectId ?? null,
      unitNo: data.unitNo || null,
      type: data.type,
      visitNumber: data.visitNumber ?? null,
      title: data.title ?? null,
      scheduledAt,
      status: data.status,
      location: data.location ?? null,
      notes: data.notes ?? null,
      assignedTo,
      createdById: actor.user.id,
      meta: opts.requestKey ? { requestKey: opts.requestKey } : {},
    })
    .returning();

  if (data.leadId) {
    const typeLabel = data.type === 'SITE_VISIT' ? `Site visit #${data.visitNumber ?? 1}` : 'Meeting';
    await db.insert(leadActivities).values({
      leadId: data.leadId,
      type: data.type === 'SITE_VISIT' ? 'SITE_VISIT' : 'MEETING',
      note: `${typeLabel} created: ${scheduledAt.toISOString()}`,
      performedById: actor.user.id,
      meta: { meetingId: created.id, status: data.status, visitNumber: data.visitNumber ?? null },
    });
  }
  await writeAudit({ actor, action: 'CREATE', entity: data.type === 'SITE_VISIT' ? 'visit' : 'meeting', entityId: created.id });

  // Notify the responsible Team Leader and all ADMINs about the new meeting.
  const meetingRow = await db.query.meetings.findFirst({
    where: eq(meetings.id, created.id),
    columns: { id: true, assignedTo: true, scheduledAt: true, status: true, type: true, location: true, notes: true, leadId: true, customerId: true, feedback: true, nextAction: true, createdAt: true },
  });
  if (meetingRow) {
    // Identity of the TEAM_LEADER who created the meeting, read from the DB.
    const sender = await loadUserIdentity(actor.user.id, actor.user.name);
    let clientName: string | null = null;
    let clientPhone: string | null = null;
    let clientEmail: string | null = null;
    if (meetingRow.leadId) {
      const lead = await db.query.leads.findFirst({
        where: eq(leads.id, meetingRow.leadId),
        columns: { id: true, name: true, phone: true, email: true },
      });
      clientName = lead?.name ?? null;
      clientPhone = lead?.phone ?? null;
      clientEmail = lead?.email ?? null;
    } else if (meetingRow.customerId) {
      const customer = await db.query.customers.findFirst({
        where: eq(customers.id, meetingRow.customerId),
        columns: { id: true, name: true, phone: true, email: true },
      });
      clientName = customer?.name ?? null;
      clientPhone = customer?.phone ?? null;
      clientEmail = customer?.email ?? null;
    }
    const typeLabel = meetingRow.type === 'SITE_VISIT' ? 'site visit' : 'meeting';
    const details = [meetingRow.location, meetingRow.notes].filter(Boolean).join(' · ');
    // In-app notification for every active ADMIN, idempotent per meeting.
    await notifyAdmins({
      type: 'MEETING_CREATED',
      title: 'New meeting scheduled',
      body: `${actor.user.name ?? 'A team member'} created a new ${typeLabel} with ${clientName ?? 'a client'} scheduled for ${formatMeetingTime(meetingRow.scheduledAt)}.${details ? ` ${details}` : ''}`,
      entityType: 'meeting',
      entityId: meetingRow.id,
      meta: {
        meetingId: meetingRow.id,
        type: meetingRow.type,
        clientName,
        scheduledAt: meetingRow.scheduledAt instanceof Date ? meetingRow.scheduledAt.toISOString() : meetingRow.scheduledAt,
        createdBy: actor.user.name ?? null,
        createdById: actor.user.id,
        url: '/meetings',
      },
    });
    // Notify the responsible TEAM_LEADER directly, once per meeting.
    if (meetingRow.assignedTo && meetingRow.assignedTo !== actor.user.id) {
      await notifyUserOnce(meetingRow.assignedTo, {
        type: 'MEETING_CREATED',
        title: 'New meeting assigned to you',
        body: `${actor.user.name ?? 'A team member'} scheduled a ${typeLabel} with ${clientName ?? 'a client'} for ${formatMeetingTime(meetingRow.scheduledAt)}.${details ? ` ${details}` : ''}`,
        entityType: 'meeting',
        entityId: meetingRow.id,
        meta: {
          meetingId: meetingRow.id,
          type: meetingRow.type,
          clientName,
          scheduledAt: meetingRow.scheduledAt instanceof Date ? meetingRow.scheduledAt.toISOString() : meetingRow.scheduledAt,
          createdBy: actor.user.name ?? null,
          url: '/meetings',
        },
      });
    }
    // Awaited so the job is durably queued before the response returns (safe on
    // serverless, where fire-and-forget work may never run). The helper swallows
    // its own errors, so a queue failure cannot fail the created meeting.
    if (!opts.skipEmail) {
      await queueMeetingNotification('created', meetingRow, clientName, clientPhone, clientEmail, sender);
    }
  }

  return created;
}

export async function updateMeeting(actor: Actor, id: string, rawData: unknown): Promise<Meeting | null> {
  const data = meetingUpdateSchema.parse(rawData);
  const existing = await db.query.meetings.findFirst({ where: eq(meetings.id, id) });
  if (!existing) throw new ApiError(404, 'Meeting not found');
  await requireMeetingAccess(actor, existing);
  if (data.assignedTo !== undefined) await requireUserInScope(actor.user, data.assignedTo, 'Meeting assignee');

  const patch: Record<string, unknown> = {};
  if (data.scheduledAt !== undefined) patch.scheduledAt = data.scheduledAt instanceof Date ? data.scheduledAt : new Date(data.scheduledAt);
  if (data.status !== undefined) patch.status = data.status;
  if (data.location !== undefined) patch.location = data.location ?? null;
  if (data.title !== undefined) patch.title = data.title ?? null;
  if (data.notes !== undefined) patch.notes = data.notes ?? null;
  if (data.feedback !== undefined) patch.feedback = data.feedback ?? null;
  if (data.nextAction !== undefined) patch.nextAction = data.nextAction ?? null;
  if (data.assignedTo !== undefined) patch.assignedTo = data.assignedTo;

  const [updated] = await db.update(meetings).set({ ...patch, updatedAt: new Date() }).where(eq(meetings.id, id)).returning();

  // status change side effects: site visit completion advances the pipeline
  if (data.status === 'COMPLETED' && existing.status !== 'COMPLETED' && existing.type === 'SITE_VISIT' && existing.leadId) {
    await handleCompletedVisit(actor, updated ?? existing, existing.leadId);
  }

  // Notify the responsible Team Leader and all ADMINs about status changes.
  const statusChanged = data.status && data.status !== existing.status;
  if (statusChanged) {
    const kind = data.status === 'RESCHEDULED' ? 'rescheduled'
      : data.status === 'CANCELLED' ? 'cancelled'
      : data.status === 'COMPLETED' ? 'completed'
      : null;
    if (kind) {
      const meetingRow = await db.query.meetings.findFirst({
        where: eq(meetings.id, id),
        columns: { id: true, assignedTo: true, scheduledAt: true, status: true, type: true, location: true, notes: true, leadId: true, customerId: true, feedback: true, nextAction: true, createdAt: true },
      });
      if (meetingRow) {
        let clientName: string | null = null;
        let clientPhone: string | null = null;
        let clientEmail: string | null = null;
        if (meetingRow.leadId) {
          const lead = await db.query.leads.findFirst({
            where: eq(leads.id, meetingRow.leadId),
            columns: { id: true, name: true, phone: true, email: true },
          });
          clientName = lead?.name ?? null;
          clientPhone = lead?.phone ?? null;
          clientEmail = lead?.email ?? null;
        } else if (meetingRow.customerId) {
          const customer = await db.query.customers.findFirst({
            where: eq(customers.id, meetingRow.customerId),
            columns: { id: true, name: true, phone: true, email: true },
          });
          clientName = customer?.name ?? null;
          clientPhone = customer?.phone ?? null;
          clientEmail = customer?.email ?? null;
        }
        const sender = await loadUserIdentity(actor.user.id, actor.user.name);
        void queueMeetingNotification(kind, meetingRow, clientName, clientPhone, clientEmail, sender);
      }
    }
  }

  await writeAudit({ actor, action: 'UPDATE', entity: 'meeting', entityId: id, newValue: patch });
  return updated ?? null;
}

/** After a site visit is completed: advance lead pipeline + run automation. */
async function handleCompletedVisit(actor: Actor, visit: Meeting, leadId: string): Promise<void> {
  const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) });
  if (!lead) return;
  const visitNo = visit.visitNumber ?? 1;

  const nextStatus =
    visitNo === 1
      ? 'SITE_VISIT_2'
      : visitNo === 2
        ? 'SITE_VISIT_3'
        : visitNo === 3
          ? 'NEGOTIATION'
          : undefined;
  if (nextStatus) {
    try {
      await changeStatus(actor, leadId, {
        status: nextStatus,
        reason: `Auto-advanced after Site Visit #${visitNo} completed`,
      });
    } catch {
      // ignore transition errors (already later in pipeline)
    }
  }
  await runAutomations('VISIT_COMPLETED', { leadId, meetingId: visit.id, visitNumber: visitNo }, actor).catch(() => null);
}

export async function setMeetingStatus(
  actor: Actor,
  id: string,
  status: string,
  extras?: { feedback?: string; nextAction?: string },
): Promise<Meeting | null> {
  const existing = await db.query.meetings.findFirst({ where: eq(meetings.id, id) });
  if (!existing) throw new ApiError(404, 'Meeting not found');
  await requireMeetingAccess(actor, existing);
  const patch: Record<string, unknown> = { status, updatedAt: new Date() };
  if (extras?.feedback) patch.feedback = extras.feedback;
  if (extras?.nextAction) patch.nextAction = extras.nextAction;
  const [updated] = await db.update(meetings).set(patch).where(eq(meetings.id, id)).returning();
  if (status === 'COMPLETED' && existing.status !== 'COMPLETED' && existing.type === 'SITE_VISIT' && existing.leadId) {
    await handleCompletedVisit(actor, updated ?? existing, existing.leadId);
  }

  // Notify the responsible Team Leader and all ADMINs about status changes.
  if (status !== existing.status) {
    const kind = status === 'RESCHEDULED' ? 'rescheduled'
      : status === 'CANCELLED' ? 'cancelled'
      : status === 'COMPLETED' ? 'completed'
      : null;
    if (kind) {
      const meetingRow = await db.query.meetings.findFirst({
        where: eq(meetings.id, id),
        columns: { id: true, assignedTo: true, scheduledAt: true, status: true, type: true, location: true, notes: true, leadId: true, customerId: true, feedback: true, nextAction: true, createdAt: true },
      });
      if (meetingRow) {
        let clientName: string | null = null;
        let clientPhone: string | null = null;
        let clientEmail: string | null = null;
        if (meetingRow.leadId) {
          const lead = await db.query.leads.findFirst({
            where: eq(leads.id, meetingRow.leadId),
            columns: { id: true, name: true, phone: true, email: true },
          });
          clientName = lead?.name ?? null;
          clientPhone = lead?.phone ?? null;
          clientEmail = lead?.email ?? null;
        } else if (meetingRow.customerId) {
          const customer = await db.query.customers.findFirst({
            where: eq(customers.id, meetingRow.customerId),
            columns: { id: true, name: true, phone: true, email: true },
          });
          clientName = customer?.name ?? null;
          clientPhone = customer?.phone ?? null;
          clientEmail = customer?.email ?? null;
        }
        const sender = await loadUserIdentity(actor.user.id, actor.user.name);
        void queueMeetingNotification(kind, meetingRow, clientName, clientPhone, clientEmail, sender);
      }
    }
  }

  await writeAudit({ actor, action: 'UPDATE', entity: 'meeting', entityId: id, newValue: { status } });
  return updated ?? null;
}

export async function deleteMeeting(actor: Actor, id: string): Promise<void> {
  const existing = await db.query.meetings.findFirst({ where: eq(meetings.id, id) });
  if (!existing) throw new ApiError(404, 'Meeting not found');
  await requireMeetingAccess(actor, existing);
  await db.delete(meetings).where(eq(meetings.id, id));
  await writeAudit({ actor, action: 'DELETE', entity: 'meeting', entityId: id });
}