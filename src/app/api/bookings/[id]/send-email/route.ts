import { withApi, param } from '@/lib/handlers';
import { sendBookingEmail } from '@/lib/services/bookings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Retry the ADMIN notification email for an existing booking.
 *
 * The job is enqueued with the opportunistic drain disabled and then drained
 * explicitly, so the response reflects a real delivery outcome (SENT / FAILED)
 * rather than only "enqueued".
 */
export const POST = withApi(async (actor, _req, ctx) => {
  requirePermission(actor.user, 'bookings.manage');
  const result = await sendBookingEmail(actor, await param(ctx, 'id'));
  return { ...result, ok: result.status === 'SENT' };
});