import { withApi, param } from '@/lib/handlers';
import { listProjectEntries, createProjectEntry, type ProjectEntry } from '@/lib/services/projects';
import { requirePermission } from '@/lib/api';
import { readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'projectEntries.view');
  const projectId = await param(ctx, 'id');
  const entries = await listProjectEntries(actor, projectId);
  return { entries };
});

export const POST = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'projectEntries.manage');
  const projectId = await param(ctx, 'id');
  const body = await readJson(req);
  const entry = await createProjectEntry(actor, projectId, body);
  return { entry, ok: true };
});