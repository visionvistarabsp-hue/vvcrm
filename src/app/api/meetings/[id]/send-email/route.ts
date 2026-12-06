import { withApi, param } from '@/lib/handlers';
import { sendMeetingEmail } from '@/lib/services/meetings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Retry the ADMIN notification email for an existing meeting.
 *
 * The job is enqueued with the opportunistic drain disabled and then drained
 * explicitly, so the response reflects a real delivery outcome (SENT / FAILED)
 * rather than only "enqueued".
 */
export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'meetings.manage');
  const body = (await readJson(req).catch(() => ({}))) as { notifyUserId?: unknown };
  const notifyUserId = typeof body.notifyUserId === 'string' ? body.notifyUserId : undefined;
  const result = await sendMeetingEmail(actor, await param(ctx, 'id'), { notifyUserId });
  return { ...result, ok: result.status === 'SENT' };
});