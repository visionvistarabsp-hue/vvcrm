'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi, fetcher } from '@/lib/fetcher';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Stat,
  Table,
  cn,
} from '@/components/ui';
import { Calendar, Check, Download, Edit2, Mail, Phone, Plus, Trash2, User, Users, X } from 'lucide-react';
import { formatDate, inr } from '@/lib/utils';
import { PAYMENT_METHODS, AGING_BUCKETS } from '@/lib/constants';

type Aging = { key: string; label: string; count: number; amount: number };
type Overdue = {
  milestoneId: string; bookingId: string; bookingNo: string; customerName: string;
  projectName: string; salespersonName: string | null; name: string;
  dueDate: string; amount: number; paidAmount: number; outstanding: number; daysOverdue: number;
};
type Report = {
  totalOutstanding: number;
  totalOverdue: number;
  overdueCount: number;
  buckets: Aging[];
  overdue: Overdue[];
};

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

const BUCKET_TONE: Record<string, string> = {
  current: 'text-ink-muted',
  d1_30: 'text-amber-600',
  d31_60: 'text-orange-600',
  d61_90: 'text-rose-500',
  d90plus: 'text-rose-700',
};

const toneFor = (days: number) =>
  days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90plus';

function ProgressBar({ pct, tone }: { pct: number; tone: string }) {
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-clay-dark">
      <div className={tone} style={{ width: `${Math.min(100, pct)}%`, height: '100%' }} />
    </div>
  );
}

export default function CollectionsPage() {
  const { data, error, loading, reload } = useApi<Report>('/api/collections');
  const [target, setTarget] = useState<Overdue | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [reference, setReference] = useState('');
  const [paymentDate, setPaymentDate] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [salespersonFilter, setSalespersonFilter] = useState<string>('');
  const [bucketFilter, setBucketFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const { toasts, success, error: showError } = useToast();

  const [projects, setProjects] = useState<ProjectOption[]>([]);

  useEffect(() => {
    fetcher<{ items: ProjectOption[] }>('/api/projects?limit=100')
      .then((r) => setProjects(r.items))
      .catch(() => { });
  }, []);

  const allOverdue = useMemo(() => data?.overdue ?? [], [data]);

  const salespersonOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of allOverdue) if (o.salespersonName) set.add(o.salespersonName);
    return Array.from(set).sort();
  }, [allOverdue]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return allOverdue.filter((o) => {
      const matchSearch = o.customerName.toLowerCase().includes(q)
        || o.bookingNo.toLowerCase().includes(q)
        || o.projectName.toLowerCase().includes(q)
        || o.name.toLowerCase().includes(q);
      const matchProject = projectFilter ? o.projectName === projectFilter : true;
      const matchSalesperson = salespersonFilter ? o.salespersonName === salespersonFilter : true;
      let matchBucket = true;
      if (bucketFilter) {
        const days = o.daysOverdue;
        const bucket = AGING_BUCKETS.find((b) => b.key === bucketFilter);
        if (bucket) matchBucket = days >= bucket.min && days < bucket.max;
      }
      return matchSearch && matchProject && matchSalesperson && matchBucket;
    });
  }, [allOverdue, search, projectFilter, salespersonFilter, bucketFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openRecord = (row: Overdue) => {
    setTarget(row);
    setAmount(String(row.outstanding));
    setMethod(PAYMENT_METHODS[0]);
    setReference('');
    setPaymentDate('');
  };

  const closeRecord = () => setTarget(null);

  const submit = async () => {
    if (!target) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      showError('Enter an amount greater than zero.');
      return;
    }
    if (value > target.outstanding) {
      showError(`That is more than the ${inr(target.outstanding)} outstanding.`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetcher<{ paymentId: string; receiptNo: string | null }>(
        '/api/collections/payment',
        {
          method: 'POST',
          body: JSON.stringify({
            bookingId: target.bookingId,
            milestoneId: target.milestoneId,
            amount: value,
            method,
            reference: reference.trim() || null,
            paymentDate: paymentDate || undefined,
            autoAllocate: false,
          }),
        },
      );
      setTarget(null);
      setAmount('');
      setReference('');
      setPaymentDate('');
      success('Payment recorded');
      if (res.receiptNo) {
        success(`Receipt ${res.receiptNo} issued`);
      }
      reload();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const headers = ['Customer', 'Booking', 'Project', 'Salesperson', 'Instalment', 'Due Date', 'Outstanding', 'Days Overdue'];
    const rowsCsv = filtered.map((o) => [
      o.customerName,
      o.bookingNo,
      o.projectName,
      o.salespersonName ?? '',
      o.name,
      o.dueDate,
      o.outstanding,
      o.daysOverdue,
    ]);
    const csv = [headers.join(','), ...rowsCsv.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collections-overdue-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success('Overdue list exported to CSV');
  };

  if (loading && !data) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (error && !data) {
    showError(error.message);
    return (
      <div className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
        {error.message}
      </div>
    );
  }
  if (!data) return <EmptyState title="No collection data" />;

  return (
    <div>
      <PageHeader title="Collections" subtitle="What is owed, how late it is, and who to chase"
        action={
          <div className="flex items-center gap-2">
            <Select value={projectFilter} onChange={(e) => { setProjectFilter(e.target.value); setPage(1); }} className="!w-48">
              <option value="">All projects</option>
              {projects.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
            </Select>
            <Select value={salespersonFilter} onChange={(e) => { setSalespersonFilter(e.target.value); setPage(1); }} className="!w-44">
              <option value="">All salespeople</option>
              {salespersonOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
            <Select value={bucketFilter} onChange={(e) => { setBucketFilter(e.target.value); setPage(1); }} className="!w-44">
              <option value="">All buckets</option>
              {AGING_BUCKETS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
            </Select>
            <Button onClick={exportCsv} disabled={filtered.length === 0}>
              <Download size={14} className="mr-1" /> Export CSV
            </Button>
          </div>
        }
      />

      <ToastContainer toasts={toasts} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Outstanding" value={inr(data.totalOutstanding)} hint="All open milestones" />
        <Stat label="Overdue" value={inr(data.totalOverdue)} hint="Past the due date" />
        <Stat
          label="Overdue count"
          value={String(data.overdueCount)}
          hint={data.overdueCount === 0 ? 'Nothing is late' : 'Instalments past due'}
        />
        <Stat
          label="Oldest bucket"
          value={data.buckets.length ? data.buckets[data.buckets.length - 1].label : '—'}
          hint="Worst ageing band"
        />
      </div>

      <div className="mt-6 flex items-end gap-4">
        <div className="relative w-full sm:w-80">
          <Field label="Search customer / booking / project / instalment">
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search overdue items…" />
          </Field>
        </div>
        <Button variant="secondary" onClick={() => { setSearch(''); setPage(1); }}>Clear</Button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader title="Overdue instalments" subtitle="Oldest first" />
            {filtered.length === 0 ? (
              <EmptyState
                title="Nothing overdue"
                subtitle="Every milestone is either paid or still within terms"
              />
            ) : (
              <>
                <Table head={['Customer', 'Booking', 'Project', 'Instalment', 'Due', 'Outstanding', 'Overdue', '']}>
                  {currentPageItems.map((o) => (
                    <tr key={o.milestoneId}>
                      <td className="px-5 py-4">
                        <p className="text-sm font-semibold text-ink">{o.customerName}</p>
                        <p className="text-[11px] text-ink-faint">
                          {o.projectName}
                          {o.salespersonName ? ` · ${o.salespersonName}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-sm font-semibold text-ink-muted">{o.bookingNo}</td>
                      <td className="px-5 py-4 text-sm text-ink-muted">{o.projectName}</td>
                      <td className="px-5 py-4 text-sm text-ink-muted">{o.name}</td>
                      <td className="px-5 py-4 text-sm text-ink-muted">{formatDate(o.dueDate)}</td>
                      <td className="px-5 py-4 text-sm font-bold tabular-nums text-ink">
                        {inr(o.outstanding)}
                      </td>
                      <td className={`px-5 py-4 text-sm font-bold tabular-nums ${BUCKET_TONE[toneFor(o.daysOverdue)]}`}>
                        {o.daysOverdue}d
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button variant="secondary" onClick={() => openRecord(o)}>Record</Button>
                      </td>
                    </tr>
                  ))}
                </Table>

                {filtered.length > pageSize && (
                  <div className="mt-4 flex items-center justify-between gap-3 px-5 py-4 text-body-md">
                    <span className="text-outline">
                      {filtered.length.toLocaleString('en-IN')} results · page {page}/{totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" className="!px-4 !py-1.5" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                        Prev
                      </Button>
                      <Button variant="secondary" className="!px-4 !py-1.5" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Ageing" subtitle="Outstanding by how late it is" />
            <div className="space-y-2">
              {data.buckets.map((b) => (
                <div key={b.key} className="flex items-center justify-between gap-2 text-sm cursor-pointer hover:bg-surface-container rounded p-2" onClick={() => setBucketFilter(bucketFilter === b.key ? '' : b.key)}>
                  <span className={`font-semibold ${BUCKET_TONE[b.key] ?? 'text-ink-muted'}`}>{b.label}</span>
                  <span className="shrink-0 text-right">
                    <span className="font-bold tabular-nums text-ink">{inr(b.amount)}</span>
                    <span className="ml-2 text-xs tabular-nums text-ink-faint">{b.count}</span>
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Record payment dialog */}
      <Dialog open={target !== null} onClose={closeRecord} title="Record payment"
        footer={
          <>
            <Button variant="secondary" onClick={closeRecord}>Cancel</Button>
            <Button onClick={submit} loading={saving}>Record & issue receipt</Button>
          </>
        }>
        {target ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-3">
              <p className="text-sm font-semibold text-ink">{target.customerName}</p>
              <p className="text-xs text-ink-faint">{target.bookingNo} · {target.projectName}</p>
            </div>

            <div className="rounded-2xl bg-clay-deep px-4 py-3 shadow-clay-inset-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">Outstanding</p>
              <p className="mt-0.5 text-2xl font-bold tabular-nums text-ink">
                {inr(target.outstanding)}
              </p>
              <p className="text-xs text-ink-faint">Due {formatDate(target.dueDate)} · {target.name}</p>
            </div>

            <Field label="Amount">
              <Input
                type="number"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 text-right"
              />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Method">
                <Select value={method} onChange={(e) => setMethod(e.target.value)} className="mt-1">
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m.replace(/_/g, ' ').toLowerCase()}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Payment date">
                <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="mt-1" />
              </Field>
            </div>

            <Field label="Reference <span className='font-normal normal-case text-xs ml-1'>(UTR / cheque no.)</span>">
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Optional"
                className="mt-1"
              />
            </Field>

            <p className="mt-2 text-[11px] text-ink-faint">
              A receipt is issued automatically. You can print or email it from the payment record.
            </p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
