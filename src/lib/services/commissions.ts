import { db } from '../db';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../api';
import { ApiError } from '../api';
import type { Booking, CommissionRule, CommissionSnapshot } from '../db/schema';
import { commissionRules, commissionSnapshots, commissionLedger, commissionAdjustments, users, payments, projects } from '../db/schema';
import { commissionRuleCreateSchema, commissionRuleUpdateSchema, adjustmentCreateSchema } from '../validators';
import { writeAudit } from '../audit';
import type { DbLike } from './counters';

// ------------------------------------------------------------------
// Pure commission mathematical functions (unit-tested)
// ------------------------------------------------------------------
export interface CommissionRuleParams {
  type: 'PERCENTAGE' | 'FIXED';
  rate?: number | string | null;
  fixedAmount?: number | string | null;
}

export interface CommissionBase {
  saleValue: number;
  collected: number;
}

export interface CommissionResult {
  amount: number;
  basis: 'SALE_VALUE' | 'COLLECTION';
  baseAmount: number;
}

const num = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return isNaN(Number(n)) ? 0 : Number(n);
};

export function calcCommission(rule: CommissionRuleParams, base: CommissionBase): CommissionResult {
  const saleValue = num(base.saleValue);
  const collected = num(base.collected);
  const rate = num(rule.rate);
  const fixed = num(rule.fixedAmount);

  switch (rule.type) {
    case 'FIXED':
      return { amount: fixed, basis: 'SALE_VALUE', baseAmount: saleValue };
    case 'PERCENTAGE':
    default:
      return { amount: (saleValue * rate) / 100, basis: 'SALE_VALUE', baseAmount: saleValue };
  }
}

// ------------------------------------------------------------------
// Rule management (with versioning)
// ------------------------------------------------------------------
export async function listCommissionRules(actor?: Actor): Promise<CommissionRule[]> {
  if (!actor) {
    return db.query.commissionRules.findMany({
      orderBy: [desc(commissionRules.createdAt)],
      with: { },
    });
  }
  // ADMIN sees all rules. TEAM_LEADER sees only rules they created or that
  // are assigned to them (personId = their id) or are global (no person).
  const conds: any[] = [];
  if (actor.user.role !== 'ADMIN') {
    conds.push(or(
      eq(commissionRules.createdById, actor.user.id),
      eq(commissionRules.personId, actor.user.id),
      isNull(commissionRules.personId),
    ));
  }
  return db.query.commissionRules.findMany({
    where: conds.length ? and(...conds) : undefined,
    orderBy: [desc(commissionRules.createdAt)],
    with: { },
  });
}

export async function createCommissionRule(actor: Actor, rawData: unknown): Promise<CommissionRule> {
  const data = commissionRuleCreateSchema.parse(rawData);

  // Validate projectId references an existing project (if provided).
  if (data.projectId) {
    const existingProject = await db.query.projects.findFirst({ where: eq(projects.id, data.projectId), columns: { id: true } });
    if (!existingProject) {
      throw new ApiError(422, `Project not found: ${data.projectId}`, 'VALIDATION');
    }
  }

  const [created] = await db
    .insert(commissionRules)
    .values({
      name: data.name,
      type: data.type,
      payableTo: data.payableTo,
      // A team leader may only set their own entitlement; a global rule is an
      // admin decision because it applies to every booking.
      personId: actor.user.role === 'ADMIN' ? (data.personId ?? null) : actor.user.id,
      projectId: data.projectId ?? null,
      brokerName: data.brokerName ?? null,
      rate: data.rate != null ? String(data.rate) : null,
      fixedAmount: data.fixedAmount != null ? String(data.fixedAmount) : null,
      effectiveFrom: data.effectiveFrom instanceof Date ? data.effectiveFrom : data.effectiveFrom ? new Date(data.effectiveFrom) : new Date(),
      effectiveTo: null,
      version: 1,
      isActive: true,
      notes: data.notes ?? null,
      createdById: actor.user.id,
    })
    .returning();
  await writeAudit({ actor, action: 'CREATE', entity: 'commission-rule', entityId: created.id, newValue: data });
  return created;
}

/**
 * Editing a rule creates a NEW version and retires the old one.
 * Existing booking snapshots are immutable, so historical payouts never change.
 */
export async function updateCommissionRule(actor: Actor, id: string, rawData: unknown): Promise<CommissionRule> {
  const data = commissionRuleUpdateSchema.parse(rawData);
  const existing = await db.query.commissionRules.findFirst({ where: eq(commissionRules.id, id) });
  if (!existing) throw new ApiError(404, 'Commission rule not found');
  if (!canModifyCommissionRule(actor, existing)) {
    throw new ApiError(403, 'You can only change your own commission rules');
  }
  if (actor.user.role !== 'ADMIN' && data.personId !== undefined && data.personId !== existing.personId) {
    throw new ApiError(403, 'You cannot reassign a commission rule');
  }

  // Validate projectId references an existing project (if provided).
  if (data.projectId) {
    const existingProject = await db.query.projects.findFirst({ where: eq(projects.id, data.projectId), columns: { id: true } });
    if (!existingProject) {
      throw new ApiError(422, `Project not found: ${data.projectId}`, 'VALIDATION');
    }
  }

  const now = new Date();
  const version = (existing.version ?? 1) + 1;
  const type = data.type ?? existing.type;
  const [updated] = await db
    .insert(commissionRules)
    .values({
      name: data.name ?? existing.name,
      type,
      payableTo: data.payableTo ?? existing.payableTo,
      personId: actor.user.role === 'ADMIN' && data.personId !== undefined
        ? (data.personId ?? null)
        : existing.personId,
      projectId: data.projectId !== undefined ? (data.projectId ?? null) : existing.projectId,
      brokerName: data.brokerName !== undefined ? (data.brokerName ?? null) : existing.brokerName,
      // The value that does not belong to the type is cleared, so switching a
      // rule from PERCENTAGE to FIXED cannot keep a stale rate behind.
      rate: type === 'PERCENTAGE' ? (data.rate != null ? String(data.rate) : existing.rate) : null,
      fixedAmount: type === 'FIXED' ? (data.fixedAmount != null ? String(data.fixedAmount) : existing.fixedAmount) : null,
      effectiveFrom: data.effectiveFrom ? new Date(data.effectiveFrom) : now,
      effectiveTo: null,
      version,
      isActive: true,
      notes: data.notes !== undefined ? (data.notes ?? null) : existing.notes,
      createdById: actor.user.id,
    })
    .returning();
  await db.update(commissionRules).set({ isActive: false, effectiveTo: now, updatedAt: now }).where(eq(commissionRules.id, id));
  await writeAudit({ actor, action: 'UPDATE', entity: 'commission-rule', entityId: updated.id, oldValue: existing, newValue: updated, meta: { priorVersion: version - 1 } });
  return updated;
}

export async function getApplicableRule(personId: string | null | undefined, payableTo: string, projectId: string | null): Promise<CommissionRule | null> {
  const conds: any[] = [eq(commissionRules.isActive, true), eq(commissionRules.payableTo, payableTo)];
  conds.push(personId ? or(eq(commissionRules.personId, personId), isNull(commissionRules.personId)) : isNull(commissionRules.personId));
  const base = await db.query.commissionRules.findMany({ where: and(...conds), orderBy: [desc(commissionRules.effectiveFrom)] });

  const personRules = base.filter((r) => r.personId === personId);
  const projectMatch = personRules.find((r) => r.projectId === projectId) ?? personRules.find((r) => r.projectId === null);
  if (projectMatch) return projectMatch;

  const roleRules = base; // personId null
  const roleProject = roleRules.find((r) => r.projectId === projectId) ?? roleRules.find((r) => r.projectId === null);
  return roleProject ?? null;
}

export interface RecipientInput {
  personId?: string | null;
  role?: string | null;
  brokerName?: string | null;
}

/**
 * Booking slots that earn a commission, keyed by the rule vocabulary
 * (PAYABLE_TO) rather than by the user's CRM role. A rule written as
 * "Sales Executive" must match the booking's salesperson even though every
 * CRM user carries the role TEAM_LEADER, so the two vocabularies must not be
 * mixed here.
 */
export function commissionRecipients(booking: {
  salespersonId?: string | null;
  teamLeaderId?: string | null;
  brokerId?: string | null;
  brokerName?: string | null;
}): RecipientInput[] {
  const recipients: RecipientInput[] = [];
  if (booking.salespersonId) recipients.push({ personId: booking.salespersonId, role: 'SALES_EXECUTIVE' });
  if (booking.teamLeaderId) recipients.push({ personId: booking.teamLeaderId, role: 'TEAM_MEMBER' });
  if (booking.brokerId) recipients.push({ personId: booking.brokerId, role: 'BROKER' });
  else if (booking.brokerName) recipients.push({ personId: null, role: 'BROKER', brokerName: booking.brokerName });
  return recipients;
}

/** Admin owns every rule; a team leader only owns the rules they created or were assigned. */
export function canModifyCommissionRule(
  actor: Actor,
  rule: { createdById: string | null; personId: string | null },
): boolean {
  if (actor.user.role === 'ADMIN') return true;
  return rule.createdById === actor.user.id || rule.personId === actor.user.id;
}

/** Compute and persist commission snapshots + ledger credit for a booking. */
export async function createBookingCommissions(
  actorId: string,
  booking: Booking,
  client: DbLike = db,
): Promise<CommissionSnapshot[]> {
  const saleValue = num(booking.saleValue);
  const paymentsRows: Array<{ amount: string | null; status: string }> = await client.select({ amount: payments.amount, status: payments.status }).from(payments).where(eq(payments.bookingId, booking.id));
  const collected = num(booking.bookingAmount) + paymentsRows.reduce((s, p) => s + (p.status === 'RECEIVED' ? num(p.amount) : 0), 0);

  const recipients = commissionRecipients(booking);

  const snapshots: CommissionSnapshot[] = [];
  for (const r of recipients) {
    const rule = await getApplicableRule(r.personId, r.role ?? 'TEAM_MEMBER', booking.projectId);
    if (!rule) continue;
    const result = calcCommission({ type: rule.type as 'PERCENTAGE' | 'FIXED', rate: rule.rate, fixedAmount: rule.fixedAmount }, { saleValue, collected });
    const personName = r.personId
      ? (await client.query.users.findFirst({ where: eq(users.id, r.personId) }))?.name ?? null
      : r.brokerName ?? null;

    const [snap] = await client
      .insert(commissionSnapshots)
      .values({
        bookingId: booking.id,
        ruleId: rule.id,
        ruleVersion: rule.version,
        ruleName: rule.name,
        personId: r.personId ?? null,
        personRole: (r.role ?? 'TEAM_MEMBER'),
        personName,
        basis: result.basis,
        baseAmount: String(result.baseAmount),
        rate: rule.rate,
        amount: String(result.amount.toFixed(2)),
        status: 'PAYABLE',
        payableOn: booking.bookingDate,
        meta: { ruleType: rule.type },
      })
      .returning();
    snapshots.push(snap);

    await writeLedgerEntry(client, {
      personId: r.personId ?? null,
      snapshotId: snap.id,
      bookingId: booking.id,
      credit: result.amount,
      sourceType: 'COMMISSION',
      notes: `Commission ${rule.name} (v${rule.version}) on ${booking.bookingNo}`,
      actorId: actorId,
    });
  }
  return snapshots;
}

/** Strictly increasing timestamps so ledger rows keep a stable order. */
let lastLedgerTimestamp = 0;
function nextLedgerTimestamp(): Date {
  const now = Date.now();
  lastLedgerTimestamp = now > lastLedgerTimestamp ? now : lastLedgerTimestamp + 1;
  return new Date(lastLedgerTimestamp);
}

async function writeLedgerEntry(
  client: DbLike,
  input: {
    personId: string | null;
    snapshotId: string | null;
    bookingId: string | null;
    credit?: number;
    debit?: number;
    sourceType: string;
    notes: string;
    actorId: string;
  },
): Promise<void> {
  const last =
    input.personId
      ? await (client.query as any).commissionLedger.findFirst({ where: eq(commissionLedger.personId, input.personId), orderBy: (t: any, { desc: d }: any) => [d(t.createdAt)] })
      : null;
  const credit = input.credit ?? 0;
  const debit = input.debit ?? 0;
  const balance = num(last?.runningBalance ?? 0) + credit - debit;
  await client.insert(commissionLedger).values({
    personId: input.personId,
    snapshotId: input.snapshotId,
    bookingId: input.bookingId,
    credit: credit.toFixed(2),
    debit: debit.toFixed(2),
    runningBalance: balance.toFixed(2),
    sourceType: input.sourceType,
    sourceId: input.snapshotId ?? undefined,
    notes: input.notes,
    createdById: input.actorId,
    // Postgres now() is the transaction timestamp, so two ledger rows written
    // in one transaction tie and the running balance would pick either one.
    createdAt: nextLedgerTimestamp(),
  });
}

/** Reverse all commission entitlements for a booking (cancellation voucher). */
export async function reverseBookingCommissions(
  actor: Actor,
  bookingId: string,
  reason: string,
  client: DbLike = db,
): Promise<number> {
  const snaps = await client.query.commissionSnapshots.findMany({
    where: eq(commissionSnapshots.bookingId, bookingId),
  });
  let reversed = 0;
  for (const s of snaps) {
    if (!['PENDING', 'PAYABLE', 'APPROVED', 'PAID'].includes(s.status)) continue;
    await client
      .update(commissionSnapshots)
      .set({ status: 'REVERSED', updatedAt: new Date() })
      .where(eq(commissionSnapshots.id, s.id));
    await client.insert(commissionAdjustments).values({
      snapshotId: s.id,
      amount: (-num(s.amount)).toFixed(2),
      type: 'REVERSAL',
      reason: `Booking cancelled: ${reason}`,
      status: 'APPROVED',
      approvedById: actor.user.id,
      approvedAt: new Date(),
      createdById: actor.user.id,
    });
    if (s.personId) {
      await writeLedgerEntry(client, {
        personId: s.personId,
        snapshotId: s.id,
        bookingId,
        debit: num(s.amount),
        sourceType: 'REVERSAL',
        notes: `Reversal for ${reason}`,
        actorId: actor.user.id,
      });
    }
    reversed += 1;
  }
  return reversed;
}

/** Retire a rule without creating a new version. Historical snapshots stay intact. */
export async function archiveCommissionRule(actor: Actor, id: string): Promise<CommissionRule> {
  const existing = await db.query.commissionRules.findFirst({ where: eq(commissionRules.id, id) });
  if (!existing) throw new ApiError(404, 'Commission rule not found');
  if (!canModifyCommissionRule(actor, existing)) {
    throw new ApiError(403, 'You can only change your own commission rules');
  }
  if (!existing.isActive) return existing;

  const now = new Date();
  const [updated] = await db
    .update(commissionRules)
    .set({ isActive: false, effectiveTo: now, updatedAt: now })
    .where(eq(commissionRules.id, id))
    .returning();
  await writeAudit({ actor, action: 'UPDATE', entity: 'commission-rule', entityId: id, oldValue: existing, newValue: updated, meta: { archived: true } });
  return updated;
}

/** Ledger statement. ADMIN sees all; TEAM_LEADER only their own rows. */
export async function listCommissionLedger(actor: Actor, personId?: string) {
  const conds: any[] = [];
  if (actor.user.role !== 'ADMIN') {
    conds.push(eq(commissionLedger.personId, actor.user.id));
  } else if (personId) {
    conds.push(eq(commissionLedger.personId, personId));
  }
  const rows = await db
    .select({
      id: commissionLedger.id,
      personId: commissionLedger.personId,
      personName: users.name,
      credit: commissionLedger.credit,
      debit: commissionLedger.debit,
      runningBalance: commissionLedger.runningBalance,
      sourceType: commissionLedger.sourceType,
      notes: commissionLedger.notes,
      createdAt: commissionLedger.createdAt,
    })
    .from(commissionLedger)
    .leftJoin(users, eq(users.id, commissionLedger.personId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(commissionLedger.createdAt))
    .limit(200);
  return { items: rows };
}

/** Approve or reject a single calculated commission. Requires `commissions.approve`. */
export async function updateCommissionSnapshotStatus(actor: Actor, id: string, action: string): Promise<CommissionSnapshot> {
  const snap = await db.query.commissionSnapshots.findFirst({ where: eq(commissionSnapshots.id, id) });
  if (!snap) throw new ApiError(404, 'Commission snapshot not found');

  if (action === 'approve') {
    if (!['PENDING', 'PAYABLE'].includes(snap.status)) {
      throw new ApiError(422, `Cannot approve a ${snap.status} commission`);
    }
    const [updated] = await db
      .update(commissionSnapshots)
      .set({ status: 'APPROVED', updatedAt: new Date() })
      .where(eq(commissionSnapshots.id, id))
      .returning();
    await writeAudit({ actor, action: 'UPDATE', entity: 'commission-snapshot', entityId: id, oldValue: { status: snap.status }, newValue: { status: 'APPROVED' } });
    return updated;
  }

  if (action === 'reject') {
    if (!['PENDING', 'PAYABLE', 'APPROVED'].includes(snap.status)) {
      throw new ApiError(422, `Cannot reject a ${snap.status} commission`);
    }
    const now = new Date();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(commissionSnapshots)
        .set({ status: 'REVERSED', updatedAt: now })
        .where(eq(commissionSnapshots.id, id))
        .returning();
      await tx.insert(commissionAdjustments).values({
        snapshotId: id,
        amount: (-num(snap.amount)).toFixed(2),
        type: 'REVERSAL',
        reason: 'Commission rejected',
        status: 'APPROVED',
        approvedById: actor.user.id,
        approvedAt: now,
        createdById: actor.user.id,
      });
      if (snap.personId) {
        await writeLedgerEntry(tx, {
          personId: snap.personId,
          snapshotId: id,
          bookingId: snap.bookingId,
          debit: num(snap.amount),
          sourceType: 'REVERSAL',
          notes: 'Commission rejected',
          actorId: actor.user.id,
        });
      }
      return row;
    });
    await writeAudit({ actor, action: 'UPDATE', entity: 'commission-snapshot', entityId: id, oldValue: { status: snap.status }, newValue: { status: 'REVERSED' } });
    return updated;
  }

  throw new ApiError(422, 'Unknown action (approve|reject)');
}

/** Add a signed adjustment/deduction to a calculated commission. */
export async function createCommissionAdjustment(actor: Actor, rawData: unknown) {
  const data = adjustmentCreateSchema.parse(rawData);
  const snap = await db.query.commissionSnapshots.findFirst({ where: eq(commissionSnapshots.id, data.snapshotId) });
  if (!snap) throw new ApiError(404, 'Commission snapshot not found');
  if (snap.status === 'REVERSED') throw new ApiError(422, 'Cannot adjust a reversed commission');

  const amount = num(data.amount);
  if (amount === 0) throw new ApiError(422, 'Adjustment amount cannot be zero');
  const now = new Date();

  const created = await db.transaction(async (tx) => {
    const [adj] = await tx
      .insert(commissionAdjustments)
      .values({
        snapshotId: snap.id,
        amount: amount.toFixed(2),
        type: data.type,
        reason: data.reason,
        status: 'APPROVED',
        approvedById: actor.user.id,
        approvedAt: now,
        createdById: actor.user.id,
      })
      .returning();
    await tx.update(commissionSnapshots).set({ status: 'ADJUSTED', updatedAt: now }).where(eq(commissionSnapshots.id, snap.id));
    if (snap.personId) {
      await writeLedgerEntry(tx, {
        personId: snap.personId,
        snapshotId: snap.id,
        bookingId: snap.bookingId,
        credit: amount > 0 ? amount : 0,
        debit: amount < 0 ? -amount : 0,
        sourceType: 'ADJUSTMENT',
        notes: `${data.type}: ${data.reason}`,
        actorId: actor.user.id,
      });
    }
    return adj;
  });

  await writeAudit({ actor, action: 'UPDATE', entity: 'commission-snapshot', entityId: snap.id, newValue: { adjustment: data } });
  return created;
}

export async function getPersonCommissionSummary(personId: string) {
  const snaps = await db.query.commissionSnapshots.findMany({ where: eq(commissionSnapshots.personId, personId) });
  const total = snaps.reduce((s, x) => s + num(x.amount), 0);
  const byStatus = (st: string[]) => st.reduce((s, stt) => s + snaps.filter((x) => x.status === stt).reduce((ss, x) => ss + num(x.amount), 0), 0);
  return {
    total,
    pending: byStatus(['PENDING']),
    payable: byStatus(['PAYABLE']),
    approved: byStatus(['APPROVED']),
    paid: byStatus(['PAID']),
    reversed: byStatus(['REVERSED']),
    count: snaps.length,
  };
}

export async function getCommissionDashboard() {
  const snaps = await db.query.commissionSnapshots.findMany({});
  const total = snaps.reduce((s, x) => s + num(x.amount), 0);
  const g = (st: string) => snaps.filter((x) => x.status === st).reduce((s, x) => s + num(x.amount), 0);
  const balance = await db.query.commissionLedger.findMany({});

  return {
    grossCommission: Math.round(total * 100) / 100,
    pending: Math.round(g('PENDING') * 100) / 100,
    payable: Math.round(g('PAYABLE') * 100) / 100,
    approved: Math.round(g('APPROVED') * 100) / 100,
    paid: Math.round(g('PAID') * 100) / 100,
    reversed: Math.round(g('REVERSED') * 100) / 100,
    outstandingBalance: Math.round(balance.reduce((s, x) => s + num(x.runningBalance), 0) * 100) / 100,
    snapshotCount: snaps.length,
  };
}

/** A snapshot as listed, with the booking it belongs to. */
export type CommissionSnapshotWithBooking = CommissionSnapshot & {
  booking?: { id: string; bookingNo: string; saleValue: string | null } | null;
};

/**
 * List commission snapshots with filters and pagination.
 * ADMIN sees all; TEAM_LEADER sees only their own snapshots.
 */
export async function listCommissionSnapshots(
  actor: Actor,
  filters: { status?: string; personId?: string; bookingId?: string; page?: number; pageSize?: number } = {},
): Promise<{ items: CommissionSnapshotWithBooking[]; total: number }> {
  const conds: any[] = [];
  if (actor.user.role !== 'ADMIN') {
    conds.push(eq(commissionSnapshots.personId, actor.user.id));
  }
  if (filters.status) conds.push(eq(commissionSnapshots.status, filters.status));
  if (filters.personId) conds.push(eq(commissionSnapshots.personId, filters.personId));
  if (filters.bookingId) conds.push(eq(commissionSnapshots.bookingId, filters.bookingId));
  const where = conds.length ? and(...conds) : undefined;
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 50;

  const [items, [{ count }]] = await Promise.all([
    db.query.commissionSnapshots.findMany({
      where,
      orderBy: [desc(commissionSnapshots.createdAt)],
      limit: pageSize,
      offset: (page - 1) * pageSize,
      with: {
        booking: { columns: { id: true, bookingNo: true, saleValue: true } },
      },
    }),
    db.select({ count: sql<number>`count(*)::int` }).from(commissionSnapshots).where(where ?? sql`true`),
  ]);

  return { items: items as unknown as CommissionSnapshotWithBooking[], total: count };
}

const numV = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return isNaN(Number(n)) ? 0 : Number(n);
};

export { numV as num, commissionSnapshots, commissionAdjustments, commissionLedger };