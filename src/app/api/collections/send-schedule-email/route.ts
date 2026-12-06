import { withApi } from '@/lib/handlers';
import { sendScheduleEmail } from '@/lib/services/collections';
import { requirePermission, readJson } from '@/lib/api';
import { milestonePlanSchema } from '@/lib/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Save the schedule (idempotent via requestKey) and immediately email the
 * ADMIN notification. A client-supplied `requestKey` makes the whole
 * operation idempotent: a retried request returns the same schedule and
 * re-uses the queued email job instead of creating a duplicate.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = await readJson(req) as { requestKey?: unknown; bookingId?: unknown; milestones?: unknown };
  const requestKey = typeof body.requestKey === 'string' ? body.requestKey : undefined;
  if (!requestKey) {
    return { status: 422, error: { message: 'A requestKey is required' } } as const;
  }
  const { bookingId, milestones } = milestonePlanSchema.parse(body);
  const result = await sendScheduleEmail(actor, bookingId, requestKey, milestones);
  return { ...result, ok: result.status === 'SENT' };
});