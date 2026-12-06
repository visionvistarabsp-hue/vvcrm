import { withApi } from '@/lib/handlers';
import { getFinancialSummary } from '@/lib/services/payouts';
import { requirePermission } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Per-booking financial view that separates client receipts (payments) from
 * company payouts (commission payouts). Shows sale value, received, receivable,
 * installment schedule, commission owed, paid out, and remaining payout balance.
 */
export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'payouts.manage');
  const sp = req.nextUrl.searchParams;
  const summary = await getFinancialSummary(actor, {
    bookingId: sp.get('bookingId') ?? undefined,
    projectId: sp.get('projectId') ?? undefined,
    personId: sp.get('personId') ?? undefined,
    page: Math.max(1, parseInt(sp.get('page') ?? '1', 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(sp.get('pageSize') ?? '20', 10) || 20)),
  });
  return summary;
});