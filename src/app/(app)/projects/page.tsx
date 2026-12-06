'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView, fetcher } from '@/lib/fetcher';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Menu,
  Pagination,
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  Table,
  Textarea,
  cn,
} from '@/components/ui';
import {
  Building2,
  Calendar,
  Check,
  Clock,
  Download,
  Edit2,
  Home,
  Mail,
  Phone,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { PROJECT_STATUS, PROPERTY_TYPES } from '@/lib/constants';
import { whatsappHref } from '@/lib/leadUi';

type Project = {
  id: string;
  code?: string;
  name: string;
  status: string;
  location?: string | null;
  projectType?: string | null;
  city?: string | null;
  state?: string | null;
  reraNo?: string | null;
  description?: string | null;
  amenities?: string[] | null;
  minSizeSqft?: string | null;
  maxSizeSqft?: string | null;
  minPrice?: string | null;
  maxPrice?: string | null;
  priceRangeMin?: string | null;
  priceRangeMax?: string | null;
  salespersonId?: string | null;
  salespersonName?: string | null;
  canEdit?: boolean;
  towerCount?: number;
  unitStats?: {
    total: number;
    available: number;
    booked: number;
    held: number;
    inventoryValue: string;
  };
};

type UserOption = { id: string; name: string; role: string };
type UnitOption = { id: string; unitNo: string; status: string; price?: string | null; areaSqft?: string | null };

type Toast = { id: string; type: 'success' | 'error'; message: string; ts: number };

function useToast() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = (type: 'success' | 'error', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((prev) => [...prev, { id, type, message, ts: Date.now() }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5000);
  };
  return { toasts, success: (m: string) => show('success', m), error: (m: string) => show('error', m) };
}

function Toast({ toast }: { toast: Toast }) {
  return (
    <div
      className={`
        fixed top-4 right-4 z-50 flex w-80 flex-col items-end gap-2
        animate-pop-in
        rounded border border-outline-variant bg-surface p-4 shadow-pop
      `}
    >
      <div className="flex items-start gap-3 rounded border bg-surface-container p-3 text-body-sm">
        {toast.type === 'success' ? (
          <span className="shrink-0 rounded bg-green-100 p-1 text-green-800">
            <Check size={14} />
          </span>
        ) : (
          <span className="shrink-0 rounded bg-red-100 p-1 text-red-800">
            <X size={14} />
          </span>
        )}
        <p className="min-w-0 flex-1 text-ink">{toast.message}</p>
        <button
          type="button"
          className="btn-ghost !p-1 !ml-2"
          onClick={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).closest('.animate-pop-in')?.remove();
          }}
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

function ToastContainer({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed top-0 right-0 z-50 p-4 flex flex-col gap-2">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}

// ---------------- Formatters ----------------

function formatInr(v: string | null | undefined): string {
  if (!v) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  return `₹${n.toLocaleString('en-IN')}`;
}

function formatSqft(v: string | null | undefined): string {
  if (!v) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  return `${n.toLocaleString('en-IN')} sq ft`;
}

function statusTone(status: string): 'blue' | 'green' | 'amber' | 'gray' | 'red' {
  const s = status.toUpperCase();
  if (s === 'ACTIVE') return 'green';
  if (s === 'ON_HOLD') return 'amber';
  if (s === 'COMPLETED') return 'blue';
  if (s === 'DRAFT') return 'gray';
  return 'red';
}

// ---------------- Create Project Dialog ----------------

type CreateProjectDialogProps = {
  open: boolean;
  users: UserOption[];
  onClose: () => void;
  onDone: () => void | Promise<void>;
};

function CreateProjectDialog({ open, users, onClose, onDone }: CreateProjectDialogProps) {
  const [form, setForm] = useState({
    name: '',
    status: 'ACTIVE',
    projectType: 'APARTMENT',
    location: '',
    city: '',
    state: '',
    reraNo: '',
    description: '',
    amenities: '',
    priceRangeMin: '',
    priceRangeMax: '',
    minSizeSqft: '',
    maxSizeSqft: '',
    salespersonId: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const amenities = form.amenities.split(',').map((a) => a.trim()).filter(Boolean);
      await fetcher('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          status: form.status,
          projectType: form.projectType,
          location: form.location.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          reraNo: form.reraNo.trim() || null,
          description: form.description.trim() || null,
          amenities,
          priceRangeMin: form.priceRangeMin.trim() === '' ? null : Number(form.priceRangeMin),
          priceRangeMax: form.priceRangeMax.trim() === '' ? null : Number(form.priceRangeMax),
          minSizeSqft: form.minSizeSqft.trim() === '' ? null : Number(form.minSizeSqft),
          maxSizeSqft: form.maxSizeSqft.trim() === '' ? null : Number(form.maxSizeSqft),
          salespersonId: form.salespersonId || null,
        }),
      });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="New project"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={saving}>Create project</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Project name">
          <Input value={form.name} onChange={set('name')} placeholder="e.g. Skyline Heights" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status">
            <Select value={form.status} onChange={set('status')}>
              {PROJECT_STATUS.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
          <Field label="Project type">
            <Select value={form.projectType} onChange={set('projectType')}>
              {PROPERTY_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
          <Field label="Salesperson">
            <Select value={form.salespersonId} onChange={set('salespersonId')}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.replace(/_/g, ' ')})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Location">
            <Input value={form.location} onChange={set('location')} placeholder="Area, building" />
          </Field>
          <Field label="City">
            <Input value={form.city} onChange={set('city')} placeholder="City" />
          </Field>
          <Field label="State">
            <Input value={form.state} onChange={set('state')} placeholder="State" />
          </Field>
          <Field label="RERA No.">
            <Input value={form.reraNo} onChange={set('reraNo')} placeholder="Optional" />
          </Field>
        </div>
        <Field label="Description">
          <Textarea value={form.description} onChange={set('description')} rows={2} placeholder="Project description…" />
        </Field>
        <Field label="Amenities" hint="Comma-separated, e.g. Pool, Gym, Security, Parking">
          <Textarea value={form.amenities} onChange={set('amenities')} rows={2} placeholder="Pool, Gym, 24x7 Security" />
        </Field>
        <div className="border-t border-clay-deep pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Price range (₹)</p>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Min price">
              <Input type="number" min={0} step={1} value={form.priceRangeMin} onChange={set('priceRangeMin')} placeholder="e.g. 4500000" />
            </Field>
            <Field label="Max price">
              <Input type="number" min={0} step={1} value={form.priceRangeMax} onChange={set('priceRangeMax')} placeholder="e.g. 5500000" />
            </Field>
          </div>
        </div>
        <div className="border-t border-clay-deep pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Size range (sq ft)</p>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Min size">
              <Input type="number" min={0} step="0.01" value={form.minSizeSqft} onChange={set('minSizeSqft')} placeholder="e.g. 800" />
            </Field>
            <Field label="Max size">
              <Input type="number" min={0} step="0.01" value={form.maxSizeSqft} onChange={set('maxSizeSqft')} placeholder="e.g. 2000" />
            </Field>
          </div>
        </div>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Edit Project Dialog ----------------

type EditProjectDialogProps = {
  open: boolean;
  project: Project;
  users: UserOption[];
  onClose: () => void;
  onDone: () => void | Promise<void>;
};

function EditProjectDialog({ open, project, users, onClose, onDone }: EditProjectDialogProps) {
  const [form, setForm] = useState({
    name: project.name,
    status: project.status,
    projectType: project.projectType ?? 'APARTMENT',
    location: project.location ?? '',
    city: project.city ?? '',
    state: project.state ?? '',
    reraNo: project.reraNo ?? '',
    description: project.description ?? '',
    amenities: (project.amenities ?? []).join(', '),
    priceRangeMin: project.priceRangeMin ?? '',
    priceRangeMax: project.priceRangeMax ?? '',
    minSizeSqft: project.minSizeSqft ?? '',
    maxSizeSqft: project.maxSizeSqft ?? '',
    salespersonId: project.salespersonId ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const amenities = form.amenities.split(',').map((a) => a.trim()).filter(Boolean);
      await fetcher(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          status: form.status,
          projectType: form.projectType,
          location: form.location.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          reraNo: form.reraNo.trim() || null,
          description: form.description.trim() || null,
          amenities,
          priceRangeMin: form.priceRangeMin.trim() === '' ? null : Number(form.priceRangeMin),
          priceRangeMax: form.priceRangeMax.trim() === '' ? null : Number(form.priceRangeMax),
          minSizeSqft: form.minSizeSqft.trim() === '' ? null : Number(form.minSizeSqft),
          maxSizeSqft: form.maxSizeSqft.trim() === '' ? null : Number(form.maxSizeSqft),
          salespersonId: form.salespersonId || null,
        }),
      });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={`Edit ${project.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={saving}>Save changes</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Project name">
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status">
            <Select value={form.status} onChange={set('status')}>
              {PROJECT_STATUS.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
          <Field label="Project type">
            <Select value={form.projectType} onChange={set('projectType')}>
              {PROPERTY_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
          <Field label="Salesperson">
            <Select value={form.salespersonId} onChange={set('salespersonId')}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.replace(/_/g, ' ')})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Location">
            <Input value={form.location} onChange={set('location')} />
          </Field>
          <Field label="City">
            <Input value={form.city} onChange={set('city')} />
          </Field>
          <Field label="State">
            <Input value={form.state} onChange={set('state')} />
          </Field>
          <Field label="RERA No.">
            <Input value={form.reraNo} onChange={set('reraNo')} />
          </Field>
        </div>
        <Field label="Description">
          <Textarea value={form.description} onChange={set('description')} rows={2} />
        </Field>
        <Field label="Amenities" hint="Comma-separated, e.g. Pool, Gym, Security, Parking">
          <Textarea value={form.amenities} onChange={set('amenities')} rows={2} />
        </Field>
        <div className="border-t border-clay-deep pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Price range (₹)</p>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Min price">
              <Input type="number" min={0} step={1} value={form.priceRangeMin} onChange={set('priceRangeMin')} />
            </Field>
            <Field label="Max price">
              <Input type="number" min={0} step={1} value={form.priceRangeMax} onChange={set('priceRangeMax')} />
            </Field>
          </div>
        </div>
        <div className="border-t border-clay-deep pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Size range (sq ft)</p>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Min size">
              <Input type="number" min={0} step="0.01" value={form.minSizeSqft} onChange={set('minSizeSqft')} />
            </Field>
            <Field label="Max size">
              <Input type="number" min={0} step="0.01" value={form.maxSizeSqft} onChange={set('maxSizeSqft')} />
            </Field>
          </div>
        </div>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Confirm Delete Dialog ----------------

type ConfirmDeleteDialogProps = {
  open: boolean;
  project: Project;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDeleteDialog({ open, project, onClose, onConfirm }: ConfirmDeleteDialogProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setDeleting(true);
    setError(null);
    try {
      await fetcher(`/api/projects/${project.id}`, { method: 'DELETE' });
    } catch (err) {
      setDeleting(false);
      setError((err as Error).message);
      return;
    }
    await onConfirm();
  };

  return (
    <Dialog
      open={open}
      title="Delete project"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={confirm} loading={deleting}>Delete</Button>
        </>
      }
    >
      <p className="text-body-sm text-ink-muted">
        Are you sure you want to delete <span className="font-medium text-ink">{project.name}</span> ({project.code ?? '—'})?
        This cannot be undone.
      </p>
      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </Dialog>
  );
}

// ---------------- Add Project Inventory Dialog ----------------

type AddInventoryDialogProps = {
  open: boolean;
  projectId: string;
  isPlot: boolean;
  onClose: () => void;
  onDone: () => void | Promise<void>;
};

function AddInventoryDialog({ open, projectId, isPlot, onClose, onDone }: AddInventoryDialogProps) {
  const [form, setForm] = useState({ name: '', floors: '1', unitsPerFloor: '1', plotCount: '1' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/projects/${projectId}`, {
        method: 'PUT',
        body: JSON.stringify(isPlot
          ? { plotCount: Number(form.plotCount) }
          : {
              name: form.name.trim(),
              floors: Number(form.floors),
              unitsPerFloor: Number(form.unitsPerFloor),
            }),
      });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={isPlot ? 'Add plots' : 'Add tower'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={saving}>{isPlot ? 'Create plots' : 'Create tower'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {isPlot ? (
          <Field label="Number of plots">
            <Input type="number" min={1} max={4000} value={form.plotCount} onChange={set('plotCount')} required />
          </Field>
        ) : (
          <>
            <Field label="Tower name">
              <Input value={form.name} onChange={set('name')} placeholder="e.g. Tower A" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Floors">
                <Input type="number" min={1} value={form.floors} onChange={set('floors')} required />
              </Field>
              <Field label="Units per floor">
                <Input type="number" min={1} value={form.unitsPerFloor} onChange={set('unitsPerFloor')} required />
              </Field>
            </div>
          </>
        )}
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Main Page ----------------

export default function ProjectsPage() {
  const { toasts, success, error: showError } = useToast();
  const [params, setParams] = useState({
    page: 1,
    pageSize: 50,
    search: '',
    status: '',
    projectType: '',
    city: '',
    state: '',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [editProject, setEditProject] = useState<Project | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [addingInventory, setAddingInventory] = useState<{ projectId: string; isPlot: boolean } | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);

  const url = useMemo(() => {
    const sp = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.search) sp.set('q', params.search);
    if (params.status) sp.set('status', params.status);
    return `/api/projects?${sp.toString()}`;
  }, [params.page, params.pageSize, params.search, params.status]);

  const { data, error, loading, reload } = useApi<{ items: Project[] }>(url, { deps: [url] });

  // Load users for salesperson dropdown
  useEffect(() => {
    if (usersLoaded) return;
    let cancelled = false;
    fetcher<{ items: UserOption[] }>('/api/users/assignable')
      .then((res) => {
        if (!cancelled) setUsers(res.items ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setUsersLoaded(true);
      });
    return () => { cancelled = true; };
  }, [usersLoaded]);

  const allItems = useMemo(() => {
    let items = (data?.items ?? []) as Project[];
    const search = params.search.toLowerCase().trim();
    const projectType = params.projectType.toLowerCase().trim();
    const city = params.city.toLowerCase().trim();
    const state = params.state.toLowerCase().trim();

    items = items.filter((p) => {
      if (search) {
        const haystack = [p.name, p.code, p.location, p.city, p.state, p.salespersonName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      if (params.status && p.status !== params.status) return false;
      if (projectType && (p.projectType ?? '').toLowerCase() !== projectType) return false;
      if (city && (p.city ?? '').toLowerCase() !== city) return false;
      if (state && (p.state ?? '').toLowerCase() !== state) return false;
      return true;
    });

    items.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
    return items;
  }, [data, params.search, params.status, params.projectType, params.city, params.state]);

  const totalFiltered = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / params.pageSize));
  const safePage = Math.min(Math.max(params.page, 1), totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * params.pageSize;
    return allItems.slice(start, start + params.pageSize);
  }, [allItems, safePage, params.pageSize]);

  useEffect(() => {
    if (safePage > totalPages && totalPages > 0) {
      setParams((p) => ({ ...p, page: totalPages }));
    }
  }, [safePage, totalPages]);

  const isAllSelected = useMemo(() => {
    if (pagedItems.length === 0) return false;
    return pagedItems.every((p) => selectedIds.has(p.id));
  }, [pagedItems, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (isAllSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(pagedItems.map((p) => p.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const hasSelected = selectedIds.size > 0;

  const editProjectItem = (p: Project) => setEditProject(p);
  const deleteProjectItem = (p: Project) => setDeletingId(p.id);
  const addInventoryItem = (p: Project) => setAddingInventory({ projectId: p.id, isPlot: p.projectType === 'PLOT' });

  const bulkDelete = async () => {
    const ids = [...selectedIds];
    if (!window.confirm(`Delete ${ids.length} project${ids.length > 1 ? 's' : ''}?`)) return;
    for (const id of ids) {
      await fetcher(`/api/projects/${id}`, { method: 'DELETE' });
    }
    success(`Deleted ${ids.length} project${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const exportCSV = () => {
    const rows = allItems.map((p) => {
      const esc = (v: unknown) => String(v ?? '').replace(/"/g, '""');
      return [
        `"${esc(p.id)}"`,
        `"${esc(p.code ?? '')}"`,
        `"${esc(p.name)}"`,
        `"${esc(p.status)}"`,
        `"${esc(p.projectType ?? '')}"`,
        `"${esc(p.location ?? '')}"`,
        `"${esc(p.city ?? '')}"`,
        `"${esc(p.state ?? '')}"`,
        `"${esc(p.reraNo ?? '')}"`,
        `"${esc(p.salespersonName ?? '')}"`,
        `"${esc(p.unitStats?.total ?? 0)}"`,
        `"${esc(p.unitStats?.available ?? 0)}"`,
        `"${esc(p.unitStats?.booked ?? 0)}"`,
        `"${esc(formatInr(p.unitStats?.inventoryValue ?? '0'))}"`,
      ].join(',');
    });
    const csv = [
      '"ID","Code","Name","Status","Type","Location","City","State","RERA No.","Salesperson","Total Units","Available","Booked","Inventory Value"',
      ...rows,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `projects-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success('CSV exported');
  };

  const counts = useMemo(() => {
    const items = data?.items ?? [];
    return {
      total: items.length,
      active: items.filter((p) => p.status === 'ACTIVE').length,
      onHold: items.filter((p) => p.status === 'ON_HOLD').length,
      totalUnits: items.reduce((sum, p) => sum + (p.unitStats?.total ?? 0), 0),
      availableUnits: items.reduce((sum, p) => sum + (p.unitStats?.available ?? 0), 0),
    };
  }, [data]);

  // Dialogs
  const delRow = pagedItems.find((p) => p.id === deletingId);

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} />

      <PageHeader
        title="Projects & Units"
        subtitle={`Real estate projects · ${counts.total} projects · ${counts.totalUnits} units`}
        action={
          <>
            <Button onClick={() => setOpen(true)}>
              <Plus size={14} /> New project
            </Button>
            <Button variant="secondary" onClick={exportCSV} disabled={!data || allItems.length === 0}>
              <Download size={14} /> Export
            </Button>
          </>
        }
      />

      {/* Stats bar */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total projects</p>
          <p className="text-xl font-semibold text-ink">{counts.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Active</p>
          <p className="text-xl font-semibold text-ink">{counts.active}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">On hold</p>
          <p className="text-xl font-semibold text-ink">{counts.onHold}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total units</p>
          <p className="text-xl font-semibold text-ink">{counts.totalUnits}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Available units</p>
          <p className="text-xl font-semibold text-ink">{counts.availableUnits}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-4 md:gap-6">
          <div className="flex-1 min-w-[240px]">
            <Field label="Search">
              <Input
                placeholder="Search name, code, location, city…"
                value={params.search}
                onChange={(e) => setParams((p) => ({ ...p, search: e.target.value, page: 1 }))}
              />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="Status">
              <Select value={params.status} onChange={(e) => setParams((p) => ({ ...p, status: e.target.value, page: 1 }))}>
                <option value="">All statuses</option>
                {PROJECT_STATUS.map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="Project type">
              <Select value={params.projectType} onChange={(e) => setParams((p) => ({ ...p, projectType: e.target.value, page: 1 }))}>
                <option value="">All types</option>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="City">
              <Input value={params.city} onChange={(e) => setParams((p) => ({ ...p, city: e.target.value, page: 1 }))} placeholder="City" />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="State">
              <Input value={params.state} onChange={(e) => setParams((p) => ({ ...p, state: e.target.value, page: 1 }))} placeholder="State" />
            </Field>
          </div>
          <div className="flex items-end gap-2">
            <Button variant="secondary" onClick={() => setParams((p) => ({ ...p, search: '', status: '', projectType: '', city: '', state: '', page: 1 }))}>
              Clear filters
            </Button>
          </div>
        </div>
      </Card>

      {/* Bulk action bar */}
      {hasSelected && (
        <Card className="p-4 border border-primary-200/40 bg-primary-50">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-ink-muted">{selectedIds.size} selected</span>
            <Button variant="danger" onClick={bulkDelete}>
              <Trash2 size={14} /> Delete selected
            </Button>
            <Button variant="secondary" onClick={clearSelection}>Clear selection</Button>
          </div>
        </Card>
      )}

      {/* Loading / error */}
      {loading && !data && <div className="flex justify-center p-10"><Spinner /></div>}
      <ApiErrorView error={error} onRetry={reload} />

      {!loading && data && (
        <div>
          {pagedItems.length === 0 && (
            <EmptyState
              title="No projects found"
              subtitle={
                params.search || params.status || params.projectType || params.city || params.state
                  ? 'No projects match your filters.'
                  : 'No projects yet. Create your first project.'
              }
              action={
                params.search || params.status || params.projectType || params.city || params.state ? null : (
                  <Button onClick={() => setOpen(true)}>
                    <Plus size={14} /> Create project
                  </Button>
                )
              }
            />
          )}

          {pagedItems.length > 0 && (
            <div className="space-y-3">
              {pagedItems.map((p) => {
                const selected = selectedIds.has(p.id);
                const rowBusy = busyIds.has(p.id);
                const sizeRange = [formatSqft(p.minSizeSqft), formatSqft(p.maxSizeSqft)].filter(Boolean).join(' – ');
                const priceRange = [formatInr(p.minPrice), formatInr(p.maxPrice)].filter(Boolean).join(' – ');
                const us = p.unitStats;

                return (
                  <Card key={p.id} className={cn('[&>td]:border-b [&>td]:border-outline-variant transition-colors', selected ? 'bg-primary-50/30' : '')}>
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-ink">{p.name}</h3>
                          {p.code && <span className="font-mono text-xs text-ink-faint">{p.code}</span>}
                          <Badge tone={statusTone(p.status)}>{p.status.replace(/_/g, ' ')}</Badge>
                        </div>
                        <p className="text-sm text-ink-muted">
                          {[p.location, p.city, p.state].filter(Boolean).join(' · ') || '—'}
                        </p>
                        {(sizeRange || priceRange) && (
                          <p className="mt-1 text-xs text-ink-faint">
                            {sizeRange && <span>{sizeRange}</span>}
                            {sizeRange && priceRange && <span className="mx-1.5"> · </span>}
                            {priceRange && <span>{priceRange}</span>}
                          </p>
                        )}
                        {p.reraNo && (
                          <p className="mt-1 text-xs text-ink-faint">RERA: {p.reraNo}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {us && (
                          <div className="flex flex-col gap-1">
                            <span className="text-xs text-ink-faint">{p.projectType === 'PLOT' ? 'Plots' : 'Units'}</span>
                            <span className="text-sm font-medium text-ink">
                              {us.available} avail · {us.booked} booked · {us.held} hold
                            </span>
                          </div>
                        )}
                        {p.canEdit && (
                          <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => editProjectItem(p)} title="Edit">
                            <Edit2 size={14} />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          className="!px-3 !py-1.5 text-xs"
                          onClick={() => addInventoryItem(p)}
                          title={p.projectType === 'PLOT' ? 'Add plots' : 'Add tower'}
                          disabled={rowBusy}
                        >
                          {p.projectType === 'PLOT' ? <Home size={14} /> : <Building2 size={14} />}
                        </Button>
                        <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => deleteProjectItem(p)} title="Delete" disabled={rowBusy}>
                          <Trash2 size={14} />
                        </Button>
                        <Menu items={[
                          { key: 'edit', label: 'Edit', onClick: () => editProjectItem(p) },
                          { key: 'addInventory', label: p.projectType === 'PLOT' ? 'Add plots' : 'Add tower', onClick: () => addInventoryItem(p) },
                          { key: 'delete', label: 'Delete', danger: true, onClick: () => deleteProjectItem(p) },
                        ]} />
                      </div>
                    </div>
                  </Card>
                );
              })}

              <Pagination
                page={safePage}
                total={totalFiltered}
                pageSize={params.pageSize}
                onChange={(page) => setParams((p) => ({ ...p, page }))}
              />
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <CreateProjectDialog
        open={open}
        users={users}
        onClose={() => setOpen(false)}
        onDone={() => {
          setOpen(false);
          success('Project created');
          reload();
        }}
      />
      {editProject && (
        <EditProjectDialog
          open={true}
          project={editProject}
          users={users}
          onClose={() => setEditProject(null)}
          onDone={() => {
            setEditProject(null);
            success('Project updated');
            reload();
          }}
        />
      )}
      {deletingId && delRow && (
        <ConfirmDeleteDialog
          open={true}
          project={delRow}
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            success('Project deleted');
            reload();
          }}
        />
      )}
      {addingInventory && (
        <AddInventoryDialog
          open={true}
          projectId={addingInventory.projectId}
          isPlot={addingInventory.isPlot}
          onClose={() => setAddingInventory(null)}
          onDone={() => {
            setAddingInventory(null);
            success(addingInventory.isPlot ? 'Plots added' : 'Tower added');
            reload();
          }}
        />
      )}
    </div>
  );
}
