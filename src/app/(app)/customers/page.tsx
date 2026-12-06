'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Calendar, Check, Clock, Download, Mail, Phone, Plus, Search, Trash2, User, Users, X, Edit2 } from 'lucide-react';
import { whatsappHref } from '@/lib/leadUi';

type Customer = {
  id: string;
  customerNo: string;
  name: string;
  phone: string;
  email: string;
  whatsapp?: string | null;
  pan?: string | null;
  aadhaar?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  tags?: string[] | null;
  notes?: string | null;
  leadName?: string | null;
  leadNo?: string | null;
  ownerName?: string | null;
  ownerId?: string | null;
  createdAt: string;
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

// ---------------- Create / Edit Customer Dialog ----------------

type CustomerDialogProps = {
  open: boolean;
  customer: Customer | null;
  users: UserOption[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
};

function CustomerDialog({ open, customer, users, onClose, onSaved }: CustomerDialogProps) {
  const isEdit = customer !== null;
  const [form, setForm] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    whatsapp: customer?.whatsapp ?? '',
    email: customer?.email ?? '',
    leadId: '',
    ownerId: customer?.ownerId ? '' : '',
    pan: customer?.pan ?? '',
    aadhaar: customer?.aadhaar ?? '',
    address: customer?.address ?? '',
    city: customer?.city ?? '',
    state: customer?.state ?? '',
    pincode: customer?.pincode ?? '',
    tags: customer?.tags ?? [],
    notes: customer?.notes ?? '',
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
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        whatsapp: form.whatsapp.trim() || null,
        email: form.email.trim() || null,
        pan: form.pan.trim() || null,
        aadhaar: form.aadhaar.trim() || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        pincode: form.pincode.trim() || null,
        ownerId: form.ownerId || null,
        tags: form.tags,
        notes: form.notes.trim() || null,
      };
      if (isEdit && customer) {
        await fetcher(`/api/customers/${customer.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        await fetcher('/api/customers', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      await onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={isEdit ? 'Edit customer' : 'New customer'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>
            {isEdit ? 'Save changes' : 'Create customer'}
          </Button>
        </>
      }
    >
      <form className="space-y-4">
        <Field label="Full name" hint="Customer's full name">
          <Input value={form.name} onChange={set('name')} required placeholder="Customer name" />
        </Field>
        <Field label="Phone" hint="Primary contact number">
          <Input value={form.phone} onChange={set('phone')} required placeholder="+91 98765 43210" />
        </Field>
        <Field label="WhatsApp" hint="WhatsApp number (leave same as phone if identical)">
          <Input value={form.whatsapp} onChange={set('whatsapp')} placeholder="+91 98765 43210" />
        </Field>
        <Field label="Email" hint="Optional">
          <Input type="email" value={form.email} onChange={set('email')} placeholder="name@example.com" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Lead (optional)" hint="Link this customer to an existing lead">
            <Select value={form.leadId} onChange={set('leadId')}>
              <option value="">No lead</option>
            </Select>
          </Field>
          <Field label="Owner" hint="Salesperson who owns this customer">
            <Select value={form.ownerId} onChange={set('ownerId')}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.replace(/_/g, ' ')})
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="PAN">
            <Input value={form.pan} onChange={set('pan')} placeholder="ABCDE1234F" />
          </Field>
          <Field label="Aadhaar">
            <Input value={form.aadhaar} onChange={set('aadhaar')} placeholder="1234 5678 9012" />
          </Field>
        </div>
        <Field label="Address">
          <Input value={form.address} onChange={set('address')} placeholder="House no., street, area" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="City">
            <Input value={form.city} onChange={set('city')} placeholder="City" />
          </Field>
          <Field label="State">
            <Input value={form.state} onChange={set('state')} placeholder="State" />
          </Field>
          <Field label="Pincode">
            <Input value={form.pincode} onChange={set('pincode')} placeholder="Pincode" />
          </Field>
        </div>
        <Field label="Tags" hint="Comma-separated tags, e.g. VIP, NRI, Hot lead">
          <Textarea
            value={form.tags.join(', ')}
            onChange={(e) => setTags(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))}
            placeholder="VIP, NRI"
            rows={2}
          />
        </Field>
        <Field label="Notes">
          <Textarea value={form.notes} onChange={set('notes')} placeholder="Customer notes…" rows={2} />
        </Field>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Confirm Delete Dialog ----------------

type ConfirmDeleteDialogProps = {
  open: boolean;
  customer: Customer;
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
          <Button variant="danger" onClick={confirm} loading={deleting}>
            Delete
          </Button>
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

export default function CustomersPage() {
  const { toasts, success, error: showError } = useToast();
  const [params, setParams] = useState({
    page: 1,
    pageSize: 50,
    search: '',
    ownerId: '',
    city: '',
    state: '',
    tags: '',
    dateFrom: '',
    dateTo: '',
  });
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceRef = useRef<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);

  const url = useMemo(() => {
    const sp = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (debouncedQ) sp.set('q', debouncedQ);
    if (params.ownerId) sp.set('ownerId', params.ownerId);
    return `/api/customers?${sp.toString()}`;
  }, [params.page, params.pageSize, debouncedQ, params.ownerId]);

  const { data, error, loading, reload } = useApi<{ items: Customer[]; total: number }>(
    url,
    { deps: [url] },
  );

  // Load users for owner filter
  useEffect(() => {
    if (usersLoaded) return;
    let cancelled = false;
    fetcher<{ items: UserOption[] }>('/api/users/assignable')
      .then((res) => {
        if (!cancelled) setUsers(res.items ?? []);
      })
      .catch(() => {
        // Ignore — owner filter will be empty if not available
      })
      .finally(() => {
        if (!cancelled) setUsersLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [usersLoaded]);

  // Debounced search with cleanup
  useEffect(() => {
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => setDebouncedQ(params.search), 400);
    return () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    };
  }, [params.search]);

  // Apply filters client-side
  const allItems = useMemo(() => {
    let items = (data?.items ?? []) as Customer[];
    const search = debouncedQ.toLowerCase().trim();
    const tags = params.tags.toLowerCase().trim();
    const from = params.dateFrom ? new Date(params.dateFrom).getTime() : null;
    const to = params.dateTo ? new Date(params.dateTo).setHours(23, 59, 59, 999) : null;

    items = items.filter((c) => {
      if (search) {
        const haystack = [c.name, c.customerNo, c.phone, c.email, c.ownerName, c.leadName, c.leadNo]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      if (tags) {
        const customerTags = (c.tags ?? []).map((t) => t.toLowerCase());
        if (!customerTags.includes(tags)) return false;
      }
      if (from || to) {
        const t = c.createdAt ? new Date(c.createdAt).getTime() : null;
        if (!t) return false;
        if (from && t < from) return false;
        if (to && t > to) return false;
      }
      return true;
    });

    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return items;
  }, [data, debouncedQ, params.tags, params.dateFrom, params.dateTo]);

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
    return pagedItems.every((c) => selectedIds.has(c.id));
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
    else setSelectedIds(new Set(pagedItems.map((c) => c.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const hasSelected = selectedIds.size > 0;

  const editCustomer = (c: Customer) => {
    setEditingId(c.id);
  };

  const deleteCustomer = (c: Customer) => {
    setDeletingId(c.id);
  };

  const bulkDelete = async () => {
    const ids = [...selectedIds];
    if (!window.confirm(`Delete ${ids.length} customer${ids.length > 1 ? 's' : ''}?`)) return;
    for (const id of ids) {
      await fetcher(`/api/customers/${id}`, { method: 'DELETE' });
    }
    success(`Deleted ${ids.length} customer${ids.length > 1 ? 's' : ''}`);
    reload();
    clearSelection();
  };

  const exportCSV = () => {
    const rows = allItems.map((c) => {
      const esc = (v: unknown) => String(v ?? '').replace(/"/g, '""');
      return [
        `"${esc(c.id)}"`,
        `"${esc(c.customerNo)}"`,
        `"${esc(c.name)}"`,
        `"${esc(c.phone)}"`,
        `"${esc(c.email)}"`,
        `"${esc(c.leadNo ?? '')}"`,
        `"${esc(c.ownerName ?? '')}"`,
        `"${esc(new Date(c.createdAt).toLocaleDateString('en-IN'))}"`,
      ].join(',');
    });
    const csv = [
      '"ID","Customer No","Name","Phone","Email","Lead No","Owner","Created"',
      ...rows,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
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
      withPhone: items.filter((c) => c.phone).length,
    };
  }, [data]);

  const editRow = pagedItems.find((c) => c.id === editingId);
  const deleteRow = pagedItems.find((c) => c.id === deletingId);

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} />

      <PageHeader
        title="Customers"
        subtitle={`Converted prospects with booking history · ${counts.total} total`}
        action={
          <>
            <Button onClick={() => setEditingId(null)}>New customer</Button>
            <Button variant="secondary" onClick={exportCSV} disabled={!data || allItems.length === 0}>
              <Download size={14} /> Export
            </Button>
          </>
        }
      />

      {/* Stats bar */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">Total customers</p>
          <p className="text-xl font-semibold text-ink">{counts.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">With phone</p>
          <p className="text-xl font-semibold text-ink">{counts.withPhone}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">With lead</p>
          <p className="text-xl font-semibold text-ink">
            {itemsWithLead(pagedItems)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-outline">This month</p>
          <p className="text-xl font-semibold text-ink">{itemsThisMonth(pagedItems)}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-4 md:gap-6">
          <div className="flex-1 min-w-[220px]">
            <Field label="Search">
              <Input
                placeholder="Search name, phone, email, customer no…"
                value={params.search}
                onChange={(e) => {
                  setParams((p) => ({ ...p, search: e.target.value, page: 1 }));
                }}
              />
            </Field>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Field label="Owner">
              <Select
                value={params.ownerId}
                onChange={(e) => setParams((p) => ({ ...p, ownerId: e.target.value, page: 1 }))}
              >
                <option value="">All owners</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role.replace(/_/g, ' ')})
                  </option>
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
          <div className="flex-1 min-w-[180px]">
            <Field label="Tags">
              <Input value={params.tags} onChange={(e) => setParams((p) => ({ ...p, tags: e.target.value, page: 1 }))} placeholder="e.g. VIP" />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="From date">
              <Input type="date" value={params.dateFrom} onChange={(e) => setParams((p) => ({ ...p, dateFrom: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Field label="To date">
              <Input type="date" value={params.dateTo} onChange={(e) => setParams((p) => ({ ...p, dateTo: e.target.value, page: 1 }))} />
            </Field>
          </div>
          <div className="flex items-end gap-2">
            <Button variant="secondary" onClick={() => setParams((p) => ({ ...p, search: '', ownerId: '', city: '', state: '', tags: '', dateFrom: '', dateTo: '', page: 1 }))}>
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
              title="No customers found"
              subtitle={
                params.search || params.city || params.state || params.tags || params.dateFrom || params.dateTo
                  ? 'No customers match your filters.'
                  : 'No customers yet. Create your first customer.'
              }
              action={
                params.search || params.city || params.state || params.tags || params.dateFrom || params.dateTo ? null : (
                  <Button onClick={() => setEditingId(null)}>
                    <Plus size={14} /> Create customer
                  </Button>
                )
              }
            />
          )}

          {pagedItems.length > 0 && (
            <Card>
              <Table
                head={[
                  pagedItems.length > 0 ? (
                    <input
                      key="select"
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={toggleAll}
                      aria-label="Select all customers"
                      className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                    />
                  ) : null,
                  'Customer',
                  'Contact',
                  'Lead',
                  'Owner',
                  'Created',
                  'Actions',
                ]}
              >
                {pagedItems.map((c) => {
                  const selected = selectedIds.has(c.id);
                  const rowBusy = busyIds.has(c.id);
                  const whatsappUrl = whatsappHref(c.whatsapp ?? c.phone, undefined);
                  return (
                    <tr
                      key={c.id}
                      className={cn(
                        '[&>td]:border-b [&>td]:border-outline-variant transition-colors',
                        selected ? 'bg-primary-50/30' : '',
                      )}
                    >
                      <td className="td w-10">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelect(c.id)}
                          className="rounded border-outline-variant text-primary-200 focus:ring-primary-200"
                        />
                      </td>
                      <td className="td">
                        <Link href={`/customers/${c.id}`} className="font-medium text-primary hover:underline">
                          {c.name}
                        </Link>
                        <p className="text-xs text-ink-faint">{c.customerNo}</p>
                      </td>
                      <td className="td">
                        <div className="flex flex-col gap-1">
                          {c.phone ? (
                            <a
                              href={`tel:${c.phone}`}
                              className="text-ink-muted hover:text-primary-700 hover:underline text-sm"
                              title="Call"
                            >
                              <Phone size={12} /> {c.phone}
                            </a>
                          ) : (
                            <span className="text-xs text-ink-faint">—</span>
                          )}
                          {whatsappUrl ? (
                            <a
                              href={whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-ink-muted hover:text-primary-700 hover:underline"
                              title="WhatsApp"
                            >
                              <Mail size={12} /> WhatsApp
                            </a>
                          ) : null}
                          {c.email ? (
                            <a
                              href={`mailto:${c.email}`}
                              className="text-xs text-ink-muted hover:text-primary-700 hover:underline"
                              title="Email"
                            >
                              <Mail size={12} /> {c.email}
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td className="td text-ink-muted">
                        {c.leadNo ? (
                          <>
                            <p className="font-medium text-ink">{c.leadNo}</p>
                            <p className="text-xs text-ink-faint">{c.leadName || ''}</p>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="td text-ink-muted">{c.ownerName || '—'}</td>
                      <td className="td text-ink-faint text-sm">{new Date(c.createdAt).toLocaleDateString('en-IN')}</td>
                      <td className="td">
                        <div className="flex gap-1">
                          <Button variant="ghost" className="!px-2 !py-1.5" onClick={() => editCustomer(c)} title="Edit" disabled={rowBusy}>
                            <Edit2 size={14} />
                          </Button>
                          <Button variant="ghost" className="!px-2 !py-1.5" onClick={() => deleteCustomer(c)} title="Delete" disabled={rowBusy}>
                            <Trash2 size={14} />
                          </Button>
                          <Menu items={[
                            { key: 'edit', label: 'Edit', onClick: () => editCustomer(c) },
                            { key: 'delete', label: 'Delete', danger: true, onClick: () => deleteCustomer(c) },
                          ]} />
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
        <CustomerDialog
          open={!!editingId}
          customer={editRow}
          users={users}
          onClose={() => setEditingId(null)}
          onSaved={() => {
            setEditingId(null);
            success('Customer saved');
            reload();
          }}
        />
      )}
      {deleteRow && (
        <ConfirmDeleteDialog
          open={!!deletingId}
          customer={deleteRow}
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            success('Customer deleted');
            reload();
          }}
        />
      )}
      {!editingId && !deletingId && (
        <CustomerDialog
          open={false}
          customer={null}
          users={users}
          onClose={() => {}}
          onSaved={() => {
            success('Customer created');
            reload();
          }}
        />
      )}
    </div>
  );
}

function itemsWithLead(items: Customer[]): number {
  return items.filter((c) => c.leadNo).length;
}

function itemsThisMonth(items: Customer[]): number {
  const now = new Date();
  return items.filter((c) => {
    const d = new Date(c.createdAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
}
