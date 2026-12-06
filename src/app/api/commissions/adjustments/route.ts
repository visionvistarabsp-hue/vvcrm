import { withApi } from '@/lib/handlers';
import { createCommissionAdjustment } from '@/lib/services/commissions';
import { requirePermission } from '@/lib/api';
import { readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'commissions.approve');
  const adjustment = await createCommissionAdjustment(actor, await readJson(req));
  return { adjustment, ok: true };
});
