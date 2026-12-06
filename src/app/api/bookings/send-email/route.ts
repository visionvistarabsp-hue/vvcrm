import { withApi } from '@/lib/handlers';
import { createBookingForEmail, sendBookingEmail } from '@/lib/services/bookings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Create the booking and immediately email the ADMIN notification.
 *
 * A client-supplied `requestKey` makes the whole operation idempotent: a retried
 * request (for example after a lost response) returns the same booking and
 * re-uses the queued email job instead of creating a duplicate.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = (await readJson(req)) as { requestKey?: unknown; booking?: unknown };
  const requestKey = typeof body.requestKey === 'string' ? body.requestKey : undefined;
  const booking = await createBookingForEmail(actor, body.booking ?? body, requestKey);
  const email = await sendBookingEmail(actor, booking.id);
  return { booking, email, ok: email.status === 'SENT' };
});