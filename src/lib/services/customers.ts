import { db } from '../db';
import { and, desc, eq, exists, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Customer, CustomerInsert, Lead } from '../db/schema';
import { customers, leads, users } from '../db/schema';
import { nextNumber } from './counters';
import { customerCreateSchema, customerUpdateSchema } from '../validators';
import { normalizePhone, normalizeEmail } from '../utils';
import { requireUserInScope, resolveVisibleUserIds } from '../api';
import { writeAudit } from '../audit';
import { canAccessLead } from './leads';
import { enqueueAdminNotificationEmail, getAdminNotificationEmails } from '../notifications';

export interface CustomerListFilters {
  search?: string;
  ownerId?: string;
  page: number;
  pageSize: number;
}

export type CustomerWithExtras = Customer & { ownerName: string | null; leadName: string | null; leadNo: string | null; bookings?: unknown[] };

const OWNER_COLS = { id: true, name: true } as const;

export async function listCustomers(actor: Actor, filters: CustomerListFilters): Promise<{ items: CustomerWithExtras[]; total: number }> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const conds: any[] = [];
  if (ownerIds) {
    conds.push(inArray(customers.ownerId, ownerIds));
    conds.push(or(
      isNull(customers.leadId),
      exists(db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, customers.leadId), inArray(leads.ownerId, ownerIds)))),
    ));
  }
  if (filters.ownerId) conds.push(eq(customers.ownerId, filters.ownerId));
  if (filters.search) {
    const q = `%${filters.search}%`;
    conds.push(
      or(ilike(customers.name, q), ilike(customers.phone, q), ilike(customers.email, q), ilike(customers.customerNo, q)),
    );
  }
  const where = conds.length ? and(...conds) : undefined;

  const rows = await db.query.customers.findMany({
    where,
    with: { owner: { columns: OWNER_COLS }, lead: { columns: { id: true, name: true, leadNo: true } } },
    orderBy: [desc(customers.createdAt)],
    limit: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  });
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(customers).where(where ?? sql`true`);

  return {
    items: rows.map((r) => ({
      ...(r as unknown as Customer),
      ownerName: r.owner?.name ?? null,
      leadName: r.lead?.name ?? null,
      leadNo: r.lead?.leadNo ?? null,
    })),
    total: count,
  };
}

export async function getCustomer(actor: Actor, id: string): Promise<CustomerWithExtras | null> {
  const ownerId = await getOwnerOfCustomer(id);
  const ownerIds = await resolveVisibleUserIds(actor.user);
  if (ownerId === null) {
    const exists = await db.query.customers.findFirst({ where: eq(customers.id, id), columns: { id: true } });
    if (!exists) return null;
  }
  await requireUserInScope(actor.user, ownerId, 'Customer');
  const r = await db.query.customers.findFirst({
    where: eq(customers.id, id),
    with: { owner: { columns: OWNER_COLS }, lead: { columns: { id: true, name: true, leadNo: true } }, bookings: { columns: { id: true, bookingNo: true, saleValue: true, status: true, bookingDate: true, salespersonId: true } } },
  });
  if (!r) return null;
  if (r.leadId && !(await canAccessLead(actor, r.leadId))) {
    throw new ApiError(404, 'Customer not found');
  }
  const { owner, lead, bookings, ...rest } = r;
  return {
    ...(rest as unknown as Customer),
    ownerName: owner?.name ?? null,
    leadName: lead?.name ?? null,
    leadNo: lead?.leadNo ?? null,
    bookings: bookings
      .filter((booking) => !ownerIds || ownerIds.includes(booking.salespersonId ?? ''))
      .map(({ salespersonId: _salespersonId, ...booking }) => booking) as unknown[],
  };
}

async function getOwnerOfCustomer(id: string): Promise<string | null> {
  const row = await db.query.customers.findFirst({ where: eq(customers.id, id), columns: { ownerId: true } });
  return row?.ownerId ?? null;
}

/** Convert a lead into a customer record (used at booking time). */
export async function convertLeadToCustomer(actor: Actor, lead: Lead): Promise<Customer> {
  if (!(await canAccessLead(actor, lead.id))) throw new ApiError(404, 'Lead not found');
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lead.id}, 0))`);
    const existing = await tx.query.customers.findFirst({ where: eq(customers.leadId, lead.id) });
    if (existing) return { customer: existing, created: false };

    const customerNo = await nextNumber('customer', 'CU', 4, tx);
    const [created] = await tx
      .insert(customers)
      .values({
        customerNo,
        leadId: lead.id,
        name: lead.name,
        phone: lead.phone,
        whatsapp: lead.whatsapp,
        email: lead.email,
        ownerId: lead.ownerId,
        notes: `Converted from lead ${lead.leadNo}`,
      })
      .returning();
    if (!created) throw new ApiError(500, 'Failed to create customer');
    return { customer: created, created: true };
  });
  await requireUserInScope(actor.user, result.customer.ownerId, 'Customer');
  if (result.created) {
    await writeAudit({
      actor,
      action: 'CREATE',
      entity: 'customer',
      entityId: result.customer.id,
      newValue: { customerNo: result.customer.customerNo, fromLead: lead.leadNo },
    });
  }
  return result.customer;
}

export async function createCustomer(actor: Actor, rawData: unknown): Promise<Customer> {
  const data = customerCreateSchema.parse(rawData);
  const lead = data.leadId ? await db.query.leads.findFirst({ where: eq(leads.id, data.leadId) }) : null;
  if (data.leadId && !lead) throw new ApiError(404, 'Lead not found');
  if (lead && !(await canAccessLead(actor, lead.id))) throw new ApiError(404, 'Lead not found');
  const ownerId = data.ownerId ?? lead?.ownerId ?? ((await resolveVisibleUserIds(actor.user)) ? actor.user.id : null);
  await requireUserInScope(actor.user, ownerId, 'Customer');

  const insert: Omit<CustomerInsert, 'customerNo'> = {
    leadId: data.leadId ?? null,
    name: data.name,
    phone: data.phone ? normalizePhone(data.phone) : null,
    whatsapp: data.whatsapp ? normalizePhone(data.whatsapp) ?? data.whatsapp : null,
    email: data.email ? normalizeEmail(data.email) : null,
    pan: data.pan ?? null,
    aadhaar: data.aadhaar ?? null,
    address: data.address ?? null,
    city: data.city ?? null,
    state: data.state ?? null,
    pincode: data.pincode ?? null,
    ownerId,
    tags: data.tags ?? [],
    notes: data.notes ?? null,
  };
  let created: Customer;
  let customerNo: string;
  const leadId = data.leadId;
  if (leadId) {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${leadId}, 0))`);
      const duplicate = await tx.query.customers.findFirst({
        where: eq(customers.leadId, leadId),
        columns: { id: true },
      });
      if (duplicate) throw new ApiError(409, 'A customer is already linked to this lead');
      const customerNo = await nextNumber('customer', 'CU', 4, tx);
      const [row] = await tx.insert(customers).values({ ...insert, customerNo }).returning();
      if (!row) throw new ApiError(500, 'Failed to create customer');
      return { customer: row, customerNo };
    });
    created = result.customer;
    customerNo = result.customerNo;
  } else {
    customerNo = await nextNumber('customer', 'CU');
    const [row] = await db.insert(customers).values({ ...insert, customerNo }).returning();
    if (!row) throw new ApiError(500, 'Failed to create customer');
    created = row;
  }
  await writeAudit({ actor, action: 'CREATE', entity: 'customer', entityId: created.id, newValue: { customerNo } });
  return created;
}

export async function updateCustomer(actor: Actor, id: string, rawData: unknown): Promise<Customer | null> {
  const data = customerUpdateSchema.parse(rawData);
  const existing = await db.query.customers.findFirst({ where: eq(customers.id, id) });
  if (!existing) throw new ApiError(404, 'Customer not found');
  await requireUserInScope(actor.user, existing.ownerId, 'Customer');
  if (data.ownerId !== undefined) await requireUserInScope(actor.user, data.ownerId, 'Customer');

  const patch: Record<string, unknown> = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.phone !== undefined) patch.phone = data.phone ? normalizePhone(data.phone) : null;
  if (data.whatsapp !== undefined) patch.whatsapp = data.whatsapp ? normalizePhone(data.whatsapp) ?? data.whatsapp : null;
  if (data.email !== undefined) patch.email = data.email ? normalizeEmail(data.email) : null;
  if (data.pan !== undefined) patch.pan = data.pan ?? null;
  if (data.aadhaar !== undefined) patch.aadhaar = data.aadhaar ?? null;
  if (data.address !== undefined) patch.address = data.address ?? null;
  if (data.city !== undefined) patch.city = data.city ?? null;
  if (data.state !== undefined) patch.state = data.state ?? null;
  if (data.pincode !== undefined) patch.pincode = data.pincode ?? null;
  if (data.ownerId !== undefined) patch.ownerId = data.ownerId ?? null;
  if (data.tags !== undefined) patch.tags = data.tags;
  if (data.notes !== undefined) patch.notes = data.notes ?? null;

  const [updated] = await db.update(customers).set({ ...patch, updatedAt: new Date() }).where(eq(customers.id, id)).returning();
  await writeAudit({ actor, action: 'UPDATE', entity: 'customer', entityId: id, oldValue: existing, newValue: updated });

  // Notify ADMINs when key customer details change.
  const keyChanged = ['name', 'phone', 'email', 'ownerId'].some((k) => patch[k] !== undefined);
  if (keyChanged) {
    try {
      const adminEmails = await getAdminNotificationEmails();
      if (adminEmails.length) {
        let owner: { id: string; name: string; email: string } | null = null;
        if (updated.ownerId) {
          owner = (await db.query.users.findFirst({
            where: eq(users.id, updated.ownerId),
            columns: { id: true, name: true, email: true },
          })) ?? null;
        }
        const changes: string[] = [];
        if (patch.name !== undefined) changes.push(`Name: ${existing.name} → ${updated.name}`);
        if (patch.phone !== undefined) changes.push(`Phone: ${existing.phone ?? '—'} → ${updated.phone ?? '—'}`);
        if (patch.email !== undefined) changes.push(`Email: ${existing.email ?? '—'} → ${updated.email ?? '—'}`);
        if (patch.ownerId !== undefined) changes.push(`Owner: ${existing.ownerId} → ${updated.ownerId ?? '—'}`);
        const body = [
          `SalesPoint CRM - Customer Updated`,
          '',
          `Customer: ${updated.name} (${updated.customerNo})`,
          `Owner: ${owner?.name ?? '—'} (${owner?.email ?? '—'})`,
          `Changes:`,
          ...changes,
          '',
          `Admin recipients: ${adminEmails.join(', ')}`,
        ].join('\n');
        for (const to of adminEmails) {
          await enqueueAdminNotificationEmail(
            to,
            `Customer updated: ${updated.name}`,
            body,
            { digestKey: `customer-update:${updated.id}:${to}` },
          );
        }
      }
    } catch {
      /* notification failures must not fail the customer update */
    }
  }

  return updated ?? null;
}

export async function deleteCustomer(actor: Actor, id: string): Promise<void> {
  const existing = await db.query.customers.findFirst({ where: eq(customers.id, id) });
  if (!existing) throw new ApiError(404, 'Customer not found');
  await requireUserInScope(actor.user, existing.ownerId, 'Customer');
  await db.delete(customers).where(eq(customers.id, id));
  await writeAudit({ actor, action: 'DELETE', entity: 'customer', entityId: id });
}

export async function searchCustomers(actor: Actor, q: string, limit = 6): Promise<CustomerWithExtras[]> {
  const ownerIds = await resolveVisibleUserIds(actor.user);
  const where = ownerIds
    ? and(inArray(customers.ownerId, ownerIds), or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q}%`), ilike(customers.customerNo, `%${q}%`)))
    : or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q}%`), ilike(customers.customerNo, `%${q}%`));
  const rows = await db.query.customers.findMany({ where, limit, orderBy: [desc(customers.createdAt)] });
  return rows.map((r) => ({
    ...(r as unknown as Customer),
    ownerName: null,
    leadName: null,
    leadNo: null,
  }));
}