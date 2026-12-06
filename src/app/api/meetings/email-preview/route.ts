import { withApi } from '@/lib/handlers';
import { buildMeetingEmailPreview } from '@/lib/services/meetings';
import { requirePermission, readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Preview the "Send Email to Admin" notification for a not-yet-created meeting.
 * Writes nothing; the ADMIN recipient is read from the database and the
 * subject/body come from the same renderers the real send uses.
 */
export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'meetings.manage');
  const body = await readJson(req);
  const preview = await buildMeetingEmailPreview(actor, body);
  return { preview, ok: true };
});