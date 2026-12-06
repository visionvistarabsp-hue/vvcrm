'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
import { Calendar, Check, Clock, Download, Edit2, Mail, Phone, Plus, Trash2, User, Users, X } from 'lucide-react';
import { BOOKING_STATUS } from '@/lib/constants';
import { whatsappHref } from '@/lib/leadUi';

type Booking = {
  id: string;
  bookingNo: string;
  customerName?: string | null;
  customerPhone?: string | null;
  projectName?: string | null;
  towerName?: string | null;
  unitNo?: string | null;
  saleValue: string | null;
  bookingAmount: string | null;
  status: string;
  bookingDate: string;
  salespersonName?: string | null;
};

type UserOption = { id: string; name: string; role: string };
type ProjectOption = { id: string; name: string };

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

function statusTone(status: string): 'blue' | 'green' | 'amber' | 'gray' | 'red' {
  const s = status.toUpperCase();
  if (s === 'CONFIRMED') return 'green';
  if (s === 'DOCUMENT_COLLECTION') return 'amber';
  if (s === 'COMPLETED') return 'blue';
  if (s === 'CANCELLED') return 'red';
  if (s === 'DRAFT') return 'gray';
  return 'red';
}

// ---------------- Edit Booking Dialog ----------------

type EditBookingDialogProps = {
  open: boolean;
  booking: Booking;
  onClose: () => void;
  onDone: () => void | Promise<void>;
};

function EditBookingDialog({ open, booking, onClose, onDone }: EditBookingDialogProps) {
  const [form, setForm] = useState({
    saleValue: booking.saleValue ?? '',
    bookingAmount: booking.bookingAmount ?? '',
    status: booking.status,
    notes: '',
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
      await fetcher(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          saleValue: form.saleValue.trim() === '' ? null : Number(form.saleValue),
          bookingAmount: form.bookingAmount.trim() === '' ? null : Number(form.bookingAmount),
          status: form.status,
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
      title={`Edit ${booking.bookingNo}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={saving}>Save changes</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Sale value (₹)">
            <Input type="number" min={0} step={1} value={form.saleValue} onChange={set('saleValue')} placeholder="Total deal value" />
          </Field>
          <Field label="Booking amount (₹)">
            <Input type="number" min={0} step={1} value={form.bookingAmount} onChange={set('bookingAmount')} placeholder="Amount paid at booking" />
          </Field>
          <Field label="Status">
            <Select value={form.status} onChange={set('status')}>
              {BOOKING_STATUS.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={form.notes} onChange={set('notes')} rows={2} placeholder="Notes about this booking…" />
        </Field>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Confirm Delete Dialog ----------------

type ConfirmDeleteDialogProps = {
  open: boolean;
  booking: Booking;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDeleteDialog({ open, booking, onClose, onConfirm }: ConfirmDeleteDialogProps) {
  const [deleting, setDeleting] = useState(false);

  const confirm = async () => {
    setDeleting(true);
    try {
      await fetcher(`/api/bookings/${booking.id}`, { method: 'DELETE' });
      await onConfirm();
    } catch (err) {
      setDeleting(false);
      throw err;
    }
  };

  return (
    <Dialog
      open={open}
      title="Delete booking"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={confirm} loading={deleting}>Delete</Button>
        </>
      }
    >
      <p className="text-body-sm text-ink-muted">
        Are you sure you want to delete booking <span className="font-medium text-ink">{booking.bookingNo}</span>?
        This cannot be undone.
      </p>
    </Dialog>
  );
}

// ---------------- Main Page ----------------

export default function BookingsPage() {
  const { toasts, success, error: showError } = useToast();
  const [params, setParams] = useState({
    page: 1,
    pageSize: 50,
    search: '',
    status: '',
    projectId: '',
    salespersonId: '',
    customerId: '',
    from: '',
    to: '',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);

  const url = useMemo(() => {
    const sp = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.search) sp.set('q', params.search);
    if (params.status) sp.set('status', params.status);
    if (params.projectId) sp.set('projectId', params.projectId);
    if (params.salespersonId) sp.set('salespersonId', params.salespersonId);
    if (params.customerId) sp.set('customerId', params.customerId);
    if (params.from) sp.set('from', params.from);
    if (params.to) sp.set('to', params.to);
    return `/api/bookings?${sp.toString()}`;
  }, [params.page, params.pageSize, params.search, params.status, params.projectId, params.salespersonId, params.customerId, params.from, params.to]);

  const { data, error, loading, reload } = useApi<{ items: Booking[]; total: number; page: number; pageSize: number }>(
    url,
    { deps: [url] },
  );

  // Load projects for filter dropdown
  useEffect(() => {
    if (projectsLoaded) return;
    let cancelled = false;
    fetcher<{ items: ProjectOption[] }>('/api/projects')
      .then((res) => {
        if (!cancelled) setProjects(res.items ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProjectsLoaded(true);
      });
    return () => { cancelled = true; };
  }, [projectsLoaded]);

  // Load users for salesperson filter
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
    let items = (data?.items ?? []) as Booking[];
    const search = params.search.toLowerCase().trim();
    const from = params.from ? new Date(params.from).getTime() : null;
    const to = params.to ? new Date(params.to).setHours(23, 59, 59, 999) : null;

    items = items.filter((b) => {
      if (search) {
        const haystack = [b.bookingNo, b.customerName, b.customerPhone, b.projectName, b.unitNo, b.salespersonName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      if (params.status && b.status !== params.status) return false;
      if (from || to) {
        const t = b.bookingDate ? new Date(b.bookingDate).getTime() : null;
        if (!t) return false;
        if (from && t < from) return false;
        if (to && t > to) return false;
      }
      return true;
    });

    items.sort((a, b) => new Date(b.bookingDate).getTime() - new Date(a.bookingDate).getTime());
    return items;
  }, [data, params.search, params.status, params.from, params.to]);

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
    return pagedItems.every((b) => selectedIds.has(b.id));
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
    else setSelectedIds(new Set(pagedItems.map((b) => b.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const hasSelected = selectedIds.size > 0;

  const editBooking = (b: Booking) => setEditingId(b.id);
  const deleteBooking = (b: Booking) => setDeletingId(b.id);

  const bulkMarkCompleted = async () => {
    const ids = [...selectedIds];
    for (const id of ids) {
      await fetcher(`/api/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'COMPLETED' }),
      });
    }
    success(`Marked ${ids.length} booking${ids.length > 1 ? 's' : ''} as completed`);
    reload();
    clearSelection();
  };

  const bulkCancel = async () => {
    const ids = [...selectedIds];
    if (!window.confirm(`Cancel ${ids.length} booking${ids.length > 1 ? 's' : ''}?`)) return;
    for (const id of ids) {
      await fetcher(`/api/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'CANCELLED' }),
      });
    }
    success(`Cancelled ${ids.length} booking${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const bulkDelete = async () => {
    const ids = [...selectedIds];
    if (!window.confirm(`Delete ${ids.length} booking${ids.length > 1 ? 's' : ''}?`)) return;
    for (const id of ids) {
      await fetcher(`/api/bookings/${id}`, { method: 'DELETE' });
    }
    success(`Deleted ${ids.length} booking${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const exportCSV = () => {
    const rows = allItems.map((b) => {
      const esc = (v: unknown) => String(v ?? '').replace(/"/g, '""');
      return [
        `"${esc(b.id)}"`,
        `"${esc(b.bookingNo)}"`,
        `"${esc(b.customerName ?? '')}"`,
        `"${esc(b.customerPhone ?? '')}"`,
        `"${esc(b.projectName ?? '')}"`,
        `"${esc(b.unitNo ?? '')}"`,
        `"${esc(formatInr(b.saleValue))}"`,
        `"${esc(formatInr(b.bookingAmount))}"`,
        `"${esc(b.status)}"`,
        `"${esc(b.bookingDate)}"`,
        `"${esc(b.salespersonName ?? '')}"`,
      ].join(',');
    });
    const csv = [
      '"ID","Booking No","Customer","Phone","Project","Unit","Sale Value","Booking Amount","Status","Date","Salesperson"',
      ...rows,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bookings-${new Date().toISOString().slice(0, 10)}.csv`;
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
      totalSaleValue: items.reduce((sum, b) => sum + (Number(b.saleValue) || 0), 0),
      totalPaid: items.reduce((sum, b) => sum + (Number(b.bookingAmount) || 0), 0),
      confirmed: items.filter((b) => b.status === 'CONFIRMED').length,
      completed: items.filter((b) => b.status === 'COMPLETED').length,
      cancelled: items.filter((b) => b.status === 'CANCELLED').length,
    };
  }, [data]);

  const editRow = pagedItems.find((b) => b.id === editingId);
  const deleteRow = pagedItems.find((b) => b.id === deletingId);

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} />

      <PageHeader
        title="Bookings"
        subtitle={`Units booked by your team · ${counts.confirmed} confirmed · ${counts.completed} completed`}
        action={
          <>
            <Link href="/bookings/new" className="btn-primary">
              <Plus size={14} /> New booking
            </Link>
            <Button variant="secondary" onClick={exportCSV} disabled={!data || allItems.length === 0}>
              <Download size={14} /> Export
            </Button>
          </>
        }
      />

      {/* Stats bar */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total bookings</p>
          <p className="text-xl font-semibold text-ink">{counts.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total sale value</p>
          <p className="text-xl font-semibold text-ink">{formatInr(String(counts.totalSaleValue))}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total paid</p>
          <p className="text-xl font-semibold text-ink">{formatInr(String(counts.totalPaid))}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Confirmed</p>
          <p className="text-xl font-semibold text-ink">{counts.confirmed}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Completed</p>
          <p className="text-xl font-semibold text-ink">{counts.completed}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-4 md:gap-6">
          <div className="flex-1 min-w-[240px]">
            <Field label="Search">
              <Input
                placeholder="Search booking no., customer, project, unit…"
                value={params.search}
                onChange={(e) => setParams((p) => ({ ...p, search: e.target.value, page: 1 }))}
              />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="Status">
              <Select value={params.status} onChange={(e) => setParams((p) => ({ ...p, status: e.target.value, page: 1 }))}>
                <option value="">All statuses</option>
                {BOOKING_STATUS.map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="Project">
              <Select value={params.projectId} onChange={(e) => setParams((p) => ({ ...p, projectId: e.target.value, page: 1 }))}>
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="Salesperson">
              <Select value={params.salespersonId} onChange={(e) => setParams((p) => ({ ...p, salespersonId: e.target.value, page: 1 }))}>
                <option value="">All salespersons</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role.replace(/_/g, ' ')})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="From date">
              <Input type="date" value={params.from} onChange={(e) => setParams((p) => ({ ...p, from: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="To date">
              <Input type="date" value={params.to} onChange={(e) => setParams((p) => ({ ...p, to: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex items-end gap-2">
            <Button variant="secondary" onClick={() => setParams((p) => ({ ...p, search: '', status: '', projectId: '', salespersonId: '', customerId: '', from: '', to: '', page: 1 }))}>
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
            <Button onClick={bulkMarkCompleted}>
              <Check size={14} /> Mark selected completed
            </Button>
            <Button variant="danger" onClick={bulkCancel}>
              <Clock size={14} /> Cancel selected
            </Button>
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
              title="No bookings found"
              subtitle={
                params.search || params.status || params.projectId || params.salespersonId || params.from || params.to
                  ? 'No bookings match your filters.'
                  : 'No bookings yet. Create your first booking.'
              }
              action={
                params.search || params.status || params.projectId || params.salespersonId || params.from || params.to ? null : (
                  <Link href="/bookings/new" className="btn-primary">
                    <Plus size={14} /> Create booking
                  </Link>
                )
              }
            />
          )}

          {pagedItems.length > 0 && (
            <Card>
              <Table
                head={[
                  <span key="select">
                    {pagedItems.length > 0 ? (
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={toggleAll}
                        className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                      />
                    ) : null}
                  </span>,
                  "Booking",
                  "Customer",
                  "Project / Unit",
                  "Sale value",
                  "Paid",
                  "Status",
                  "Date",
                  "Actions",
                ]}
              >
                {pagedItems.map((b) => {
                  const selected = selectedIds.has(b.id);
                  const rowBusy = busyIds.has(b.id);
                  return (
                    <tr
                      key={b.id}
                      className={cn(
                        '[&>td]:border-b [&>td]:border-outline-variant transition-colors',
                        selected ? 'bg-primary-50/30' : '',
                      )}
                    >
                      <td className="td w-10">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelect(b.id)}
                          className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                        />
                      </td>
                      <td className="td">
                        <Link href={`/bookings/${b.id}`} className="font-medium text-primary hover:underline">
                          {b.bookingNo}
                        </Link>
                      </td>
                      <td className="td">
                        <div className="flex flex-col gap-1">
                          {b.customerName ? (
                            <Link
                              href={`/customers?q=${encodeURIComponent(b.customerName)}`}
                              className="text-ink-muted hover:text-primary-700 hover:underline text-sm"
                              title="Open customer"
                            >
                              <User size={12} /> {b.customerName}
                            </Link>
                          ) : (
                            <span className="text-xs text-ink-faint">—</span>
                          )}
                          {b.customerPhone ? (
                            <a
                              href={`tel:${b.customerPhone}`}
                              className="text-xs text-ink-muted hover:text-primary-700 hover:underline"
                              title="Call"
                            >
                              <Phone size={12} /> {b.customerPhone}
                            </a>
                          ) : null}
                          {b.customerPhone && whatsappHref(b.customerPhone, undefined) ? (
                            <a
                              href={whatsappHref(b.customerPhone, undefined) ?? ''}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-ink-muted hover:text-primary-700 hover:underline"
                              title="WhatsApp"
                            >
                              <Mail size={12} /> WhatsApp
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td className="td text-sm text-ink-muted">
                        <div className="flex flex-col gap-1">
                          {b.projectName ? (
                            <div className="font-medium text-ink">{b.projectName}</div>
                          ) : null}
                          {b.unitNo ? (
                            <span className="text-xs text-ink-faint">Unit {b.unitNo}{b.towerName ? ` · ${b.towerName}` : ''}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="td tabular-nums text-sm font-medium text-ink">
                        {formatInr(b.saleValue)}
                      </td>
                      <td className="td tabular-nums text-sm text-ink-muted">
                        {formatInr(b.bookingAmount)}
                      </td>
                      <td className="td">
                        <StatusBadge status={b.status} />
                      </td>
                      <td className="td text-ink-faint text-sm">
                        {new Date(b.bookingDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="td">
                        <div className="flex gap-1">
                          <Button variant="ghost" className="!px-2 !py-1.5" onClick={() => editBooking(b)} title="Edit" disabled={rowBusy}>
                            <Edit2 size={14} />
                          </Button>
                          <Link
                            href={`/bookings/${b.id}`}
                            className="btn-ghost !p-1.5 rounded hover:bg-surface-container"
                            title="Open details"
                          >
                            <Mail size={14} />
                          </Link>
                          <Menu items={[
                            { key: 'edit', label: 'Edit', onClick: () => editBooking(b) },
                            { key: 'delete', label: 'Delete', danger: true, onClick: () => deleteBooking(b) },
                          ]} placement="top" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </Table>

              <Pagination
                page={safePage}
                total={totalFiltered}
                pageSize={params.pageSize}
                onChange={(page) => setParams((p) => ({ ...p, page }))}
              />
            </Card>
          )}
        </div>
      )}

      {/* Dialogs */}
      {editRow && (
        <EditBookingDialog
          open={!!editingId}
          booking={editRow}
          onClose={() => setEditingId(null)}
          onDone={() => {
            setEditingId(null);
            success('Booking updated');
            reload();
          }}
        />
      )}
      {deleteRow && (
        <ConfirmDeleteDialog
          open={!!deletingId}
          booking={deleteRow}
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            success('Booking deleted');
            reload();
          }}
        />
      )}
    </div>
  );
}
