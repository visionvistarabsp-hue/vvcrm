import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const returning = vi.fn();
  const values = vi.fn(() => ({ returning }));
  const insert = vi.fn(() => ({ values }));
  const updatedReturning = vi.fn();
  const where = vi.fn(() => ({ returning: updatedReturning }));
  const set = vi.fn(() => ({ where }));
  const update = vi.fn(() => ({ set }));
  const deleteWhere = vi.fn();
  const deleteProject = vi.fn(() => ({ where: deleteWhere }));
  return {
    returning,
    values,
    insert,
    updatedReturning,
    set,
    update,
    deleteWhere,
    deleteProject,
    nextNumber: vi.fn(),
    writeAudit: vi.fn(async () => undefined),
  };
});

vi.mock('@/lib/db', () => ({
  db: {
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteProject,
    query: { projects: { findFirst: vi.fn(async () => null) } },
  },
}));

vi.mock('@/lib/services/counters', () => ({ nextNumber: mocks.nextNumber }));
vi.mock('@/lib/audit', () => ({ writeAudit: mocks.writeAudit }));

import { createProject, deleteProject, updateProject } from '@/lib/services/projects';
import { projectUpdateSchema } from '@/lib/validators';

const actor = {
  user: { id: 'admin-1', role: 'ADMIN', isSuperAdmin: true },
  ip: null,
  userAgent: null,
  path: '/',
  method: 'POST',
} as any;

describe('createProject code', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.nextNumber.mockResolvedValue('PRJ-0007');
    mocks.returning.mockResolvedValue([{ id: 'project-7', code: 'PRJ-0007', name: 'Skyline Heights' }]);
    mocks.deleteWhere.mockResolvedValue(undefined);
  });

  it('generates a code when the payload omits one', async () => {
    await createProject(actor, {
      name: 'Skyline Heights',
      status: 'ACTIVE',
      location: 'Andheri West',
      projectType: 'APARTMENT',
    });

    expect(mocks.nextNumber).toHaveBeenCalledWith('project', 'PRJ', 4);
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ code: 'PRJ-0007', projectType: 'APARTMENT' }));
  });

  it('keeps an explicit code', async () => {
    mocks.returning.mockResolvedValue([{ id: 'project-8', code: 'CUSTOM-1', name: 'Custom' }]);

    await createProject(actor, {
      code: 'custom-1',
      name: 'Custom',
      status: 'ACTIVE',
      location: 'Whitefield',
    });

    expect(mocks.nextNumber).not.toHaveBeenCalled();
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ code: 'CUSTOM-1' }));
  });

  it('persists project type changes', async () => {
    mocks.updatedReturning.mockResolvedValue([{ id: 'project-7', projectType: 'PLOT' }]);

    await updateProject(actor, 'project-7', { projectType: 'PLOT' });

    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({ projectType: 'PLOT' }));
  });

  it('accepts empty city and state when changing project type', () => {
    expect(projectUpdateSchema.parse({ projectType: 'PLOT', city: null, state: null })).toEqual({
      projectType: 'PLOT',
      city: '',
      state: '',
    });
  });

  it('returns a conflict when linked records prevent project deletion', async () => {
    mocks.deleteWhere.mockRejectedValue({ code: '23503' });

    await expect(deleteProject(actor, 'project-7')).rejects.toMatchObject({
      status: 409,
      code: 'PROJECT_IN_USE',
    });
  });
});
