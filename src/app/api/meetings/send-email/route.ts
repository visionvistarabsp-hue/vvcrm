import { withApi } from '@/lib/handlers';
import { createMeetingForEmail, sendMeetingEmail } from '@/lib/services/meetings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Create the meeting and immediately email the ADMIN notification.
 *
 * A client-supplied `requestKey` makes the whole operation idempotent: a retried
 * request (for example after a lost response) returns the same meeting and
 * re-uses the queued email job instead of creating a duplicate.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'meetings.manage');
  const body = (await readJson(req)) as { requestKey?: unknown; meeting?: unknown };
  const requestKey = typeof body.requestKey === 'string' ? body.requestKey : undefined;
  const meeting = await createMeetingForEmail(actor, body.meeting ?? body, requestKey);
  const email = await sendMeetingEmail(actor, meeting.id);
  return { meeting, email, ok: email.status === 'SENT' };
});