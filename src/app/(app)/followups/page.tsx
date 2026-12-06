'use client';

import Link from 'next/link';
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
  StatusBadge,
  Table,
  Textarea,
  cn,
} from '@/components/ui';
import { Calendar, Check, Clock, Download, Mail, Phone, Plus, Trash2, X } from 'lucide-react';
import { whatsappHref } from '@/lib/leadUi';
import { FOLLOWUP_TYPES } from '@/lib/constants';
import { toLocalInput } from '@/components/EntityPicker';

type Followup = {
  id: string;
  leadId: string | null;
  customerId: string | null;
  type: string;
  status: string;
  scheduledAt: string;
  reminderAt?: string | null;
  notes: string | null;
  assignedTo: string | null;
  remindBeforeMinutes?: number | null;
  nextFollowupId?: string | null;
  leadName?: string | null;
  leadNo?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  assigneeName?: string | null;
};

type UserOption = { id: string; name: string; role: string };

type View = 'today' | 'upcoming' | 'overdue' | 'completed' | 'all';

const VIEW_LABELS: Record<View, string> = {
  today: 'Today',
  upcoming: 'Upcoming',
  overdue: 'Overdue',
  completed: 'Completed',
  all: 'All',
};

const VIEW_ICONS: Record<View, typeof Calendar> = {
  today: Calendar,
  upcoming: Clock,
  overdue: Clock,
  completed: Check,
  all: Mail,
};

const TYPE_LABELS: Record<string, string> = {
  CALL: 'Call',
  WHATSAPP: 'WhatsApp',
  EMAIL: 'Email',
  MEETING: 'Meeting',
  SITE_VISIT: 'Site Visit',
  OTHER: 'Other',
};

const OUTCOME_TEMPLATES = [
  'Interested — will visit site',
  'Not interested',
  'Callback later',
  'Wrong number',
  'Shared brochure/pricing',
  'Meeting booked',
  'Document collection pending',
  'Negotiation in progress',
  'Booking confirmed',
  'Lost to competitor',
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso).getTime();
  const now = Date.now();
  const diff = d - now;
  const mins = Math.round(diff / 60_000);
  if (Math.abs(mins) < 1) return 'Just now';
  if (mins > 0 && mins < 60) return `In ${mins} min`;
  if (mins > 0) return `In ${Math.round(mins / 60)} h`;
  if (mins > -60) return `${Math.abs(mins)} min ago`;
  return `${Math.round(Math.abs(mins) / 60)} h ago`;
}

function isOverdue(status: string, scheduledAt: string | null | undefined): boolean {
  if (!scheduledAt) return false;
  if (status !== 'PENDING') return false;
  return new Date(scheduledAt).getTime() < Date.now();
}

// ---------------- Toast ----------------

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

// ---------------- Edit Dialog ----------------

type EditFollowupDialogProps = {
  open: boolean;
  followup: Followup;
  users: UserOption[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
};

function EditFollowupDialog({
  open,
  followup,
  users,
  onClose,
  onSaved,
}: EditFollowupDialogProps) {
  const [form, setForm] = useState({
    type: followup.type,
    scheduledAt: followup.scheduledAt ? toLocalInput(new Date(followup.scheduledAt)) : '',
    remindBeforeMinutes: String(followup.remindBeforeMinutes ?? 60),
    notes: followup.notes ?? '',
    assignedTo: followup.assignedTo ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/followups/${followup.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          type: form.type,
          scheduledAt: new Date(form.scheduledAt).toISOString(),
          remindBeforeMinutes: Number(form.remindBeforeMinutes) || 60,
          notes: form.notes || undefined,
          assignedTo: form.assignedTo || undefined,
        }),
      });
      await onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="Edit follow-up"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Save changes</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Channel">
            <Select value={form.type} onChange={set('type')}>
              {FOLLOWUP_TYPES.map((t) => (
                <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>
              ))}
            </Select>
          </Field>
          <Field label="Scheduled at">
            <Input type="datetime-local" value={form.scheduledAt} onChange={set('scheduledAt')} required />
          </Field>
          <Field label="Remind before (minutes)">
            <Select value={form.remindBeforeMinutes} onChange={set('remindBeforeMinutes')}>
              {[0, 10, 15, 30, 60, 120, 240, 1440].map((m) => (
                <option key={m} value={String(m)}>
                  {m === 0 ? 'At scheduled time' : m === 1440 ? '1 day before' : `${m} minutes before`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Assignee">
            <Select value={form.assignedTo} onChange={set('assignedTo')}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.replace(/_/g, ' ')})
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={form.notes} onChange={set('notes')} placeholder="Follow-up notes…" />
        </Field>
        {error && <p role="alert" className="mt-1.5 rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </div>
    </Dialog>
  );
}

// ---------------- Complete Dialog ----------------

type CompleteFollowupDialogProps = {
  open: boolean;
  followup: Followup;
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
};

function CompleteFollowupDialog({
  open,
  followup,
  onClose,
  onCompleted,
}: CompleteFollowupDialogProps) {
  const [outcome, setOutcome] = useState('');
  const [nextFollowupAt, setNextFollowupAt] = useState('');
  const [nextFollowupType, setNextFollowupType] = useState('CALL');
  const [nextFollowupNote, setNextFollowupNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createNext, setCreateNext] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { outcome: outcome.trim() || undefined };
      if (createNext && nextFollowupAt) {
        body.nextFollowupAt = new Date(nextFollowupAt).toISOString();
        body.nextFollowupType = nextFollowupType;
        body.nextFollowupNote = nextFollowupNote.trim() || undefined;
      }
      await fetcher(`/api/followups/${followup.id}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      await onCompleted();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="Mark as done"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Mark done</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Outcome (what happened)">
          <Textarea value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Interested — will visit site on Friday" />
          <div className="flex flex-wrap gap-2 mt-2">
            {OUTCOME_TEMPLATES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOutcome(t)}
                className="btn-ghost !px-3 !py-1.5 text-xs rounded border border-outline-variant hover:bg-surface-container"
              >
                {t}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mt-1.5 text-xs text-rose-700">{error}</p>}
        </Field>

        <div className="border-t pt-4">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={createNext}
              onChange={(e) => setCreateNext(e.target.checked)}
              className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
            />
            <span className="text-body-sm text-ink">Schedule next follow-up</span>
          </label>
          {createNext && (
            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date & time">
                  <Input type="datetime-local" value={nextFollowupAt} onChange={(e) => setNextFollowupAt(e.target.value)} required />
                </Field>
                <Field label="Channel">
                  <Select value={nextFollowupType} onChange={(e) => setNextFollowupType(e.target.value)}>
                    {FOLLOWUP_TYPES.map((t) => (
                      <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Note (optional)">
                <Input value={nextFollowupNote} onChange={(e) => setNextFollowupNote(e.target.value)} placeholder="Follow-up note…" />
              </Field>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

// ---------------- Confirm Delete Dialog ----------------

type ConfirmDeleteDialogProps = {
  open: boolean;
  followup: Followup;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDeleteDialog({ open, followup, onClose, onConfirm }: ConfirmDeleteDialogProps) {
  const [deleting, setDeleting] = useState(false);

  const confirm = async () => {
    setDeleting(true);
    try {
      await fetcher(`/api/followups/${followup.id}`, { method: 'DELETE' });
      await onConfirm();
    } catch (err) {
      setDeleting(false);
      throw err;
    }
  };

  return (
    <Dialog
      open={open}
      title="Delete follow-up"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={confirm} loading={deleting}>Delete</Button>
        </>
      }
    >
      <p className="text-body-sm text-ink-muted">
        Are you sure you want to delete this {followup.type.toLowerCase()} follow-up for{" "}
        <span className="font-medium text-ink">{followup.contactName ?? followup.leadName ?? 'this contact'}</span>?
        This cannot be undone.
      </p>
    </Dialog>
  );
}

// ---------------- Main Page ----------------

export default function FollowupsPage() {
  const { toasts, success, error: showError } = useToast();
  const [params, setParams] = useState({
    page: 1,
    pageSize: 50,
    view: 'today' as View,
    search: '',
    assignedTo: '',
    leadId: '',
    customerId: '',
    dateFrom: '',
    dateTo: '',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);

  const url = useMemo(() => {
    const sp = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
      view: params.view,
    });
    if (params.assignedTo) sp.set('assignedTo', params.assignedTo);
    if (params.leadId) sp.set('leadId', params.leadId);
    if (params.customerId) sp.set('customerId', params.customerId);
    return `/api/followups?${sp.toString()}`;
  }, [params.page, params.pageSize, params.view, params.assignedTo, params.leadId, params.customerId]);

  const { data, error, loading, reload } = useApi<{ items: Followup[]; total: number; page: number; pageSize: number; view: string }>(
    url,
    { deps: [url], refresh: 30000 },
  );

  // Load users for assignee filter
  useEffect(() => {
    if (usersLoaded) return;
    let cancelled = false;
    fetcher<{ items: UserOption[] }>('/api/users/assignable')
      .then((res) => {
        if (!cancelled) setUsers(res.items ?? []);
      })
      .catch(() => {
        // Ignore — assignee filter will be empty if not available
      })
      .finally(() => {
        if (!cancelled) setUsersLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [usersLoaded]);

  // Apply search + date range client-side
  const allItems = useMemo(() => {
    let items = (data?.items ?? []) as Followup[];
    const search = params.search.toLowerCase().trim();
    const from = params.dateFrom ? new Date(params.dateFrom).getTime() : null;
    const to = params.dateTo ? new Date(params.dateTo).setHours(23, 59, 59, 999) : null;

    items = items.filter((f) => {
      if (search) {
        const haystack = [
          f.contactName,
          f.leadName,
          f.leadNo,
          f.contactPhone,
          f.notes,
          f.assigneeName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      if (from || to) {
        const t = f.scheduledAt ? new Date(f.scheduledAt).getTime() : null;
        if (!t) return false;
        if (from && t < from) return false;
        if (to && t > to) return false;
      }
      return true;
    });

    // Sort: overdue first, then by scheduled time
    items.sort((a, b) => {
      const aOverdue = isOverdue(a.status, a.scheduledAt);
      const bOverdue = isOverdue(b.status, b.scheduledAt);
      if (aOverdue && !bOverdue) return -1;
      if (!aOverdue && bOverdue) return 1;
      return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
    });

    return items;
  }, [data, params.search, params.dateFrom, params.dateTo]);

  const totalFiltered = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / params.pageSize));
  const safePage = Math.min(Math.max(params.page, 1), totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * params.pageSize;
    return allItems.slice(start, start + params.pageSize);
  }, [allItems, safePage, params.pageSize]);

  // Keep page valid when filters change
  useEffect(() => {
    if (safePage > totalPages && totalPages > 0) {
      setParams((p) => ({ ...p, page: totalPages }));
    }
  }, [safePage, totalPages]);

  // Selection helpers
  const isAllSelected = useMemo(() => {
    if (pagedItems.length === 0) return false;
    return pagedItems.every((f) => selectedIds.has(f.id));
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
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pagedItems.map((f) => f.id)));
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const hasSelected = selectedIds.size > 0;

  // Actions
  const snooze = async (id: string, hours: number) => {
    setBusyIds((prev) => new Set([...prev, id]));
    try {
      const row = pagedItems.find((f) => f.id === id);
      if (!row) return;
      const base = new Date(row.scheduledAt);
      base.setHours(base.getHours() + hours);
      await fetcher(`/api/followups/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          scheduledAt: base.toISOString(),
          status: 'PENDING',
        }),
      });
      success(`Snoozed by ${hours} hour${hours > 1 ? 's' : ''}`);
      reload();
    } catch (err) {
      showError((err as Error).message || 'Failed to snooze');
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const bulkComplete = async () => {
    const ids = [...selectedIds];
    for (const id of ids) {
      await fetcher(`/api/followups/${id}`, {
        method: 'POST',
        body: JSON.stringify({ outcome: 'Bulk completed' }),
      });
    }
    success(`Completed ${ids.length} follow-up${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const bulkDelete = async () => {
    const ids = [...selectedIds];
    if (!window.confirm(`Delete ${ids.length} follow-up${ids.length > 1 ? 's' : ''}?`)) return;
    for (const id of ids) {
      await fetcher(`/api/followups/${id}`, { method: 'DELETE' });
    }
    success(`Deleted ${ids.length} follow-up${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const exportCSV = () => {
    const rows = allItems.map((f) => {
      const esc = (v: unknown) => String(v ?? '').replace(/"/g, '""');
      return [
        `"${esc(f.id)}"`,
        `"${esc(f.contactName ?? f.leadName ?? '')}"`,
        `"${esc(f.leadNo ?? '')}"`,
        `"${esc(TYPE_LABELS[f.type] ?? f.type)}"`,
        `"${esc(f.status)}"`,
        `"${esc(formatDateTime(f.scheduledAt))}"`,
        `"${esc(f.notes ?? '')}"`,
        `"${esc(f.assigneeName ?? '')}"`,
      ].join(',');
    });
    const csv = [
      '"ID","Contact","Lead No","Type","Status","Scheduled","Notes","Assignee"',
      ...rows,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `followups-${params.view}-${new Date().toISOString().slice(0, 10)}.csv`;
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
      today: items.filter((f) => f.status === 'PENDING' && new Date(f.scheduledAt).toDateString() === new Date().toDateString()).length,
      overdue: items.filter((f) => isOverdue(f.status, f.scheduledAt)).length,
      completed: items.filter((f) => f.status === 'COMPLETED').length,
    };
  }, [data]);

  // Dialogs
  const editRow = pagedItems.find((f) => f.id === editingId);
  const completeRow = pagedItems.find((f) => f.id === completingId);
  const deleteRow = pagedItems.find((f) => f.id === deletingId);

  const hasPending = pagedItems.some((f) => f.status === 'PENDING');

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} />

      <PageHeader
        title="Follow-ups"
        subtitle={`Manage outreach across the team · ${counts.overdue > 0 ? `${counts.overdue} overdue · ` : ''}${counts.today} due today`}
        action={
          <>
            <Link href="/followups/new" className="btn-primary">
              <Plus size={16} /> Schedule
            </Link>
            {hasPending && (
              <Button variant="secondary" onClick={() => setParams((p) => ({ ...p, view: 'today' }))}>
                <Calendar size={14} /> Today
              </Button>
            )}
            <Button variant="secondary" onClick={exportCSV} disabled={!data || allItems.length === 0}>
              <Download size={14} /> Export
            </Button>
          </>
        }
      />

      {/* Stats bar */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total</p>
          <p className="text-xl font-semibold text-ink">{counts.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Due today</p>
          <p className="text-xl font-semibold text-ink">{counts.today}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Overdue</p>
          <p className={cn('text-xl font-semibold', counts.overdue > 0 ? 'text-red-700' : 'text-ink')}>
            {counts.overdue}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Completed</p>
          <p className="text-xl font-semibold text-ink">{counts.completed}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-4 md:gap-6">
          <div className="flex-1 min-w-[200px]">
            <Field label="Search">
              <Input
                placeholder="Search contact, lead no., phone, notes…"
                value={params.search}
                onChange={(e) => {
                  setParams((p) => ({ ...p, search: e.target.value, page: 1 }));
                }}
              />
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="Assignee">
              <Select
                value={params.assignedTo}
                onChange={(e) => setParams((p) => ({ ...p, assignedTo: e.target.value, page: 1 }))}
              >
                <option value="">All assignees</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role.replace(/_/g, ' ')})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="From date">
              <Input type="date" value={params.dateFrom} onChange={(e) => setParams((p) => ({ ...p, dateFrom: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="To date">
              <Input type="date" value={params.dateTo} onChange={(e) => setParams((p) => ({ ...p, dateTo: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex items-end gap-2">
            <Button variant="secondary" onClick={() => setParams((p) => ({ ...p, search: '', assignedTo: '', leadId: '', customerId: '', dateFrom: '', dateTo: '', page: 1 }))}>
              Clear filters
            </Button>
          </div>
        </div>
      </Card>

      {/* View tabs */}
      <div className="flex flex-wrap gap-1">
        {Object.entries(VIEW_LABELS).map(([key, label]) => {
          const v = key as View;
          const active = params.view === v;
          const Icon = VIEW_ICONS[v];
          const overdueCount = v === 'today' ? counts.overdue : 0;
          return (
            <button
              key={v}
              type="button"
              onClick={() => setParams((p) => ({ ...p, view: v, page: 1 }))}
              className={cn(
                'flex items-center gap-2 rounded px-3 py-2 text-xs font-medium transition-colors border',
                active
                  ? '!border-primary-200/60 bg-primary-500 text-on-primary shadow-sm'
                  : 'border-transparent bg-surface-container text-ink-muted hover:bg-surface-container hover:text-ink',
              )}
            >
              <Icon size={14} />
              <span className="capitalize">{label}</span>
              {overdueCount > 0 && v === 'today' && (
                <span className="ml-auto flex min-w-[20px] items-center justify-center rounded-sm bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {overdueCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bulk action bar */}
      {hasSelected && (
        <Card className="p-4 border border-primary-200/40 bg-primary-50">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-ink-muted">
              {selectedIds.size} selected
            </span>
            <Button onClick={bulkComplete} disabled={!hasPending}>
              <Check size={14} /> Mark selected done
            </Button>
            <Button variant="danger" onClick={bulkDelete}>
              <Trash2 size={14} /> Delete selected
            </Button>
            <Button variant="secondary" onClick={clearSelection}>
              Clear selection
            </Button>
          </div>
        </Card>
      )}

      {/* Loading / error */}
      {loading && !data && (
        <div className="flex justify-center p-10"><Spinner /></div>
      )}
      <ApiErrorView error={error} onRetry={reload} />

      {!loading && data && (
        <div>
          {pagedItems.length === 0 && (
            <EmptyState
              title="No follow-ups"
              subtitle={
                params.search || params.dateFrom || params.dateTo
                  ? 'No follow-ups match your filters.'
                  : `No ${params.view} follow-ups. Schedule one to get started.`
              }
              action={
                params.search || params.dateFrom || params.dateTo ? null : (
                  <Link href="/followups/new" className="btn-primary">
                    <Plus size={14} /> Schedule follow-up
                  </Link>
                )
              }
            />
          )}

          {pagedItems.length > 0 && (
            <Card>
              <Table
                head={[
                  <th key="select" className="th w-10">
                    {pagedItems.length > 0 ? (
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={toggleAll}
                        className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                      />
                    ) : null}
                  </th>,
                  <th key="contact" className="th">Contact</th>,
                  <th key="type" className="th">Type</th>,
                  <th key="scheduled" className="th">Scheduled</th>,
                  <th key="status" className="th">Status</th>,
                  <th key="assignee" className="th">Assignee</th>,
                  <th key="notes" className="th">Notes</th>,
                  <th key="actions" className="th">Actions</th>,
                ]}
              >
                {pagedItems.map((f) => {
                  const overdue = isOverdue(f.status, f.scheduledAt);
                  const selected = selectedIds.has(f.id);
                  const rowBusy = busyIds.has(f.id);
                  return (
                    <tr
                      key={f.id}
                      className={cn(
                        '[&>td]:border-b [&>td]:border-outline-variant transition-colors',
                        selected ? 'bg-primary-50/30' : '',
                        overdue && f.status === 'PENDING' ? 'bg-red-50/30' : '',
                      )}
                    >
                      <td className="td w-10">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelect(f.id)}
                          className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                        />
                      </td>
                      <td className="td">
                        <p className="font-medium text-ink">{f.contactName ?? f.leadName ?? '—'}</p>
                        <p className="text-xs text-ink-faint">
                          {f.leadNo ? `Lead #{f.leadNo}` : f.customerId ? 'Customer' : ''}
                          {f.contactPhone ? ` · ${f.contactPhone}` : ''}
                        </p>
                        {f.leadId && (
                          <Link
                            href={`/leads/${f.leadId}`}
                            className="text-xs text-primary-700 hover:underline"
                            title="Open lead"
                          >
                            Open lead
                          </Link>
                        )}
                      </td>
                      <td className="td">
                        <Badge tone="purple">{TYPE_LABELS[f.type] ?? f.type}</Badge>
                      </td>
                      <td className="td tabular-nums text-sm">
                        <div className="flex flex-col gap-0.5">
                          <span className={cn('font-medium', overdue && f.status === 'PENDING' ? 'text-red-700' : 'text-ink')}>
                            {formatDateTime(f.scheduledAt)}
                          </span>
                          {f.scheduledAt && <span className="text-xs text-ink-faint">{formatRelative(f.scheduledAt)}</span>}
                        </div>
                      </td>
                      <td className="td">
                        <StatusBadge status={f.status} />
                        {overdue && f.status === 'PENDING' && (
                          <span className="ml-1 inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                            <Clock size={10} /> Overdue
                          </span>
                        )}
                      </td>
                      <td className="td text-sm text-ink-muted">
                        {f.assigneeName ?? '—'}
                      </td>
                      <td className="td max-w-[260px] truncate text-sm text-ink-muted" title={f.notes ?? ''}>
                        {f.notes ?? '—'}
                      </td>
                      <td className="td">
                        <div className="flex gap-1">
                          {f.status === 'PENDING' && (
                            <>
                              <Button
                                variant="ghost"
                                className="!px-2 !py-1.5"
                                onClick={() => snooze(f.id, 1)}
                                title="Snooze 1 hour"
                                disabled={rowBusy}
                              >
                                <Clock size={14} />
                              </Button>
                              <Button
                                variant="ghost"
                                className="!px-2 !py-1.5"
                                onClick={() => snooze(f.id, 24)}
                                title="Snooze 1 day"
                                disabled={rowBusy}
                              >
                                <Clock size={14} className="rotate-180" />
                              </Button>
                              <Button
                                variant="ghost"
                                className="!px-2 !py-1.5"
                                onClick={() => setEditingId(f.id)}
                                title="Edit"
                                disabled={rowBusy}
                              >
                                <Mail size={14} />
                              </Button>
                              <Button
                                variant="ghost"
                                className="!px-2 !py-1.5"
                                onClick={() => setCompletingId(f.id)}
                                title="Mark done"
                                disabled={rowBusy}
                              >
                                <Check size={14} />
                              </Button>
                              {f.contactPhone ? (
                                <a
                                  href={whatsappHref(f.contactPhone, undefined) ?? ''}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={cn('btn-ghost !p-1.5 rounded hover:bg-surface-container', !whatsappHref(f.contactPhone, undefined) ? 'opacity-50 pointer-events-none' : '')}
                                  title="WhatsApp"
                                >
                                  <Phone size={14} />
                                </a>
                              ) : null}
                            </>
                          )}
                          <Menu
                            items={[
                              {
                                key: 'edit',
                                label: 'Edit',
                                onClick: () => setEditingId(f.id),
                              },
                              {
                                key: 'snooze1h',
                                label: 'Snooze 1 hour',
                                onClick: () => snooze(f.id, 1),
                              },
                              {
                                key: 'snooze1d',
                                label: 'Snooze 1 day',
                                onClick: () => snooze(f.id, 24),
                              },
                              ...(f.status === 'PENDING'
                                ? [{ key: 'done', label: 'Mark done', onClick: () => setCompletingId(f.id) }]
                                : []),
                              {
                                key: 'delete',
                                label: 'Delete',
                                danger: true,
                                onClick: () => setDeletingId(f.id),
                              },
                            ]}
                          />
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
        <EditFollowupDialog
          open={!!editingId}
          followup={editRow}
          users={users}
          onClose={() => setEditingId(null)}
          onSaved={() => {
            setEditingId(null);
            success('Follow-up updated');
          }}
        />
      )}
      {completeRow && (
        <CompleteFollowupDialog
          open={!!completingId}
          followup={completeRow}
          onClose={() => setCompletingId(null)}
          onCompleted={() => {
            setCompletingId(null);
            success('Follow-up completed');
          }}
        />
      )}
      {deleteRow && (
        <ConfirmDeleteDialog
          open={!!deletingId}
          followup={deleteRow}
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            success('Follow-up deleted');
            reload();
          }}
        />
      )}
    </div>
  );
}
