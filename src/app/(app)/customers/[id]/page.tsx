'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView, fetcher } from '@/lib/fetcher';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  Field,
  Input,
  Menu,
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
  Calendar,
  Check,
  Clock,
  Download,
  Edit2,
  Mail,
  Phone,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { whatsappHref } from '@/lib/leadUi';
import CustomerDocumentsPanel from '@/components/CustomerDocumentsPanel';

type TimelineKind = 'ACTIVITY' | 'BOOKING' | 'PAYMENT' | 'DOCUMENT';

type TimelineEntry = {
  id: string;
  kind: TimelineKind;
  title: string;
  detail: string | null;
  at: string;
  amount: number | null;
  status: string | null;
  refId: string;
  actorName: string | null;
};

type Customer360 = {
  customer: {
    id: string; customerNo: string; name: string; phone: string; whatsapp: string | null;
    email: string | null; pan: string | null; aadhaar: string | null;
    address: string | null; city: string | null; state: string | null; pincode: string | null;
    ownerName: string | null; createdAt: string; notes?: string | null;
  };
  lead: { id: string; leadNo: string; name: string; status: string; source: string | null } | null;
  projects: Array<{ id: string; name: string; code: string }>;
  summary: {
    bookingCount: number; activeBookings: number; totalSaleValue: number; totalReceived: number;
    totalOutstanding: number; documentCount: number; pendingDocuments: number;
  };
  timeline: TimelineEntry[];
};

type UserOption = { id: string; name: string; role: string };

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

// ---------------- Edit Customer Dialog ----------------

type EditCustomerDialogProps = {
  open: boolean;
  customer: Customer360['customer'];
  users: UserOption[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
};

function EditCustomerDialog({ open, customer, users, onClose, onSaved }: EditCustomerDialogProps) {
  const [form, setForm] = useState({
    name: customer.name,
    phone: customer.phone ?? '',
    whatsapp: customer.whatsapp ?? '',
    email: customer.email ?? '',
    ownerId: '',
    pan: customer.pan ?? '',
    aadhaar: customer.aadhaar ?? '',
    address: customer.address ?? '',
    city: customer.city ?? '',
    state: customer.state ?? '',
    pincode: customer.pincode ?? '',
    tags: (customer as any).tags ?? [],
    notes: customer.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const setTags = (tags: string[]) => setForm((f) => ({ ...f, tags }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/customers/${customer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          phone: form.phone.trim() || null,
          whatsapp: form.whatsapp.trim() || null,
          email: form.email.trim() || null,
          ownerId: form.ownerId || null,
          pan: form.pan.trim() || null,
          aadhaar: form.aadhaar.trim() || null,
          address: form.address.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          pincode: form.pincode.trim() || null,
          tags: form.tags,
          notes: form.notes.trim() || null,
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
      title="Edit customer"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Save changes</Button>
        </>
      }
    >
      <form className="space-y-4">
        <Field label="Full name"><Input value={form.name} onChange={set('name')} required /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={set('phone')} required /></Field>
        <Field label="WhatsApp"><Input value={form.whatsapp} onChange={set('whatsapp')} /></Field>
        <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Owner">
            <Select value={form.ownerId} onChange={set('ownerId')}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.replace(/_/g, ' ')})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="PAN"><Input value={form.pan} onChange={set('pan')} /></Field>
          <Field label="Aadhaar"><Input value={form.aadhaar} onChange={set('aadhaar')} /></Field>
        </div>
        <Field label="Address"><Input value={form.address} onChange={set('address')} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="City"><Input value={form.city} onChange={set('city')} /></Field>
          <Field label="State"><Input value={form.state} onChange={set('state')} /></Field>
          <Field label="Pincode"><Input value={form.pincode} onChange={set('pincode')} /></Field>
        </div>
        <Field label="Tags" hint="Comma-separated tags, e.g. VIP, NRI">
          <Textarea
            value={form.tags.join(', ')}
            onChange={(e) => setTags(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))}
            rows={2}
          />
        </Field>
        <Field label="Notes"><Textarea value={form.notes} onChange={set('notes')} rows={2} /></Field>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Confirm Delete Dialog ----------------

type ConfirmDeleteDialogProps = {
  open: boolean;
  customer: Customer360['customer'];
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDeleteDialog({ open, customer, onClose, onConfirm }: ConfirmDeleteDialogProps) {
  const [deleting, setDeleting] = useState(false);

  const confirm = async () => {
    setDeleting(true);
    try {
      await fetcher(`/api/customers/${customer.id}`, { method: 'DELETE' });
      await onConfirm();
    } catch (err) {
      setDeleting(false);
      throw err;
    }
  };

  return (
    <Dialog
      open={open}
      title="Delete customer"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={confirm} loading={deleting}>Delete</Button>
        </>
      }
    >
      <p className="text-body-sm text-ink-muted">
        Are you sure you want to delete <span className="font-medium text-ink">{customer.name}</span> ({customer.customerNo})?
        This cannot be undone.
      </p>
    </Dialog>
  );
}

// ---------------- Main Page ----------------

export default function CustomerDetailPage() {
  const { toasts, success, error: toastError } = useToast();
  const params = useParams<{ id: string }>();
  const id = params.id as string;
  const { data, error, loading, reload } = useApi<Customer360>(`/api/customers/${id}/history`, { deps: [id] });
  const [kind, setKind] = useState<TimelineKind | 'ALL'>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);

  const timeline = useMemo(
    () => (data?.timeline ?? []).filter((e) => kind === 'ALL' || e.kind === kind),
    [data, kind],
  );

  // Load users for owner dropdown in edit dialog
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

  if (loading && !data) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (error && !data) return <ApiErrorView error={error} onRetry={reload} />;
  if (!data) return <EmptyState title="Customer not found" />;

  const c = data.customer;
  const s = data.summary;

  const whatsappUrl = whatsappHref(c.whatsapp ?? c.phone, undefined);

  const when = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  };

  const rupee = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

  const editCustomer = async () => {
    try {
      const existing = await fetcher<Customer360['customer']>(`/api/customers/${id}`);
      setEditingId(id);
    } catch (err) {
      toastError((err as Error).message || 'Failed to load customer');
    }
  };

  const deleteCustomer = async () => {
    setDeletingId(id);
    try {
      await fetcher(`/api/customers/${id}`, { method: 'DELETE' });
      success('Customer deleted');
      // Navigate back to customers list
      // Can't use router here directly without import; use a simple redirect
      window.location.href = '/customers';
    } catch (err) {
      setDeletingId(null);
      toastError((err as Error).message || 'Failed to delete customer');
    }
  };

  const exportCustomer = () => {
    const rows = [
      `"ID","Customer No","Name","Phone","WhatsApp","Email","PAN","Aadhaar","Address","City","State","Pincode","Owner","Created","Notes"`,
      [
        `"${c.id}"`,
        `"${c.customerNo}"`,
        `"${c.name}"`,
        `"${c.phone ?? ''}"`,
        `"${c.whatsapp ?? ''}"`,
        `"${c.email ?? ''}"`,
        `"${c.pan ?? ''}"`,
        `"${c.aadhaar ?? ''}"`,
        `"${c.address ?? ''}"`,
        `"${c.city ?? ''}"`,
        `"${c.state ?? ''}"`,
        `"${c.pincode ?? ''}"`,
        `"${c.ownerName ?? ''}"`,
        `"${new Date(c.createdAt).toLocaleDateString('en-IN')}"`,
        `"${c.notes ?? ''}"`,
      ].join(','),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer-${c.customerNo}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success('Customer exported');
  };

  const KINDS: Array<TimelineKind | 'ALL'> = ['ALL', 'ACTIVITY', 'BOOKING', 'PAYMENT', 'DOCUMENT'];

  const KIND_TONE: Record<TimelineKind, 'blue' | 'green' | 'amber' | 'gray'> = {
    ACTIVITY: 'gray',
    BOOKING: 'blue',
    PAYMENT: 'green',
    DOCUMENT: 'amber',
  };

  return (
    <div>
      <ToastContainer toasts={toasts} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/customers" className="text-sm text-ink-muted hover:underline">← Customers</Link>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="text-xl font-semibold text-ink">{c.name}</h1>
            <Badge tone="gray">{c.customerNo}</Badge>
          </div>
          <p className="text-sm text-ink-muted">
            {[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact details'}
            {c.ownerName ? ` · Owner: ${c.ownerName}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={editCustomer}>
            <Edit2 size={14} /> Edit
          </Button>
          <Button variant="danger" onClick={() => setDeletingId(id)} disabled={deletingId === id}>
            <Trash2 size={14} /> Delete
          </Button>
          <Button variant="secondary" onClick={exportCustomer}>
            <Download size={14} /> Export
          </Button>
          <Link
            href={`/bookings?customerId=${id}`}
            className="btn-ghost !px-3 !py-2 rounded hover:bg-surface-container"
            title="Create booking"
          >
            <Plus size={14} />
          </Link>
          <Link
            href={`/followups/new`}
            className="btn-ghost !px-3 !py-2 rounded hover:bg-surface-container"
            title="Schedule follow-up"
          >
            <Calendar size={14} />
          </Link>
        </div>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Bookings" value={s.bookingCount} hint={`${s.activeBookings} active`} />
        <Stat label="Contract value" value={rupee.format(s.totalSaleValue)} />
        <Stat label="Received" value={rupee.format(s.totalReceived)} />
        <Stat label="Outstanding" value={rupee.format(s.totalOutstanding)} tone={s.totalOutstanding > 0 ? 'amber' : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="History" subtitle={`${timeline.length} event${timeline.length === 1 ? '' : 's'}`} />
            <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    kind === k ? 'bg-primary text-white' : 'bg-surface text-ink-muted hover:bg-line'
                  }`}
                >
                  {k === 'ALL' ? 'All' : k[0] + k.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            {timeline.length === 0 ? (
              <EmptyState title="Nothing here yet" subtitle="Events appear as bookings, payments, documents and notes are added." />
            ) : (
              <ol className="divide-y divide-line">
                {timeline.map((e) => (
                  <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                    <Badge tone={KIND_TONE[e.kind]} className="mt-0.5 shrink-0">{e.kind}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">{e.title}</p>
                      {e.detail && <p className="truncate text-sm text-ink-muted">{e.detail}</p>}
                      <p className="text-xs text-ink-faint">
                        {when(e.at)}
                        {e.actorName ? ` · ${e.actorName}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {e.amount !== null && <p className="font-medium text-ink">{rupee.format(e.amount)}</p>}
                      {e.status && <StatusBadge status={e.status} />}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <CustomerDocumentsPanel customerId={id} onChanged={reload} />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Contact & KYC" />
            <dl className="space-y-2 px-4 pb-4 text-sm">
              <Row label="Phone" value={
                c.phone ? (
                  <a href={`tel:${c.phone}`} className="text-primary-700 hover:underline">
                    {c.phone}
                  </a>
                ) : '—'
              } />
              <Row label="WhatsApp" value={
                c.whatsapp ? (
                  <a href={whatsappHref(c.whatsapp, undefined) ?? ''} target="_blank" rel="noopener noreferrer" className="text-primary-700 hover:underline">
                    {c.whatsapp}
                  </a>
                ) : '—'
              } />
              <Row label="Email" value={
                c.email ? (
                  <a href={`mailto:${c.email}`} className="text-primary-700 hover:underline">
                    {c.email}
                  </a>
                ) : '—'
              } />
              <Row label="PAN" value={c.pan ?? '—'} />
              <Row label="Aadhaar" value={c.aadhaar ?? '—'} />
              <Row label="Address" value={[c.address, c.city, c.state, c.pincode].filter(Boolean).join(', ') || '—'} />
              <Row label="Notes" value={c.notes ?? '—'} />
            </dl>
          </Card>

          <Card>
            <CardHeader title="Pipeline" />
            <div className="space-y-3 px-4 pb-4 text-sm">
              {data.lead ? (
                <div>
                  <p className="text-xs uppercase tracking-wide text-ink-faint">From lead</p>
                  <p className="font-medium text-ink">
                    <Link href={`/leads/${data.lead.id}`} className="hover:underline">{data.lead.name}</Link>
                  </p>
                  <p className="text-xs text-ink-muted">
                    {data.lead.leadNo} <StatusBadge status={data.lead.status} />
                    {data.lead.source ? ` · ${data.lead.source}` : ''}
                  </p>
                </div>
              ) : (
                <p className="text-ink-muted">No originating lead.</p>
              )}

              <div>
                <p className="text-xs uppercase tracking-wide text-ink-faint">Projects</p>
                {data.projects.length === 0 ? (
                  <p className="text-ink-muted">None yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {data.projects.map((p) => (
                      <li key={p.id} className="text-ink">{p.name} <span className="text-xs text-ink-faint">{p.code}</span></li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-line pt-3 text-sm">
                <div>
                  <p className="text-xs text-ink-faint">Documents</p>
                  <p className="font-medium text-ink">{s.documentCount}</p>
                </div>
                <div>
                  <p className="text-xs text-ink-faint">Pending</p>
                  <p className="font-medium text-ink">{s.pendingDocuments}</p>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Dialogs */}
      {editingId === id && (
        <EditCustomerDialog
          open
          customer={c}
          users={users}
          onClose={() => setEditingId(null)}
          onSaved={() => {
            setEditingId(null);
            success('Customer updated');
            reload();
          }}
        />
      )}
      {deletingId === id && (
        <ConfirmDeleteDialog
          open
          customer={c}
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            success('Customer deleted');
            window.location.href = '/customers';
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null | React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-ink-faint">{label}</dt>
      <dd className="text-right text-ink">{value || '—'}</dd>
    </div>
  );
}
