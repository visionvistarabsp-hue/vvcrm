import { withApi } from '@/lib/handlers';
import { listCommissionLedger } from '@/lib/services/commissions';
import { requirePermission } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'commissions.manage');
  const personId = req.nextUrl.searchParams.get('personId') ?? undefined;
  return await listCommissionLedger(actor, personId);
});
