import { db } from '../db';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Booking, Customer, Lead } from '../db/schema';
import { bookings, units, customers, leads, leadActivities, leadStatusHistory, payments, cancellations, refunds, users, projects, towers, backgroundJobs } from '../db/schema';
import { nextNumber } from './counters';
import { bookingCreateSchema, bookingUpdateSchema, paymentCreateSchema, cancellationCreateSchema, cancellationApproveSchema, refundCreateSchema } from '../validators';
import { convertLeadToCustomer, createCustomer } from './customers';
import { createBookingCommissions, reverseBookingCommissions } from './commissions';
import { requireUserInScope, resolveVisibleUserIds } from '../api';
import { writeAudit } from '../audit';
import { runAutomations } from './automation';
import { notifyUser, enqueueAdminNotificationEmail, enqueueNotificationEmail, getAdminNotificationEmails } from '../notifications';
import { isValidEmail, senderDisplayName } from '../resend';
import { processDueJobs } from '../queue';

const num = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return isNaN(Number(n)) ? 0 : Number(n);
};

export interface BookingListFilters {
  status?: string;
  projectId?: string;
  salespersonId?: string;
  customerId?: string;
  from?: string;
  to?: string;
  search?: string;
  page: number;
  pageSize: number;
}

const BOOKING_WITH = {
  customer: { columns: { id: true, name: true, phone: true, email: true } },
  project: { columns: { id: true, name: true, code: true } },
  tower: { columns: { id: true, name: true } },
  unit: { columns: { id: true, unitNo: true, bhk: true, floor: true } },
  salesperson: { columns: { id: true, name: true } },
  payments: { orderBy: (p: any, { desc: d }: any) => [d(p.paymentDate)] },
  cancellations: true,
  commissionSnapshots: true,
} as const;

export async function listBookings(actor: Actor, f: BookingListFilters): Promise<{ items: Booking[]; total: number }> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: any[] = [];
  if (ownerIds) conds.push(inArray(bookings.salespersonId, ownerIds));
  if (f.status) conds.push(eq(bookings.status, f.status));
  if (f.projectId) conds.push(eq(bookings.projectId, f.projectId));
  if (f.salespersonId) conds.push(eq(bookings.salespersonId, f.salespersonId));
  if (f.customerId) conds.push(eq(bookings.customerId, f.customerId));
  if (f.from) conds.push(gte(bookings.bookingDate, new Date(f.from)));
  if (f.to) conds.push(lte(bookings.bookingDate, new Date(f.to)));
  if (f.search) conds.push(sql`${bookings.bookingNo} ILIKE ${`%${f.search}%`}`);

  const where = conds.length ? and(...conds) : undefined;
  const rows = await db.query.bookings.findMany({ where, with: BOOKING_WITH, orderBy: [desc(bookings.bookingDate)], limit: f.pageSize, offset: (f.page - 1) * f.pageSize });
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(bookings).where(where ?? sql`true`);
  return { items: rows.map(toBookingView), total: count };
}

function toBookingView(b: any) {
  return {
    ...b,
    customerName: b.customer?.name ?? null,
    customerPhone: b.customer?.phone ?? null,
    projectName: b.project?.name ?? null,
    towerName: b.tower?.name ?? null,
    // Prefer the unit relation, fall back to the manual text column.
    unitNo: b.unit?.unitNo ?? b.unitNo ?? null,
    salespersonName: b.salesperson?.name ?? null,
  };
}

export async function getBooking(actor: Actor, id: string) {
  const rows = await db.query.bookings.findFirst({ where: eq(bookings.id, id), with: BOOKING_WITH });
  if (!rows) return null;
  await requireUserInScope(actor.user, rows.salespersonId, 'Booking');
  const view = toBookingView(rows);
  return view;
}

async function resolveCustomerPlaceholder(): Promise<void> {
  // (reserved for future multi-customer bookings)
}

/**
 * Create a booking atomically:
 *  - locks the unit, converts the lead to a customer,
 *  - writes commission snapshots (versioned),
 *  - marks inventory and updates the lead pipeline.
 */
export interface CreateBookingOptions {
  /** Skip enqueueing the ADMIN email (the caller sends it explicitly). */
  skipEmail?: boolean;
  /** Idempotency key persisted in `bookings.meta` so a retry returns the same row. */
  requestKey?: string;
}

const BOOKING_REQUEST_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

export async function createBooking(actor: Actor, rawData: unknown, opts: CreateBookingOptions = {}): Promise<Booking> {
  const data = bookingCreateSchema.parse(rawData);
  // Idempotency: a retried "send email to admin" request must not create a
  // second booking. The key lives in the JSONB `meta` column, keyed on creator.
  if (opts.requestKey !== undefined && !BOOKING_REQUEST_KEY_RE.test(opts.requestKey)) {
    throw new ApiError(422, 'Invalid request key');
  }
  if (opts.requestKey) {
    const existing = await db
      .select()
      .from(bookings)
      .where(sql`${bookings.meta} ->> 'requestKey' = ${opts.requestKey}`)
      .limit(1);
    const prior = existing[0];
    if (prior && prior.createdById === actor.user.id) return prior;
  }
  const visibleUserIds = await resolveVisibleUserIds(actor.user);
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, data.projectId),
    columns: { id: true },
  });
  if (!project) throw new ApiError(422, 'Property not found');
  const linkedLeadForScope = data.leadId
    ? await db.query.leads.findFirst({ where: eq(leads.id, data.leadId) })
    : null;
  if (data.leadId && !linkedLeadForScope) throw new ApiError(404, 'Lead not found');
  if (linkedLeadForScope) await requireUserInScope(actor.user, linkedLeadForScope.ownerId, 'Lead');
  if (data.customerId) {
    const linkedCustomerForScope = await db.query.customers.findFirst({
      where: eq(customers.id, data.customerId),
      columns: { ownerId: true, leadId: true },
    });
    if (!linkedCustomerForScope) throw new ApiError(404, 'Customer not found');
    await requireUserInScope(actor.user, linkedCustomerForScope.ownerId, 'Customer');
    if (data.leadId && linkedCustomerForScope.leadId !== data.leadId) {
      throw new ApiError(422, 'Lead and customer do not match');
    }
  }
  const salespersonId = data.salespersonId ?? linkedLeadForScope?.ownerId ?? (visibleUserIds ? actor.user.id : null);
  await requireUserInScope(actor.user, salespersonId, 'Booking assignee');
  if (data.teamLeaderId) {
    if (visibleUserIds && !visibleUserIds.includes(data.teamLeaderId)) {
      throw new ApiError(403, 'Team leader is outside your scope');
    }
  }
  if (data.towerId) {
    const tower = await db.query.towers.findFirst({
      where: eq(towers.id, data.towerId),
      columns: { id: true, projectId: true },
    });
    if (!tower || tower.projectId !== data.projectId) {
      throw new ApiError(422, 'Tower does not belong to the selected property');
    }
  }
  if (data.unitId) {
    const unit = await db.query.units.findFirst({
      where: eq(units.id, data.unitId),
      columns: { id: true, projectId: true, towerId: true, status: true },
    });
    if (!unit || unit.projectId !== data.projectId) {
      throw new ApiError(422, 'Unit does not belong to the selected property');
    }
    if (data.towerId && unit.towerId !== data.towerId) {
      throw new ApiError(422, 'Unit does not belong to the selected tower');
    }
  }

  let created: Booking | undefined;
  let linkedLead: Lead | null = data.leadId ? linkedLeadForScope ?? null : null;
  let linkedCustomer: Customer | null = null;

  await db.transaction(async (tx) => {
    // 1. lock unit
    if (data.unitId) {
      const locks = await tx.select().from(units).where(eq(units.id, data.unitId)).for('update');
      if (!locks.length) throw new ApiError(422, 'Unit not found');
      const unit = locks[0];
      if (!['AVAILABLE', 'HOLD'].includes(unit.status)) {
        throw new ApiError(422, `Unit ${unit.unitNo} is not available (${unit.status})`);
      }
    }

    // 2. customer resolution (existing / lead conversion / new)
    if (data.customerId) {
      linkedCustomer = await tx.query.customers.findFirst({ where: eq(customers.id, data.customerId) }) ?? null;
      if (!linkedCustomer) throw new ApiError(422, 'Customer not found');
      if (data.leadId && linkedLead?.id !== data.leadId) {
        throw new ApiError(422, 'Lead and customer do not match');
      }
    } else if (data.leadId) {
      linkedLead = await tx.query.leads.findFirst({ where: eq(leads.id, data.leadId) }) ?? null;
      if (!linkedLead) throw new ApiError(422, 'Lead not found');
      linkedCustomer = await convertLeadToCustomer(actor, linkedLead);
    } else if (data.newCustomer?.name) {
      linkedCustomer = await createCustomer(actor, data.newCustomer);
    }
    if (!linkedCustomer) throw new ApiError(422, 'A customer or lead is required');

    // 3. booking record
    const bookingNo = await nextNumber('booking', 'BK', 4, tx);
    const [booked] = await tx
      .insert(bookings)
      .values({
        bookingNo,
        customerId: linkedCustomer.id,
        leadId: linkedLead?.id ?? null,
        projectId: data.projectId,
        towerId: data.towerId ?? null,
        unitId: data.unitId ?? null,
        unitNo: data.unitNo ?? null,
        saleValue: String(data.saleValue),
        bookingAmount: String(data.bookingAmount ?? '0'),
        paymentDetails: data.paymentDetails ?? {},
        salespersonId,
        teamLeaderId: data.teamLeaderId ?? null,
        brokerId: data.brokerId ?? null,
        brokerName: data.brokerName ?? null,
        bookingDate: data.bookingDate instanceof Date ? data.bookingDate : new Date(data.bookingDate),
        status: 'CONFIRMED',
        notes: data.notes ?? null,
        createdById: actor.user.id,
        meta: opts.requestKey ? { requestKey: opts.requestKey } : {},
      })
      .returning();
    created = booked;

    // 4. mark inventory
    if (data.unitId) {
      await tx.update(units).set({ status: 'BOOKED', bookingId: booked.id, customerId: linkedCustomer.id, updatedAt: new Date() }).where(eq(units.id, data.unitId));
    }

    // 5. initial payment (booking amount received)
    if (num(data.bookingAmount) > 0) {
      await tx.insert(payments).values({
        bookingId: booked.id,
        customerId: linkedCustomer.id,
        amount: String(data.bookingAmount),
        paymentDate: new Date(),
        method: 'BANK_TRANSFER',
        reference: 'Booking amount',
        status: 'RECEIVED',
        receivedById: actor.user.id,
      });
    }

    // 6. commission snapshots + ledger (also inside the tx)
    await createBookingCommissions(actor.user.id, booked, tx);

    // 7. lead pipeline / customer linkage
    if (linkedLead) {
      await tx.update(leads).set({ status: 'BOOKING', updatedAt: new Date() }).where(eq(leads.id, linkedLead.id));
      await tx.insert(leadStatusHistory).values({ leadId: linkedLead.id, fromStatus: 'FOLLOW_UP', toStatus: 'BOOKING', changedById: actor.user.id });
      await tx.insert(leadActivities).values({ leadId: linkedLead.id, type: 'BOOKING', note: `Booking ${bookingNo} created (₹${num(data.saleValue).toLocaleString('en-IN')})`, performedById: actor.user.id, meta: { bookingId: booked.id, bookingNo } });
    }

    // link customer back to lead if newCustomer path
    if (!linkedCustomer.leadId && linkedLead) {
      await tx.update(customers).set({ leadId: linkedLead.id, updatedAt: new Date() }).where(eq(customers.id, linkedCustomer.id));
    }
  });

  if (!created) throw new ApiError(500, 'Failed to create booking');
  linkedCustomer = linkedCustomer ?? (await db.query.customers.findFirst({ where: eq(customers.id, created.customerId) }) ?? null);

  await writeAudit({ actor, action: 'CREATE', entity: 'booking', entityId: created.id, newValue: { bookingNo: created.bookingNo, saleValue: created.saleValue, customerId: created.customerId, unitId: created.unitId } });
  if (created.salespersonId) {
    await notifyUser(created.salespersonId, {
      type: 'BOOKING_EVENT',
      title: 'New booking',
      body: `${created.bookingNo} — ${linkedCustomer?.name ?? ''}`,
      entityType: 'booking',
      entityId: created.id,
    });
    const assignee = await db.query.users.findFirst({
      where: eq(users.id, created.salespersonId),
      columns: { managerId: true },
    });
    if (assignee?.managerId) {
      const manager = await db.query.users.findFirst({
        where: eq(users.id, assignee.managerId),
        columns: { id: true, role: true, isActive: true },
      });
      if (manager?.isActive && ['ADMIN'].includes(manager.role)) {
        await notifyUser(manager.id, {
          type: 'BOOKING_EVENT',
          title: 'Team booking created',
          body: `${created.bookingNo} — ${linkedCustomer?.name ?? ''}`,
          entityType: 'booking',
          entityId: created.id,
        });
      }
    }
  }
  await runAutomations('BOOKING_COMPLETED', { bookingId: created.id, customerId: created.customerId, leadId: created.leadId ?? undefined }, actor).catch(() => null);

  return created;
}

export interface BookingSender {
  name: string | null;
  email: string | null;
}

/** Load the registered TEAM_LEADER identity from the database (never the browser). */
async function loadBookingSender(userId: string | null | undefined, fallbackName?: string | null): Promise<BookingSender> {
  if (userId) {
    const row = await db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true },
    });
    if (row) {
      return { name: row.name?.trim() || fallbackName?.trim() || null, email: row.email?.trim() || null };
    }
  }
  return { name: fallbackName?.trim() || null, email: null };
}

function bookingSenderHeaders(sender: BookingSender): { fromName: string; replyTo?: string } {
  return { fromName: senderDisplayName(sender.name), ...(sender.email ? { replyTo: sender.email } : {}) };
}

function formatBookingDate(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatBookingMoney(value: string | number | null | undefined): string {
  return `₹${num(value).toLocaleString('en-IN')}`;
}

interface BookingEmailDetails {
  bookingNo: string;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  projectName: string | null;
  projectCode: string | null;
  towerName: string | null;
  unitNo: string | null;
  saleValue: string | number;
  bookingAmount: string | number;
  bookingDate: Date | string | null;
  paymentDetails: Record<string, unknown> | null;
  senderName: string | null;
  senderEmail: string | null;
  adminEmails: string[];
}

function bookingEmailBody(b: BookingEmailDetails): string {
  const paymentDetails = b.paymentDetails && Object.keys(b.paymentDetails).length ? JSON.stringify(b.paymentDetails) : '—';
  return [
    'SalesPoint CRM - New Booking Created',
    '',
    `Booking No: ${b.bookingNo}`,
    `Customer: ${b.customerName ?? '—'}`,
    `Phone: ${b.customerPhone ?? '—'}`,
    `Email: ${b.customerEmail ?? '—'}`,
    `Project: ${b.projectName ?? '—'}${b.projectCode ? ` (${b.projectCode})` : ''}`,
    `Tower: ${b.towerName ?? '—'}`,
    `Unit: ${b.unitNo ?? '—'}`,
    `Sale Value: ${formatBookingMoney(b.saleValue)}`,
    `Booking Amount: ${formatBookingMoney(b.bookingAmount)}`,
    `Booking Date: ${formatBookingDate(b.bookingDate)}`,
    `Payment Details: ${paymentDetails}`,
    `Booked by: ${b.senderName ?? '—'}`,
    `Team Leader Email: ${b.senderEmail ?? '—'}`,
    '',
    `Admin recipients: ${b.adminEmails.join(', ') || '—'}`,
  ].join('\n');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function bookingEmailHtml(b: BookingEmailDetails): string {
  const rows: Array<[string, string]> = [
    ['Booking No', b.bookingNo],
    ['Customer', b.customerName ?? '—'],
    ['Phone', b.customerPhone ?? '—'],
    ['Email', b.customerEmail ?? '—'],
    ['Project', `${b.projectName ?? '—'}${b.projectCode ? ` (${b.projectCode})` : ''}`],
    ['Tower', b.towerName ?? '—'],
    ['Unit', b.unitNo ?? '—'],
    ['Sale Value', formatBookingMoney(b.saleValue)],
    ['Booking Amount', formatBookingMoney(b.bookingAmount)],
    ['Booking Date', formatBookingDate(b.bookingDate)],
    ['Payment Details', b.paymentDetails && Object.keys(b.paymentDetails).length ? JSON.stringify(b.paymentDetails) : '—'],
    ['Booked by', b.senderName ?? '—'],
    ['Team Leader Email', b.senderEmail ?? '—'],
    ['Admin recipients', b.adminEmails.join(', ') || '—'],
  ];
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1f2937"><h2 style="color:#4f46e5">SalesPoint CRM — New Booking</h2><table style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b7280">${escapeHtml(k)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(v)}</td></tr>`)
    .join('')}</table></body></html>`;
}

async function resolveBookingPreview(actor: Actor, data: ReturnType<typeof bookingCreateSchema.parse>) {
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, data.projectId),
    columns: { id: true, name: true, code: true },
  });
  if (!project) throw new ApiError(422, 'Property not found');

  let customerName: string | null = null;
  let customerPhone: string | null = null;
  let customerEmail: string | null = null;

  if (data.customerId) {
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, data.customerId),
      columns: { name: true, phone: true, email: true, ownerId: true },
    });
    if (!customer) throw new ApiError(404, 'Customer not found');
    await requireUserInScope(actor.user, customer.ownerId, 'Customer');
    customerName = customer.name;
    customerPhone = customer.phone;
    customerEmail = customer.email;
  } else if (data.leadId) {
    const lead = await db.query.leads.findFirst({
      where: eq(leads.id, data.leadId),
      columns: { name: true, phone: true, email: true, ownerId: true },
    });
    if (!lead) throw new ApiError(404, 'Lead not found');
    await requireUserInScope(actor.user, lead.ownerId, 'Lead');
    customerName = lead.name;
    customerPhone = lead.phone;
    customerEmail = lead.email;
  } else if (data.newCustomer?.name) {
    customerName = data.newCustomer.name;
    customerPhone = data.newCustomer.phone ?? null;
    customerEmail = data.newCustomer.email ?? null;
  }

  const unit = data.unitId
    ? await db.query.units.findFirst({ where: eq(units.id, data.unitId), columns: { unitNo: true, projectId: true } })
    : null;
  if (data.unitId && (!unit || unit.projectId !== data.projectId)) {
    throw new ApiError(422, 'Unit does not belong to the selected property');
  }

  const tower = data.towerId
    ? await db.query.towers.findFirst({ where: eq(towers.id, data.towerId), columns: { name: true, projectId: true } })
    : null;
  if (data.towerId && (!tower || tower.projectId !== data.projectId)) {
    throw new ApiError(422, 'Tower does not belong to the selected property');
  }

  return { project, customerName, customerPhone, customerEmail, unit, tower };
}

export interface BookingEmailPreview {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
  adminEmails: string[];
  clientEmail: string | null;
  booking: {
    projectName: string;
    towerName: string | null;
    unitNo: string | null;
    customerName: string | null;
    saleValue: string;
    bookingAmount: string;
    bookingDate: string;
  };
}

/**
 * Build the "Send Email to Admin" preview for a booking without writing
 * anything. The ADMIN recipient comes from the database and the TEAM_LEADER
 * identity is loaded from the authenticated user's row.
 */
export async function buildBookingEmailPreview(actor: Actor, rawData: unknown): Promise<BookingEmailPreview> {
  const data = bookingCreateSchema.parse(rawData);
  const { project, customerName, customerPhone, customerEmail, unit, tower } = await resolveBookingPreview(actor, data);
  const sender = await loadBookingSender(actor.user.id, actor.user.name);
  const adminEmails = await getAdminNotificationEmails();
  const subject = `New Booking Created — ${customerName ?? 'customer'}`;
  const details: BookingEmailDetails = {
    bookingNo: 'preview',
    customerName,
    customerPhone,
    customerEmail,
    projectName: project.name,
    projectCode: project.code,
    towerName: tower?.name ?? null,
    unitNo: unit?.unitNo ?? null,
    saleValue: data.saleValue,
    bookingAmount: data.bookingAmount ?? '0',
    bookingDate: data.bookingDate instanceof Date ? data.bookingDate : new Date(data.bookingDate),
    paymentDetails: data.paymentDetails ?? null,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };
  const to = adminEmails[0] ?? '';
  return {
    to,
    from: to,
    fromName: senderDisplayName(sender.name),
    replyTo: sender.email,
    subject,
    text: bookingEmailBody(details),
    html: bookingEmailHtml(details),
    adminEmails,
    clientEmail: customerEmail?.trim() && isValidEmail(customerEmail.trim()) ? customerEmail.trim() : null,
    booking: {
      projectName: project.name,
      towerName: tower?.name ?? null,
      unitNo: unit?.unitNo ?? null,
      customerName,
      saleValue: String(data.saleValue),
      bookingAmount: String(data.bookingAmount ?? '0'),
      bookingDate: (data.bookingDate instanceof Date ? data.bookingDate : new Date(data.bookingDate)).toISOString(),
    },
  };
}

/** Idempotently create the booking that a "Send Email to Admin" request belongs to. */
export async function createBookingForEmail(actor: Actor, rawData: unknown, requestKey?: string): Promise<Booking> {
  return createBooking(actor, rawData, { skipEmail: true, requestKey });
}

export type BookingEmailStatus = 'SENT' | 'FAILED' | 'QUEUED';

export interface BookingEmailSendResult {
  status: BookingEmailStatus;
  to: string | null;
  error: string | null;
}

/**
 * Send (or retry) the ADMIN notification email for an existing booking.
 *
 * The job is enqueued with the opportunistic drain disabled and then drained
 * explicitly, so the returned status is a real provider outcome (SENT / FAILED)
 * rather than "enqueued". Re-running is safe: the digest key deduplicates the
 * job, and a previously FAILED job is reset so an explicit retry can run again.
 */
export async function sendBookingEmail(actor: Actor, bookingId: string): Promise<BookingEmailSendResult> {
  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, booking.salespersonId, 'Booking');
  const projectId = booking.projectId;
  if (!projectId) throw new ApiError(422, 'Booking has no project');

  const [customer, project, unit, tower] = await Promise.all([
    db.query.customers.findFirst({
      where: eq(customers.id, booking.customerId),
      columns: { name: true, phone: true, email: true },
    }),
    db.query.projects.findFirst({
      where: eq(projects.id, projectId),
      columns: { name: true, code: true },
    }),
    booking.unitId
      ? db.query.units.findFirst({ where: eq(units.id, booking.unitId), columns: { unitNo: true } })
      : Promise.resolve(null),
    booking.towerId
      ? db.query.towers.findFirst({ where: eq(towers.id, booking.towerId), columns: { name: true } })
      : Promise.resolve(null),
  ]);

  const sender = await loadBookingSender(booking.createdById, actor.user.name);
  const { fromName, replyTo } = bookingSenderHeaders(sender);
  const adminEmails = await getAdminNotificationEmails();
  if (adminEmails.length === 0) {
    throw new ApiError(422, 'No active ADMIN email is configured to receive the booking notification.');
  }

  const subject = `New Booking Created — ${customer?.name ?? 'customer'}`;
  const details: BookingEmailDetails = {
    bookingNo: booking.bookingNo,
    customerName: customer?.name ?? null,
    customerPhone: customer?.phone ?? null,
    customerEmail: customer?.email ?? null,
    projectName: project?.name ?? null,
    projectCode: project?.code ?? null,
    towerName: tower?.name ?? null,
    unitNo: unit?.unitNo ?? null,
    saleValue: booking.saleValue,
    bookingAmount: booking.bookingAmount,
    bookingDate: booking.bookingDate,
    paymentDetails: booking.paymentDetails ?? null,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };
  const text = bookingEmailBody(details);
  const html = bookingEmailHtml(details);

  const digestKeys: string[] = [];
  let enqueueError: string | null = null;
  for (const to of adminEmails) {
    const digestKey = `booking-created:${bookingId}:${to}`;
    digestKeys.push(digestKey);
    const outcome = await enqueueAdminNotificationEmail(to, subject, text, {
      digestKey,
      leadId: booking.leadId ?? undefined,
      userId: booking.salespersonId ?? undefined,
      html,
      fromName,
      replyTo,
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

  const clientEmail = customer?.email?.trim();
  if (clientEmail && isValidEmail(clientEmail)) {
    const digestKey = `booking-client-created:${bookingId}:${clientEmail}`;
    digestKeys.push(digestKey);
    const clientBody = [
      `Hello ${customer?.name ?? 'there'},`,
      '',
      `A booking has been created for you: ${booking.bookingNo}.`,
      `Property: ${project?.name ?? '—'}`,
      ...(tower?.name ? [`Tower: ${tower.name}`] : []),
      `Unit: ${unit?.unitNo ?? booking.unitNo ?? '—'}`,
      `Booking amount: ${formatBookingMoney(booking.bookingAmount)}`,
      `Booking date: ${formatBookingDate(booking.bookingDate)}`,
      '',
      'Please contact your SalesPoint representative if you have any questions.',
    ].join('\n');
    const outcome = await enqueueNotificationEmail(
      clientEmail,
      `Booking confirmation — ${booking.bookingNo}`,
      clientBody,
      {
        digestKey,
        userId: booking.salespersonId ?? undefined,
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
  if (failed) {
    return { status: 'FAILED', to: adminEmails[0] ?? null, error: failed.lastError ?? enqueueError ?? 'Email delivery failed' };
  }
  if (enqueueError) {
    return { status: 'FAILED', to: adminEmails[0] ?? null, error: enqueueError };
  }
  if (jobs.length > 0 && jobs.every((j) => j.status === 'DONE')) {
    return { status: 'SENT', to: adminEmails[0] ?? null, error: null };
  }
  return { status: 'QUEUED', to: adminEmails[0] ?? null, error: null };
}

// ------------------------------------------------------------------
// Payment email preview & send (mandatory ADMIN notification)
// ------------------------------------------------------------------

export interface PaymentEmailPreview {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  adminEmails: string[];
  clientEmail: string | null;
  payment: {
    bookingNo: string;
    customerName: string | null;
    projectName: string | null;
    unitNo: string | null;
    amount: string;
    method: string;
    paymentDate: string;
  };
}

interface PaymentEmailDetails {
  bookingNo: string;
  customerName: string | null;
  customerPhone: string | null;
  projectName: string | null;
  unitNo: string | null;
  amount: string;
  method: string;
  paymentDate: Date | string | null;
  reference: string | null;
  senderName: string | null;
  senderEmail: string | null;
  adminEmails: string[];
}

function paymentEmailBody(p: PaymentEmailDetails): string {
  return [
    'SalesPoint CRM - Payment Received',
    '',
    `Booking No: ${p.bookingNo}`,
    `Customer: ${p.customerName ?? '—'}`,
    `Phone: ${p.customerPhone ?? '—'}`,
    `Project: ${p.projectName ?? '—'}`,
    `Unit: ${p.unitNo ?? '—'}`,
    `Amount: ${formatBookingMoney(p.amount)}`,
    `Method: ${p.method}`,
    `Payment Date: ${formatBookingDate(p.paymentDate)}`,
    `Reference: ${p.reference ?? '—'}`,
    `Received by: ${p.senderName ?? '—'}`,
    `Email: ${p.senderEmail ?? '—'}`,
    '',
    `Admin recipients: ${p.adminEmails.join(', ') || '—'}`,
  ].join('\n');
}

function customerPaymentEmailBody(p: PaymentEmailDetails): string {
  return [
    `Hello ${p.customerName ?? 'there'},`,
    '',
    `We have recorded your payment of ${formatBookingMoney(p.amount)} for booking ${p.bookingNo}.`,
    `Project: ${p.projectName ?? '—'}`,
    `Unit: ${p.unitNo ?? '—'}`,
    `Payment method: ${p.method}`,
    `Payment date: ${formatBookingDate(p.paymentDate)}`,
    ...(p.reference ? [`Reference: ${p.reference}`] : []),
    '',
    'Thank you for your payment.',
  ].join('\n');
}

function paymentEmailHtml(p: PaymentEmailDetails): string {
  const rows: Array<[string, string]> = [
    ['Booking No', p.bookingNo],
    ['Customer', p.customerName ?? '—'],
    ['Phone', p.customerPhone ?? '—'],
    ['Project', p.projectName ?? '—'],
    ['Unit', p.unitNo ?? '—'],
    ['Amount', formatBookingMoney(p.amount)],
    ['Method', p.method],
    ['Payment Date', formatBookingDate(p.paymentDate)],
    ['Reference', p.reference ?? '—'],
    ['Received by', p.senderName ?? '—'],
    ['Email', p.senderEmail ?? '—'],
    ['Admin recipients', p.adminEmails.join(', ') || '—'],
  ];
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1f2937"><h2 style="color:#059669">SalesPoint CRM — Payment Received</h2><table style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b7280">${escapeHtml(k)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(v)}</td></tr>`)
    .join('')}</table><p style="margin-top:16px"><a href="${escapeHtml(`/bookings/${''}`)}">Open in CRM</a></p></body></html>`;
}

/**
 * Build the "Send Email to Admin" preview for a payment without writing
 * anything. The ADMIN recipient comes from the database and the sender
 * identity is loaded from the authenticated user's row.
 */
export async function buildPaymentEmailPreview(actor: Actor, bookingId: string, rawData: unknown): Promise<PaymentEmailPreview> {
  const data = paymentCreateSchema.parse(rawData);
  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, booking.salespersonId, 'Booking');

  const [customer, project] = await Promise.all([
    db.query.customers.findFirst({
      where: eq(customers.id, booking.customerId),
      columns: { name: true, phone: true, email: true },
    }),
    booking.projectId
      ? db.query.projects.findFirst({ where: eq(projects.id, booking.projectId), columns: { name: true } })
      : Promise.resolve(null),
  ]);

  const unitNo = booking.unitNo ?? null;
  const sender = await loadBookingSender(actor.user.id, actor.user.name);
  const adminEmails = await getAdminNotificationEmails();
  const subject = `Payment Received — ${booking.bookingNo}`;
  const details: PaymentEmailDetails = {
    bookingNo: booking.bookingNo,
    customerName: customer?.name ?? null,
    customerPhone: customer?.phone ?? null,
    projectName: project?.name ?? null,
    unitNo,
    amount: String(data.amount),
    method: data.method,
    paymentDate: data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate),
    reference: data.reference ?? null,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };
  const to = adminEmails[0] ?? '';
  return {
    to,
    from: to,
    fromName: senderDisplayName(sender.name),
    replyTo: sender.email,
    subject,
    text: paymentEmailBody(details),
    adminEmails,
    clientEmail: customer?.email?.trim() && isValidEmail(customer.email.trim()) ? customer.email.trim() : null,
    payment: {
      bookingNo: booking.bookingNo,
      customerName: customer?.name ?? null,
      projectName: project?.name ?? null,
      unitNo,
      amount: String(data.amount),
      method: data.method,
      paymentDate: (data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate)).toISOString(),
    },
  };
}

export type PaymentEmailStatus = 'SENT' | 'FAILED' | 'QUEUED';

export interface PaymentEmailSendResult {
  status: PaymentEmailStatus;
  to: string | null;
  error: string | null;
}

/**
 * Create the payment (idempotent via requestKey) and send the ADMIN
 * notification email. The job is enqueued with the opportunistic drain
 * disabled and then drained explicitly, so the returned status is a real
 * provider outcome (SENT / FAILED) rather than "enqueued".
 */
export async function sendPaymentEmail(
  actor: Actor,
  bookingId: string,
  requestKey: string,
  rawData: unknown,
): Promise<PaymentEmailSendResult & { payment: unknown }> {
  const payment = await createPayment(actor, bookingId, rawData, { requestKey });

  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');

  const [customer, project] = await Promise.all([
    db.query.customers.findFirst({
      where: eq(customers.id, booking.customerId),
      columns: { name: true, phone: true, email: true },
    }),
    booking.projectId
      ? db.query.projects.findFirst({ where: eq(projects.id, booking.projectId), columns: { name: true } })
      : Promise.resolve(null),
  ]);

  const sender = await loadBookingSender(actor.user.id, actor.user.name);
  const { fromName, replyTo } = bookingSenderHeaders(sender);
  const adminEmails = await getAdminNotificationEmails();
  if (adminEmails.length === 0) {
    throw new ApiError(422, 'No active ADMIN email is configured to receive the payment notification.');
  }

  const data = paymentCreateSchema.parse(rawData);
  const subject = `Payment Received — ${booking.bookingNo}`;
  const details: PaymentEmailDetails = {
    bookingNo: booking.bookingNo,
    customerName: customer?.name ?? null,
    customerPhone: customer?.phone ?? null,
    projectName: project?.name ?? null,
    unitNo: booking.unitNo ?? null,
    amount: String(data.amount),
    method: data.method,
    paymentDate: data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate),
    reference: data.reference ?? null,
    senderName: sender.name,
    senderEmail: sender.email,
    adminEmails,
  };
  const text = paymentEmailBody(details);
  const html = paymentEmailHtml(details);

  const digestKeys: string[] = [];
  let enqueueError: string | null = null;
  for (const to of adminEmails) {
    const digestKey = `payment-created:${payment.id}:${to}`;
    digestKeys.push(digestKey);
    const outcome = await enqueueAdminNotificationEmail(to, subject, text, {
      digestKey,
      leadId: booking.leadId ?? undefined,
      userId: actor.user.id,
      html,
      fromName,
      replyTo,
      skipDrain: true,
    });
    if (outcome.status === 'failed') {
      enqueueError = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
      continue;
    }
    if (outcome.status === 'duplicate') {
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

  const clientEmail = customer?.email?.trim();
  if (clientEmail && isValidEmail(clientEmail)) {
    const digestKey = `payment-client-created:${payment.id}:${clientEmail}`;
    digestKeys.push(digestKey);
    const outcome = await enqueueNotificationEmail(
      clientEmail,
      `Payment received — ${booking.bookingNo}`,
      customerPaymentEmailBody(details),
      {
        digestKey,
        leadId: booking.leadId ?? undefined,
        userId: actor.user.id,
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
  if (failed) {
    return { status: 'FAILED', to: adminEmails[0] ?? null, error: failed.lastError ?? enqueueError ?? 'Email delivery failed', payment };
  }
  if (enqueueError) {
    return { status: 'FAILED', to: adminEmails[0] ?? null, error: enqueueError, payment };
  }
  if (jobs.length > 0 && jobs.every((j) => j.status === 'DONE')) {
    return { status: 'SENT', to: adminEmails[0] ?? null, error: null, payment };
  }
  return { status: 'QUEUED', to: adminEmails[0] ?? null, error: null, payment };
}

export async function updateBooking(actor: Actor, id: string, rawData: unknown): Promise<Booking | null> {
  const data = bookingUpdateSchema.parse(rawData);
  const existing = await db.query.bookings.findFirst({ where: eq(bookings.id, id) });
  if (!existing) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, existing.salespersonId, 'Booking');

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (data.notes !== undefined) patch.notes = data.notes ?? null;
  if (data.paymentDetails !== undefined) patch.paymentDetails = data.paymentDetails;
  if (data.saleValue !== undefined) patch.saleValue = String(data.saleValue);
  if (data.bookingAmount !== undefined) patch.bookingAmount = String(data.bookingAmount);

  const valueChanged = data.saleValue !== undefined || data.bookingAmount !== undefined;
  if (valueChanged && existing.status !== 'CANCELLED') {
    // recompute commissions: reverse old, snapshot new (historical immutability)
    await db.transaction(async (tx) => {
      await reverseBookingCommissions(actor, existing.id, 'Booking amount adjusted', tx);
    });
  }

  const [updated] = await db.update(bookings).set(patch).where(eq(bookings.id, id)).returning();
  if (valueChanged && updated) {
    await createBookingCommissions(actor.user.id, updated);
    await writeAudit({ actor, action: 'UPDATE', entity: 'booking', entityId: id, oldValue: { saleValue: existing.saleValue, bookingAmount: existing.bookingAmount }, newValue: { saleValue: updated.saleValue, bookingAmount: updated.bookingAmount } });
  } else {
    await writeAudit({ actor, action: 'UPDATE', entity: 'booking', entityId: id });
  }
  return updated ?? null;
}

export interface CreatePaymentOptions {
  /** Idempotency key persisted in `payments.meta` so a retry returns the same row. */
  requestKey?: string;
}

const PAYMENT_REQUEST_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

export async function createPayment(actor: Actor, bookingId: string, rawData: unknown, opts: CreatePaymentOptions = {}) {
  const data = paymentCreateSchema.parse(rawData);
  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, booking.salespersonId, 'Booking');

  // Idempotency: a retried "send email to admin" request must not create a
  // second payment. The key lives in the JSONB `meta` column.
  if (opts.requestKey !== undefined && !PAYMENT_REQUEST_KEY_RE.test(opts.requestKey)) {
    throw new ApiError(422, 'Invalid request key');
  }
  if (opts.requestKey) {
    const existing = await db
      .select()
      .from(payments)
      .where(sql`${payments.meta} ->> 'requestKey' = ${opts.requestKey}`)
      .limit(1);
    const prior = existing[0];
    if (prior && prior.receivedById === actor.user.id) return prior;
  }

  const [payment] = await db.insert(payments).values({
    bookingId,
    customerId: booking.customerId,
    amount: String(data.amount),
    paymentDate: data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate),
    method: data.method,
    reference: data.reference ?? null,
    status: 'RECEIVED',
    notes: data.notes ?? null,
    meta: opts.requestKey ? { requestKey: opts.requestKey } : {},
    receivedById: actor.user.id,
  }).returning();

  if (booking.leadId) {
    await db.insert(leadActivities).values({
      leadId: booking.leadId,
      type: 'PAYMENT',
      note: `Payment received: ₹${num(data.amount).toLocaleString('en-IN')} (${data.method})`,
      performedById: actor.user.id,
      meta: { paymentId: payment.id, bookingId },
    });
  }
  await notifyUser(actor.user.id, { type: 'PAYMENT_REMINDER' as any, title: 'Payment recorded', body: `₹${num(data.amount).toLocaleString('en-IN')} on ${booking.bookingNo}`, entityType: 'booking', entityId: bookingId });
  await writeAudit({ actor, action: 'CREATE', entity: 'payment', entityId: payment.id, newValue: { amount: payment.amount, method: payment.method } });
  return payment;
}

// ------------------------------------------------------------------
// Cancellation workflow
// ------------------------------------------------------------------

/** Register a cancellation request (needs approval before inventory/commission impact). */
export async function requestCancellation(actor: Actor, bookingId: string, rawData: unknown) {
  const data = cancellationCreateSchema.parse(rawData);
  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, booking.salespersonId, 'Booking');
  if (booking.status === 'CANCELLED') throw new ApiError(422, 'Booking already cancelled');

  const [cancellation] = await db.insert(cancellations).values({
    bookingId,
    reason: data.reason,
    reasonCategory: data.reasonCategory,
    cancelledAt: data.cancelledAt instanceof Date ? data.cancelledAt : new Date(data.cancelledAt),
    refundAmount: String(data.refundAmount ?? '0'),
    refundStatus: data.refundStatus,
    approvalStatus: 'PENDING',
    notes: data.notes ?? null,
    createdById: actor.user.id,
  }).returning();

  if (booking.leadId) {
    await db.insert(leadActivities).values({
      leadId: booking.leadId,
      type: 'CANCELLATION',
      note: `Cancellation requested: ${data.reason}`,
      performedById: actor.user.id,
      meta: { bookingId, cancellationId: cancellation.id },
    });
  }
  await writeAudit({ actor, action: 'UPDATE', entity: 'booking', entityId: bookingId, newValue: { approvalStatus: 'PENDING' } });
  await notifyUser(actor.user.id, { type: 'BOOKING_EVENT', title: 'Cancellation requested', body: `${booking.bookingNo}: ${data.reason}`, entityType: 'cancellation', entityId: cancellation.id });
  return cancellation;
}

/**
 * Approve / reject a cancellation. Approval releases inventory,
 * reverses commissions, triggers refunds and updates the pipeline.
 */
export async function approveCancellation(actor: Actor, cancellationId: string, rawData: unknown) {
  const data = cancellationApproveSchema.parse(rawData);
  const cancellation = await db.query.cancellations.findFirst({ where: eq(cancellations.id, cancellationId) });
  if (!cancellation) throw new ApiError(404, 'Cancellation not found');
  if (cancellation.approvalStatus === 'APPROVED' || cancellation.approvalStatus === 'REJECTED') {
    throw new ApiError(422, `Cancellation already ${cancellation.approvalStatus}`);
  }
  const booking = await db.query.bookings.findFirst({ where: eq(bookings.id, cancellation.bookingId) });
  if (!booking) throw new ApiError(404, 'Booking not found');
  await requireUserInScope(actor.user, booking.salespersonId, 'Booking');

  if (!data.approved) {
    await db.update(cancellations).set({ approvalStatus: 'REJECTED', approvedById: actor.user.id, approvedAt: new Date(), notes: data.note ? `${cancellation.notes ?? ''}\nRejected: ${data.note}` : cancellation.notes, updatedAt: new Date() }).where(eq(cancellations.id, cancellationId));
    await writeAudit({ actor, action: 'APPROVE', entity: 'cancellation', entityId: cancellationId, newValue: { approved: false } });
    return { cancellation, booking, approved: false };
  }

  await db.transaction(async (tx) => {
    await tx.update(cancellations).set({ approvalStatus: 'APPROVED', approvedById: actor.user.id, approvedAt: new Date(), inventoryProcessed: true, commissionProcessed: true, updatedAt: new Date() }).where(eq(cancellations.id, cancellationId));

    // inventory release
    if (booking.unitId) {
      await tx.update(units).set({ status: 'AVAILABLE', bookingId: null, customerId: null, updatedAt: new Date() }).where(eq(units.id, booking.unitId));
    }
    await tx.update(bookings).set({ status: 'CANCELLED', cancellationId, updatedAt: new Date() }).where(eq(bookings.id, booking.id));

    // refunds
    if (num(cancellation.refundAmount) > 0) {
      await tx.insert(refunds).values({
        cancellationId,
        bookingId: booking.id,
        amount: String(cancellation.refundAmount),
        date: new Date(),
        status: cancellation.refundStatus,
        notes: 'Auto-created on cancellation approval',
        createdById: actor.user.id,
      });
    }

    // commission reversals
    await reverseBookingCommissions(actor, booking.id, cancellation.reason, tx);

    // lead pipeline
    if (booking.leadId) {
      await tx.update(leads).set({ status: 'CANCELLED', updatedAt: new Date() }).where(eq(leads.id, booking.leadId));
      await tx.insert(leadStatusHistory).values({ leadId: booking.leadId, fromStatus: 'BOOKING', toStatus: 'CANCELLED', changedById: actor.user.id, reason: cancellation.reason });
      await tx.insert(leadActivities).values({ leadId: booking.leadId, type: 'CANCELLATION', note: `Booking ${booking.bookingNo} cancelled: ${cancellation.reason}`, performedById: actor.user.id, meta: { bookingId: booking.id } });
    }
  });

  await writeAudit({ actor, action: 'CANCEL', entity: 'booking', entityId: booking.id, oldValue: { status: booking.status }, newValue: { status: 'CANCELLED', cancellationId } });
  await notifyUser(actor.user.id, { type: 'BOOKING_EVENT', title: 'Booking cancelled', body: `${booking.bookingNo} was cancelled`, entityType: 'booking', entityId: booking.id });
  return { cancellation: (await db.query.cancellations.findFirst({ where: eq(cancellations.id, cancellationId) }))!, booking: (await db.query.bookings.findFirst({ where: eq(bookings.id, booking.id) }))!, approved: true };
}

export async function listCancellations(actor: Actor, statusFilter?: string) {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const bookingIds = ownerIds
    ? (await db.select({ id: bookings.id }).from(bookings).where(inArray(bookings.salespersonId, ownerIds))).map((row) => row.id)
    : null;
  if (bookingIds && bookingIds.length === 0) return [];
  const where = and(
    statusFilter ? eq(cancellations.approvalStatus, statusFilter) : undefined,
    bookingIds ? inArray(cancellations.bookingId, bookingIds) : undefined,
  );
  const rows = await db.query.cancellations.findMany({
    where,
    with: { booking: { columns: { id: true, bookingNo: true, saleValue: true, customerId: true } }, refunds: true },
    orderBy: [desc(cancellations.createdAt)],
  });
  return rows;
}

export async function createRefund(actor: Actor, rawData: unknown) {
  const data = refundCreateSchema.parse(rawData);
  if (data.cancellationId) {
    const cancellation = await db.query.cancellations.findFirst({
      where: eq(cancellations.id, data.cancellationId),
      columns: { bookingId: true },
    });
    if (!cancellation) throw new ApiError(404, 'Cancellation not found');
    const booking = await db.query.bookings.findFirst({
      where: eq(bookings.id, cancellation.bookingId),
      columns: { salespersonId: true },
    });
    if (!booking) throw new ApiError(404, 'Booking not found');
    await requireUserInScope(actor.user, booking.salespersonId, 'Booking');
  }
  if (data.bookingId) {
    const booking = await db.query.bookings.findFirst({
      where: eq(bookings.id, data.bookingId),
      columns: { salespersonId: true },
    });
    if (!booking) throw new ApiError(404, 'Booking not found');
    await requireUserInScope(actor.user, booking.salespersonId, 'Booking');
  }
  const [refund] = await db.insert(refunds).values({
    cancellationId: data.cancellationId ?? null,
    bookingId: data.bookingId ?? null,
    amount: String(data.amount),
    date: data.date instanceof Date ? data.date : new Date(data.date),
    method: data.method,
    reference: data.reference ?? null,
    status: 'PENDING',
    notes: data.notes ?? null,
    createdById: actor.user.id,
  }).returning();
  await writeAudit({ actor, action: 'CREATE', entity: 'refund', entityId: refund.id, newValue: { amount: refund.amount } });
  return refund;
}

export { num as bookingNum };