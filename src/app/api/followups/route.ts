import { withApi } from '@/lib/handlers';
import { listFollowups, createFollowup } from '@/lib/services/followups';
import { requirePermission, pagination } from '@/lib/api';
import { readJson } from '@/lib/api';
import { ApiError } from '@/lib/api';
import type { FollowupView } from '@/lib/services/followups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'followups.manage');
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pagination(sp);
  const requestedView = sp.get('view') ?? 'today';
  let view: FollowupView;
  switch (requestedView) {
    case 'completed':
    case 'done':
      view = 'done';
      break;
    case 'missed':
    case 'overdue':
      view = 'overdue';
      break;
    case 'today':
    case 'upcoming':
    case 'all':
      view = requestedView;
      break;
    default:
      throw new ApiError(422, 'Invalid follow-up view');
  }
  const result = await listFollowups(actor, {
    view,
    assignedTo: sp.get('assignedTo') ?? undefined,
    leadId: sp.get('leadId') ?? undefined,
    customerId: sp.get('customerId') ?? undefined,
    page,
    pageSize,
  });
  return { ...result, page, pageSize, view: requestedView };
});

export const POST = withApi(async (actor, req) => {
  requirePermission(actor.user, 'followups.manage');
  const body = await readJson(req);
  const followup = await createFollowup(actor, body);
  return { followup, ok: true };
});