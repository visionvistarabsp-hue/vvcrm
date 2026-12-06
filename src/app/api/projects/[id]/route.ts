import { withApi, param } from '@/lib/handlers';
import { getProject, updateProject, deleteProject, createPlotInventory, createTower } from '@/lib/services/projects';
import { requirePermission } from '@/lib/api';
import { readJson } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, _req, ctx) => {
  requirePermission(actor.user, 'projects.manage');
  const project = await getProject(actor, await param(ctx, 'id'));
  return project ?? { status: 404, error: { message: 'Project not found' } };
});

export const PATCH = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'projects.manage');
  const body = await readJson(req);
  const project = await updateProject(actor, await param(ctx, 'id'), body);
  return { project, ok: true };
});

export const DELETE = withApi(async (actor, _req, ctx) => {
  requirePermission(actor.user, 'projects.manage');
  await deleteProject(actor, await param(ctx, 'id'));
});

// Add tower inventory or plot inventory within a project.
export const PUT = withApi(async (actor, req, ctx) => {
  requirePermission(actor.user, 'projects.manage');
  const body: any = await readJson(req);
  const projectId = await param(ctx, 'id');
  if ('plotCount' in body) {
    const result = await createPlotInventory(actor, projectId, { plotCount: body.plotCount });
    return { ...result, ok: true };
  }
  const tower = await createTower(actor, { projectId, name: body.name, floors: body.floors, unitsPerFloor: body.unitsPerFloor });
  return { tower, ok: true };
});