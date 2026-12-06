import { withApi, param } from '@/lib/handlers';
import { updateCommissionSnapshotStatus } from '@/lib/services/commissions';
import { requirePermission } from '@/lib/api';
import { readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'commissions.approve');
  const body: any = await readJson(req);
  const snapshot = await updateCommissionSnapshotStatus(actor, await param(ctx, 'id'), body?.action);
  return { snapshot, ok: true };
});
