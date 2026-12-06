import { withApi, param } from '@/lib/handlers';
import { getBooking, updateBooking, createPayment } from '@/lib/services/bookings';
import { readJson, requirePermission } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, _req, ctx) => {
  const booking = await getBooking(actor, await param(ctx, 'id'));
  return booking ?? { status: 404, error: { message: 'Booking not found' } };
});

export const PATCH = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'bookings.manage');
  const body = await readJson(req);
  const booking = await updateBooking(actor, await param(ctx, 'id'), body);
  return booking ?? { status: 404, error: { message: 'Booking not found' } };
});

export const POST = withApi(async (actor, req, ctx) => {
  // Recording a payment is part of managing a booking. TEAM_LEADER has
  // bookings.manage and requireUserInScope in the service still scopes them
  // to their own bookings, so this does not grant unrestricted access.
  requirePermission(actor.user, 'bookings.manage');
  const body = await readJson(req);
  const payment = await createPayment(actor, await param(ctx, 'id'), body);
  return { payment, ok: true };
});