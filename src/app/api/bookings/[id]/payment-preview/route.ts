import { withApi, param } from '@/lib/handlers';
import { buildPaymentEmailPreview } from '@/lib/services/bookings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Preview the "Send Email to Admin" notification for a payment.
 * Writes nothing; the ADMIN recipient comes from the database and the
 * sender identity is loaded from the authenticated user's row.
 */
export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = await readJson(req);
  const preview = await buildPaymentEmailPreview(actor, await param(ctx, 'id'), body);
  return { preview, ok: true };
});