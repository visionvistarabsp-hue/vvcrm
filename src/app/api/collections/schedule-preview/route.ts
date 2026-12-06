import { withApi } from '@/lib/handlers';
import { buildScheduleEmailPreview } from '@/lib/services/collections';
import { requirePermission, readJson } from '@/lib/api';
import { milestonePlanSchema } from '@/lib/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Preview the "Send Email to Admin" notification for a payment schedule.
 * Writes nothing; the ADMIN recipient comes from the database and the
 * sender identity is loaded from the authenticated user's row.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'bookings.manage');
  const { bookingId, milestones } = milestonePlanSchema.parse(await readJson(req));
  const preview = await buildScheduleEmailPreview(actor, bookingId, milestones);
  return { preview, ok: true };
});