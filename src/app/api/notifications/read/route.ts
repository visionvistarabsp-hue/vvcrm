import { withApi } from '@/lib/handlers';
import { db } from '@/lib/db';
import { notifications } from '@/lib/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { ApiError } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Mark notifications as read for the authenticated user only.
 *
 * The client sends either `{ id }` for one notification or `{ all: true }` for
 * everything. Read state is always scoped to `actor.user.id`, so one user can
 * never clear another user's notifications.
 */
export const POST = withApi(async (actor, req) => {
  let body: { id?: unknown; all?: unknown } = {};
  try {
    body = (await req.json()) as { id?: unknown; all?: unknown };
  } catch {
    body = {};
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const markAll = body.all === true || id === 'all';

  if (markAll) {
    const updated = await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, actor.user.id), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return { ok: true, all: true, updated: updated.length };
  }

  if (!id) throw new ApiError(400, 'A notification id is required');
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, actor.user.id), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  return { ok: true, id, updated: updated.length };
});