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
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  Table,
  cn,
} from '@/components/ui';
import { Calendar, Check, Download, Edit2, Mail, Phone, Plus, Trash2, User, Users, X } from 'lucide-react';
import { PAYOUT_BATCH_STATUS, PAYOUT_STATUS } from '@/lib/constants';
import { whatsappHref } from '@/lib/leadUi';

type Me = {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    permissions: string[];
    isSuperAdmin: boolean;
  };
};

type Batch = {
  id: string;
  batchNo: string;
  status: string;
  totalAmount: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  createdById: string | null;
  createdByName?: string | null;
  createdAt: string;
  processedAt: string | null;
  transactionCount: number;
  transactions?: Array<{
    id: string;
    personId: string | null;
    personName?: string | null;
    personRole?: string | null;
    amount: string | null;
    status: string;
    paidAt: string | null;
    snapshotId: string | null;
  }>;
};

type Dashboard = {
  batchesCount: number;
  drafts: number;
  pending: number;
  processed: number;
  paid: number;
  byPerson: Array<{
    id: string;
    name: string;
    payable: number;
    paid: number;
  }>;
};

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

function formatMoney(v: string | null | undefined): string {
  if (!v) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  return `₹ ${n.toLocaleString('en-IN')}`;
}

function formatDate(v: string | null | undefined): string {
  if (!v) return '—';
  return new Date(v).toLocaleDateString('en-IN');
}

export default function PayoutsPage() {
  const me = useApi<Me>('/api/auth/me');
  const canManage = Boolean(
    me.data?.user?.isSuperAdmin || me.data?.user?.permissions?.includes('payouts.manage'),
  );

  const { data: batchesData, error: batchesError, loading: batchesLoading, reload: reloadBatches } =
    useApi<{ items: Batch[] }>(me.data && canManage ? '/api/payouts' : null);

  const { data: dashData, error: dashError, loading: dashLoading, reload: reloadDash } =
    useApi<Dashboard | null>(me.data && canManage ? '/api/payouts/dashboard' : null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [periodFrom, setPeriodFrom] = useState<string>('');
  const [periodTo, setPeriodTo] = useState<string>('');
  const [open, setOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState<Batch | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const { toasts, success, error: showError } = useToast();

  const act = async (id: string, action: 'process' | 'finalize') => {
    setBusyId(id);
    try {
      await fetcher(`/api/payouts/${id}`, { method: 'POST', body: JSON.stringify({ action }) });
      success(action === 'process' ? 'Batch processed' : 'Batch finalized');
      await reloadBatches();
      await reloadDash();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const reverseTx = async (txId: string): Promise<void> => {
    if (!window.confirm('Reverse this payout transaction? The commission snapshot will return to payable status.')) return;
    try {
      await fetcher(`/api/payouts/tx/${txId}`, { method: 'POST' });
      success('Transaction reversed');
      await reloadBatches();
      await reloadDash();
      setDetailBatch(null);
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const exportCsv = async () => {
    const items = batchesData?.items ?? [];
    const headers = ['Batch No', 'Status', 'Period From', 'Period To', 'Total Amount', 'Transaction Count', 'Created At'];
    const rows = items.map((b) => [
      b.batchNo,
      b.status,
      b.periodFrom ?? '',
      b.periodTo ?? '',
      b.totalAmount ?? '0',
      String(b.transactionCount),
      b.createdAt,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payouts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success('Payouts exported to CSV');
  };

  const filteredBatches = useMemo(() => {
    const items = batchesData?.items ?? [];
    const q = search.toLowerCase();
    return items.filter((b) => {
      const matchSearch = b.batchNo.toLowerCase().includes(q) || (b.createdByName ?? '').toLowerCase().includes(q);
      const matchStatus = statusFilter ? b.status === statusFilter : true;
      const matchFrom = periodFrom ? (b.periodFrom ?? '') >= periodFrom : true;
      const matchTo = periodTo ? (b.periodTo ?? '') <= periodTo : true;
      return matchSearch && matchStatus && matchFrom && matchTo;
    });
  }, [batchesData?.items, search, statusFilter, periodFrom, periodTo]);

  const totalPages = Math.max(1, Math.ceil(filteredBatches.length / pageSize));
  const currentPageItems = filteredBatches.slice((page - 1) * pageSize, page * pageSize);

  // Session still loading
  if (me.loading) {
    return (
      <div>
        <PageHeader title="Payouts" subtitle="Commission payout batches" />
        <div className="flex justify-center p-10"><Spinner /></div>
      </div>
    );
  }

  // Not authorized
  if (!canManage) {
    return (
      <div>
        <PageHeader title="Payouts" subtitle="Commission payout batches" />
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-6 text-center">
          <p className="text-sm font-medium text-amber-800">
            Payout management is restricted to administrators.
          </p>
          <p className="mt-1 text-xs text-amber-700">
            Your role ({me.data?.user?.role?.replace(/_/g, ' ') ?? '—'}) does not have permission to view or manage payout batches.
          </p>
        </div>
      </div>
    );
  }

  const dash = dashData;
  const totalPending = dash?.byPerson.reduce((s, p) => s + p.payable, 0) ?? 0;
  const totalPaid = dash?.byPerson.reduce((s, p) => s + p.paid, 0) ?? 0;

  return (
    <div>
      <PageHeader title="Payouts" subtitle="Commission payout batches"
        action={<Button onClick={() => setOpen(true)}>New batch</Button>} />

      <ToastContainer toasts={toasts} />

      {batchesLoading && !batchesData && <div className="flex justify-center p-10"><Spinner /></div>}
      {dashLoading && !dash && <div className="flex justify-center p-10"><Spinner /></div>}
      {batchesError && <ApiErrorView error={batchesError} onRetry={reloadBatches} />}
      {dashError && <ApiErrorView error={dashError} onRetry={reloadDash} />}

      {/* Stats bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat label="Total batches" value={dash?.batchesCount ?? 0} hint={dash?.drafts ? `${dash.drafts} draft` : ''} />
        <Stat label="Pending payouts" value={formatMoney(String(totalPending))} hint="Commissions payable but not yet paid out" />
        <Stat label="Processed" value={dash?.processed ?? 0} hint={`₹ ${Number(dash?.processed ?? 0).toLocaleString('en-IN')} in processed batches`} />
        <Stat label="Paid out" value={formatMoney(String(totalPaid))} hint="Actual money paid to staff" />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <div className="relative w-full sm:w-64">
          <Field label="Search batch no / creator">
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search batches…" />
          </Field>
        </div>
        <div className="relative w-full sm:w-48">
          <Field label="Status">
            <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {PAYOUT_BATCH_STATUS.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="relative w-full sm:w-48">
          <Field label="Period from">
            <Input type="date" value={periodFrom} onChange={(e) => { setPeriodFrom(e.target.value); setPage(1); }} />
          </Field>
        </div>
        <div className="relative w-full sm:w-48">
          <Field label="Period to">
            <Input type="date" value={periodTo} onChange={(e) => { setPeriodTo(e.target.value); setPage(1); }} />
          </Field>
        </div>
        <div className="flex items-end gap-2">
          <Button variant="secondary" onClick={() => { setSearch(''); setStatusFilter(''); setPeriodFrom(''); setPeriodTo(''); setPage(1); }}>
            Clear filters
          </Button>
          <Button onClick={exportCsv} disabled={filteredBatches.length === 0}>
            <Download size={16} className="mr-2" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Batch list */}
      <div className="overflow-x-auto">
        <Table head={['Batch no', 'Status', 'Period', 'Total amount', 'Transactions', 'Created', 'Actions']}>
          {currentPageItems.map((b) => (
            <tr key={b.id}>
              <td className="td text-ink font-medium">
                <button onClick={() => { setDetailBatch(b); setOpen(true); }} className="text-primary hover:underline">
                  {b.batchNo}
                </button>
              </td>
              <td className="td"><StatusBadge status={b.status} /></td>
              <td className="td text-ink-muted text-sm">
                {formatDate(b.periodFrom)} — {formatDate(b.periodTo)}
              </td>
              <td className="td tabular-nums text-ink">{b.totalAmount ? formatMoney(b.totalAmount) : '—'}</td>
              <td className="td tabular-nums text-ink">{b.transactionCount}</td>
              <td className="td text-ink-muted text-sm">{formatDate(b.createdAt)}</td>
              <td className="td">
                <div className="flex items-center gap-2">
                  {b.status === 'DRAFT' && (
                    <Button disabled={busyId === b.id} loading={busyId === b.id} className="!px-3 !py-1.5 text-sm" onClick={() => act(b.id, 'process')}>
                      Process
                    </Button>
                  )}
                  {b.status === 'PROCESSED' && (
                    <Button disabled={busyId === b.id} loading={busyId === b.id} className="!px-3 !py-1.5 text-sm" onClick={() => act(b.id, 'finalize')}>
                      Finalize
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {currentPageItems.length === 0 && (
            <tr>
              <td colSpan={7} className="td text-center py-8 text-ink-muted">
                No payout batches found
              </td>
            </tr>
          )}
        </Table>
      </div>

      {filteredBatches.length > 0 && (
        <Pagination page={page} total={filteredBatches.length} pageSize={pageSize} onChange={setPage} />
      )}

      {batchesData && batchesData.items.length === 0 && (
        <EmptyState title="No payout batches" subtitle="Create your first commission payout batch to start paying out commissions."
          action={<Button onClick={() => setOpen(true)}>Create first batch</Button>} />
      )}

      {/* Create batch dialog */}
      <BatchDialog open={open} onClose={() => setOpen(false)} onDone={() => { setOpen(false); reloadBatches(); reloadDash(); }} />

      {/* Batch detail dialog */}
      <BatchDetailDialog
        open={detailBatch !== null}
        batch={detailBatch}
        onClose={() => setDetailBatch(null)}
        onReverseTx={reverseTx}
      />
    </div>
  );
}

// ---------------- Pagination ----------------

function Pagination({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-4 text-body-md">
      <span className="text-outline">
        {total.toLocaleString('en-IN')} results · page {page}/{pages}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" className="!px-4 !py-1.5" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Prev
        </Button>
        <Button variant="secondary" className="!px-4 !py-1.5" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

// ---------------- Create batch dialog ----------------

function BatchDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ periodFrom: '', periodTo: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {};
      if (form.periodFrom) body.periodFrom = form.periodFrom;
      if (form.periodTo) body.periodTo = form.periodTo;
      await fetcher('/api/payouts', { method: 'POST', body: JSON.stringify(body) });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="New payout batch"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>Create batch</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Period from (optional)"><Input type="date" value={form.periodFrom} onChange={set('periodFrom')} placeholder="Include commissions payable on or after" /></Field>
        <Field label="Period to (optional)"><Input type="date" value={form.periodTo} onChange={set('periodTo')} placeholder="Include commissions payable on or before" /></Field>
        <p className="text-xs text-ink-muted">Leaving both fields empty creates a batch from all payable commissions not yet in a batch.</p>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

// ---------------- Batch detail dialog ----------------

type BatchDetailDialogProps = {
  open: boolean;
  batch: Batch | null;
  onClose: () => void;
  onReverseTx: (txId: string) => Promise<void>;
};

function BatchDetailDialog({ open, batch, onClose, onReverseTx }: BatchDetailDialogProps) {
  const [reverseBusy, setReverseBusy] = useState<string | null>(null);

  if (!batch || !open) return null;

  const txs = batch.transactions ?? [];

  const reverseWithBusy = (txId: string) => {
    setReverseBusy(txId);
    onReverseTx(txId).finally(() => setReverseBusy(null));
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Batch ${batch.batchNo}`}
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-headline-sm text-ink">{batch.batchNo}</h3>
            <p className="text-sm text-ink-muted">
              Status: <StatusBadge status={batch.status} /> · {formatDate(batch.periodFrom)} — {formatDate(batch.periodTo)} · Created {formatDate(batch.createdAt)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold tabular-nums text-ink">{formatMoney(batch.totalAmount)}</p>
            <p className="text-xs text-ink-muted">{batch.transactionCount} transaction{batch.transactionCount !== 1 ? 's' : ''}</p>
          </div>
        </div>

        {txs.length === 0 ? (
          <EmptyState title="No transactions in this batch" />
        ) : (
          <Table head={['Person', 'Role', 'Amount', 'Status', 'Paid at', 'Actions']}>
            {txs.map((t) => (
              <tr key={t.id}>
                <td className="td text-ink">{t.personName ?? t.personId ?? '—'}</td>
                <td className="td text-ink-muted text-xs">{t.personRole ?? '—'}</td>
                <td className="td tabular-nums text-ink">{formatMoney(t.amount)}</td>
                <td className="td"><StatusBadge status={t.status} /></td>
                <td className="td text-ink-muted text-sm">{formatDate(t.paidAt)}</td>
                <td className="td">
                  {t.status === 'PAID' && (
                    <Button variant="danger" disabled={reverseBusy === t.id} loading={reverseBusy === t.id} className="!px-3 !py-1.5 text-sm" onClick={() => reverseWithBusy(t.id)}>
                      Reverse
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Dialog>
  );
}
