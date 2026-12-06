import { db } from '../db';
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { leads, customers, bookings, documents, projects, units, users } from '../db/schema';
import { resolveVisibleUserIds } from '../api';

export interface LeadSearchHit {
  id: string;
  name: string;
  leadNo: string;
  phone: string | null;
  status: string;
  ownerName: string | null;
}

export interface CustomerSearchHit {
  id: string;
  name: string;
  phone: string | null;
  customerNo: string;
}

export interface SearchResult {
  leads: LeadSearchHit[];
  customers: CustomerSearchHit[];
  bookings: Array<{ id: string; bookingNo: string; status: string }>;
  documents: Array<{ id: string; title: string | null; fileName: string; type: string; status: string }>;
  projects: Array<{ id: string; name: string; code: string; location: string | null }>;
}

export type GlobalSearchScope = 'all' | 'people' | 'leads' | 'customers' | 'bookings' | 'documents' | 'projects';

/** Strip everything that is not a digit, so formatted phone input still matches. */
export function normalizeDigits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/**
 * Build the lead WHERE clause. Exported so tests can assert that name, lead
 * number, phone and whatsapp are all searched, that formatted phone input is
 * normalised before matching, and that the actor's ownership scope is applied.
 */
export function leadSearchCondition(term: string, ownerIds: string[] | null) {
  const raw = term.trim();
  const q = `%${raw}%`;
  const like = (cols: any[]) => or(...cols.map((c) => sql`${c} ILIKE ${q}`));
  const digits = normalizeDigits(raw);
  const conditions: any[] = [like([leads.name, leads.phone, leads.whatsapp, leads.email, leads.leadNo])];
  if (digits.length >= 3) {
    const digitQ = `%${digits}%`;
    conditions.push(or(sql`${leads.phone} ILIKE ${digitQ}`, sql`${leads.whatsapp} ILIKE ${digitQ}`));
  }
  const combined = or(...conditions);
  return ownerIds ? and(combined, inArray(leads.ownerId, ownerIds)) : combined;
}

/**
 * Rank leads so an exact lead-number match is shown before partial matches.
 * Stable: equal scores keep their original (recency) order.
 */
export function rankLeads<T extends { leadNo: string }>(rows: T[], term: string): T[] {
  const t = term.trim().toLowerCase();
  if (!t) return rows;
  const score = (row: T): number => {
    const no = (row.leadNo ?? '').toLowerCase();
    if (no === t) return 0;
    if (no.startsWith(t)) return 1;
    return 2;
  };
  return rows
    .map((row, index) => ({ row, index, score: score(row) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((x) => x.row);
}

/**
 * Global quick search. Scoped to the actor's visibility: Team Leaders only
 * ever see their own leads and customers.
 */
export async function globalSearch(
  actor: Actor,
  term: string,
  limit = 5,
  scope: GlobalSearchScope = 'all',
): Promise<SearchResult> {
  const raw = term.trim();
  if (!raw) return { leads: [], customers: [], bookings: [], documents: [], projects: [] };

  const safeLimit = Number.isSafeInteger(limit) ? Math.min(20, Math.max(1, limit)) : 5;
  const includeLeads = scope === 'all' || scope === 'people' || scope === 'leads';
  const includeCustomers = scope === 'all' || scope === 'people' || scope === 'customers';
  const includeBookings = scope === 'all' || scope === 'bookings';
  const includeDocuments = scope === 'all' || scope === 'documents';
  const includeProjects = scope === 'all' || scope === 'projects';
  const q = `%${raw}%`;
  const like = (cols: any[]) => or(...cols.map((c) => sql`${c} ILIKE ${q}`));
  const digits = normalizeDigits(raw);
  const digitQ = digits.length >= 3 ? `%${digits}%` : null;

  const ownerIds = includeLeads || includeCustomers || includeBookings || includeDocuments
    ? await resolveVisibleUserIds(actor.user)
    : null;

  const leadWhere = leadSearchCondition(raw, ownerIds);

  const customerConditions: any[] = [like([customers.name, customers.phone, customers.whatsapp, customers.email, customers.customerNo])];
  if (digitQ) {
    customerConditions.push(or(sql`${customers.phone} ILIKE ${digitQ}`, sql`${customers.whatsapp} ILIKE ${digitQ}`));
  }
  const customerWhere = ownerIds
    ? and(or(...customerConditions), inArray(customers.ownerId, ownerIds))
    : or(...customerConditions);

  const bookingWhere = ownerIds
    ? and(like([bookings.bookingNo, bookings.id]), inArray(bookings.salespersonId, ownerIds))
    : like([bookings.bookingNo, bookings.id]);
  const documentSearch = like([documents.fileName, documents.title, documents.id]);
  const documentScope = ownerIds
    ? and(
        or(isNull(documents.leadId), inArray(leads.ownerId, ownerIds)),
        or(isNull(documents.customerId), inArray(customers.ownerId, ownerIds)),
        or(isNull(documents.bookingId), inArray(bookings.salespersonId, ownerIds)),
        or(
          isNotNull(documents.leadId),
          isNotNull(documents.customerId),
          isNotNull(documents.bookingId),
          inArray(documents.uploadedById, ownerIds),
        ),
      )
    : undefined;

  const [leadRows, customerRows, bookingRows, documentRows, projectRows] = await Promise.all([
    includeLeads
      ? db
          .select({
            id: leads.id,
            name: leads.name,
            leadNo: leads.leadNo,
            phone: leads.phone,
            status: leads.status,
            ownerName: users.name,
          })
          .from(leads)
          .leftJoin(users, eq(leads.ownerId, users.id))
          .where(leadWhere)
          .limit(safeLimit)
          .orderBy(desc(leads.updatedAt))
      : Promise.resolve([]),
    includeCustomers
      ? db
          .select({ id: customers.id, name: customers.name, phone: customers.phone, customerNo: customers.customerNo })
          .from(customers)
          .where(customerWhere)
          .limit(safeLimit)
          .orderBy(desc(customers.updatedAt))
      : Promise.resolve([]),
    includeBookings
      ? db
          .select({ id: bookings.id, bookingNo: bookings.bookingNo, status: bookings.status })
          .from(bookings)
          .where(bookingWhere)
          .limit(safeLimit)
          .orderBy(desc(bookings.updatedAt))
      : Promise.resolve([]),
    includeDocuments
      ? db
          .select({
            id: documents.id,
            title: documents.title,
            fileName: documents.fileName,
            type: documents.documentType,
            status: documents.verificationStatus,
          })
          .from(documents)
          .leftJoin(leads, eq(documents.leadId, leads.id))
          .leftJoin(customers, eq(documents.customerId, customers.id))
          .leftJoin(bookings, eq(documents.bookingId, bookings.id))
          .where(ownerIds ? and(documentSearch, documentScope) : documentSearch)
          .limit(safeLimit)
          .orderBy(desc(documents.updatedAt))
      : Promise.resolve([]),
    includeProjects
      ? db
          .select({ id: projects.id, code: projects.code, name: projects.name, location: projects.location })
          .from(projects)
          .where(like([projects.name, projects.code, projects.location]))
          .limit(safeLimit)
      : Promise.resolve([]),
  ]);

  return {
    leads: rankLeads(leadRows, raw).map((r) => ({
      id: r.id,
      name: r.name,
      leadNo: r.leadNo,
      phone: r.phone ?? null,
      status: r.status,
      ownerName: r.ownerName ?? null,
    })),
    customers: customerRows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone ?? null,
      customerNo: r.customerNo,
    })),
    bookings: bookingRows.map((r) => ({ id: r.id, bookingNo: r.bookingNo, status: r.status })),
    documents: documentRows.map((r) => ({ id: r.id, title: r.title ?? null, fileName: r.fileName, type: r.type, status: r.status })),
    projects: projectRows.map((r) => ({ id: r.id, name: r.name, code: r.code, location: r.location ?? null })),
  };
}

/** Quick lookup of inventory matching a search (used on booking form). */
export async function searchUnits(actor: Actor, term: string, projectId?: string, excludeStatus?: string[]) {
  const raw = term.trim();
  if (!raw) return [];
  const conds: any[] = [
    sql`${units.unitNo} ILIKE ${`%${raw}%`} OR ${units.bhk} ILIKE ${`%${raw}%`}`,
  ];
  if (projectId) conds.push(eq(units.projectId, projectId));
  if (excludeStatus?.length) conds.push(sql`${units.status} NOT IN (${sql.join(excludeStatus.map((s) => sql`${s}`), sql`, `)})`);
  return db
    .select({ id: units.id, unitNo: units.unitNo, bhk: units.bhk, floor: units.floor, price: units.price, status: units.status, projectName: projects.name })
    .from(units)
    .leftJoin(projects, eq(units.projectId, projects.id))
    .where(and(...conds))
    .limit(20);
}