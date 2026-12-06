import { withApi } from '@/lib/handlers';
import { buildBookingEmailPreview } from '@/lib/services/bookings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Preview the "Send Email to Admin" notification for a not-yet-created booking.
 * Writes nothing; the ADMIN recipient comes from the database and the
 * TEAM_LEADER identity is loaded from the authenticated user's row.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = await readJson(req);
  const preview = await buildBookingEmailPreview(actor, body);
  return { preview, ok: true };
});