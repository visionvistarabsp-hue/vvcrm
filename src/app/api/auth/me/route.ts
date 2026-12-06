import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withApi } from '@/lib/handlers';
import { ApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { CRM_THEME_IDS, DEFAULT_CRM_THEME, isCrmThemeId, type CrmThemeId } from '@/lib/crm-themes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const preferencesSchema = z.object({
  // Whitelisted field only: this endpoint writes to the signed-in user's own
  // row, so a PATCH body must never become a generic user update surface.
  newLeadAlertsEnabled: z.boolean().optional(),
  theme: z.enum(CRM_THEME_IDS).optional(),
});

export const GET = withApi(async (actor) => {
  const row = await db.query.users
    .findFirst({ where: eq(users.id, actor.user.id), columns: { newLeadAlertsEnabled: true, theme: true } })
    .catch(() => null);
  // A null row is a user the session table knows but the users table does not
  // (possible mid-provision). Default to on rather than 500, matching the
  // column default, so the settings page still renders.
  return {
    user: actor.user,
    newLeadAlertsEnabled: row?.newLeadAlertsEnabled ?? true,
    theme: isCrmThemeId(row?.theme) ? row.theme : DEFAULT_CRM_THEME,
  };
});

export const PATCH = withApi(async (actor, req) => {
  const body = preferencesSchema.parse(await req.json());
  if (body.newLeadAlertsEnabled === undefined && body.theme === undefined) {
    throw new ApiError(422, 'No supported preference supplied');
  }

  const updates: {
    newLeadAlertsEnabled?: boolean;
    theme?: CrmThemeId;
    updatedAt: Date;
  } = { updatedAt: new Date() };
  if (body.newLeadAlertsEnabled !== undefined) updates.newLeadAlertsEnabled = body.newLeadAlertsEnabled;
  if (body.theme !== undefined) updates.theme = body.theme;

  await db
    .update(users)
    .set(updates)
    .where(eq(users.id, actor.user.id));

  return body;
});
