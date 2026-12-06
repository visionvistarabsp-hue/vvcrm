import { withApi, param } from '@/lib/handlers';
import { sendPaymentEmail } from '@/lib/services/bookings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Create the payment (idempotent via requestKey) and immediately email the
 * ADMIN notification. A client-supplied `requestKey` makes the whole
 * operation idempotent: a retried request returns the same payment and
 * re-uses the queued email job instead of creating a duplicate.
 */
export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = (await readJson(req)) as { requestKey?: unknown; payment?: unknown };
  const requestKey = typeof body.requestKey === 'string' ? body.requestKey : undefined;
  if (!requestKey) {
    return { status: 422, error: { message: 'A requestKey is required' } } as const;
  }
  const result = await sendPaymentEmail(actor, await param(ctx, 'id'), requestKey, body.payment ?? body);
  return { ...result, ok: result.status === 'SENT' };
});