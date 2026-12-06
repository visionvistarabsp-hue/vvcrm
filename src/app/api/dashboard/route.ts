import { withApi } from '@/lib/handlers';
import { getDashboard } from '@/lib/services/analytics';
import { requirePermission } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'reports.view');
  const sp = req.nextUrl.searchParams;
  return await getDashboard(actor, {
    projectId: sp.get('projectId') ?? undefined,
    from: sp.get('from') ?? undefined,
    to: sp.get('to') ?? undefined,
  });
});