import { withApi } from '@/lib/handlers';
import { listCommissionSnapshots } from '@/lib/services/commissions';
import { requirePermission } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * List commission snapshots (calculated commissions) with optional filters.
 * ADMIN sees all; TEAM_LEADER sees only their own snapshots.
 */
export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'commissions.manage');
  const sp = req.nextUrl.searchParams;
  const snapshots = await listCommissionSnapshots(actor, {
    status: sp.get('status') ?? undefined,
    personId: sp.get('personId') ?? undefined,
    bookingId: sp.get('bookingId') ?? undefined,
    page: Math.max(1, parseInt(sp.get('page') ?? '1', 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(sp.get('pageSize') ?? '50', 10) || 50)),
  });
  return snapshots;
});