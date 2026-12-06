import { withApi } from '@/lib/handlers';
import { requirePermission } from '@/lib/api';
import { listAssignableUsersForPicker } from '@/lib/services/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor) => {
  requirePermission(actor.user, 'users.view');
  const items = await listAssignableUsersForPicker(actor.user);
  return { items };
});
