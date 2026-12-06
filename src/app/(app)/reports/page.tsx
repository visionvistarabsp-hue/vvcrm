'use client';

import { useCallback, useMemo, useState } from 'react';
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
  PageHeader,
  Select,
  Spinner,
  Stat,
  Table,
  cn,
} from '@/components/ui';
import { Calendar, Check, Download, X } from 'lucide-react';
import { formatDate, inr } from '@/lib/utils';

type SalesReport = {
  summary: { count: number; value: number; cancelled: number; cancellationRate: number };
  byUser: Array<{ name: string | null; count: number; value: string }>;
  byProject: Array<{ name: string | null; count: number; value: string }>;
  byStatus: Array<{ status: string; count: number; value: string }>;
  bySource: Array<{ source: string; count: number }>;
};

type CancellationReport = {
  total: number; totalRefund: number;
  byCategory: Array<{ reasonCategory: string | null; status: string; count: number; amount: string }>;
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

const CURRENT_YEAR = new Date().getUTCFullYear();
const YEAR_OPTIONS = Array.from({ length: 10 }, (_, i) => String(CURRENT_YEAR - i));

export default function ReportsPage() {
  const [year, setYear] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [openExport, setOpenExport] = useState<'sales' | 'cancellations' | null>(null);

  const sp = useMemo(() => {
    const p = new URLSearchParams();
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (projectId) p.set('projectId', projectId);
    return p.toString();
  }, [fromDate, toDate, projectId]);

  const sales = useApi<SalesReport>(`/api/reports/sales${sp ? `?${sp}` : ''}`, { deps: [sp] });
  const cancels = useApi<CancellationReport>(`/api/reports/cancellations${sp ? `?${sp}` : ''}`, { deps: [sp] });

  const { toasts, success, error: showError } = useToast();

  const [projects, setProjects] = useState<ProjectOption[]>([]);

  useMemo(() => {
    fetcher<{ items: ProjectOption[] }>('/api/projects?limit=100')
      .then((r) => setProjects(r.items))
      .catch(() => { });
  }, []);

  const resetFilters = () => {
    setYear('all');
    setFromDate('');
    setToDate('');
    setProjectId('');
  };

  const exportSalesCsv = () => {
    const headers = ['Period', 'Bookings', 'Sale Value', 'Cancelled', 'Cancellation Rate %'];
    const rows = [
      [year === 'all' ? 'All time' : year, sales.data?.summary.count ?? 0, sales.data?.summary.value ?? 0, sales.data?.summary.cancelled ?? 0, sales.data?.summary.cancellationRate ?? 0],
    ];
    const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    downloadCsv(csv, `sales-report-${new Date().toISOString().slice(0, 10)}`);
    success('Sales report exported to CSV');
    setOpenExport(null);
  };

  const exportCancellationsCsvFn = () => {
    const headers = ['Reason Category', 'Status', 'Count', 'Refund Amount'];
    const rows = cancels.data?.byCategory.map((c) => [c.reasonCategory ?? 'Other', c.status, c.count, Number(c.amount)]) ?? [];
    const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    downloadCsv(csv, `cancellation-report-${new Date().toISOString().slice(0, 10)}`);
    success('Cancellation report exported to CSV');
    setOpenExport(null);
  };

  const downloadCsv = (csv: string, filename: string) => {
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (sales.loading && !sales.data) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (cancels.loading && !cancels.data) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (sales.error && !sales.data) {
    showError(sales.error.message);
    return <ApiErrorView error={sales.error} onRetry={sales.reload} />;
  }
  if (cancels.error && !cancels.data) {
    showError(cancels.error.message);
    return <ApiErrorView error={cancels.error} onRetry={cancels.reload} />;
  }

  const s = sales.data;
  const c = cancels.data;

  return (
    <div>
      <PageHeader title="Reports" subtitle="Sales and cancellation analytics"
        action={
          <div className="flex items-center gap-2">
            <Button onClick={() => setOpenExport('sales')}>
              <Download size={14} className="mr-1" /> Export sales
            </Button>
            <Button onClick={() => setOpenExport('cancellations')}>
              <Download size={14} className="mr-1" /> Export cancellations
            </Button>
          </div>
        }
      />

      <ToastContainer toasts={toasts} />

      <div className="card mb-6 flex flex-wrap items-center gap-3 p-4">
        <div className="flex items-center gap-2">
          <Button variant={year === 'all' ? 'primary' : 'secondary'} onClick={() => setYear('all')}>All time</Button>
          {YEAR_OPTIONS.map((y) => (
            <Button key={y} variant={year === y ? 'primary' : 'secondary'} onClick={() => setYear(y)}>{y}</Button>
          ))}
        </div>
        <div className="flex items-center gap-2 ml-4">
          <Field label="From">
            <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="mt-1" />
          </Field>
          <Field label="To">
            <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="mt-1" />
          </Field>
          <Field label="Project">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1 w-48">
              <option value="">All projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" onClick={resetFilters}>Reset</Button>
        </div>
      </div>

      {s && (
        <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <Card>
            <CardHeader title="Summary" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Stat label="Bookings" value={s.summary.count} hint="Total bookings in period" />
              <Stat label="Sale value" value={inr(s.summary.value)} hint="Total booking value" />
              <Stat label="Cancelled" value={s.summary.cancelled} hint="Cancelled bookings" />
              <Stat label="Cancellation rate" value={`${s.summary.cancellationRate}%`} hint="Cancelled / total" />
            </div>
          </Card>
          <Card>
            <CardHeader title="By status" subtitle="Booking stage distribution" />
            {s.byStatus.length === 0 ? (
              <EmptyState title="No status data" />
            ) : (
              <Table head={['Status', 'Count', 'Value']}>
                {s.byStatus.map((st) => (
                  <tr key={st.status}>
                    <td className="td capitalize">{st.status.toLowerCase().replace(/_/g, ' ')}</td>
                    <td className="td tabular-nums">{st.count}</td>
                    <td className="td tabular-nums">{Number(st.value).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="By salesperson" />
            {s.byUser.length === 0 ? (
              <EmptyState title="No salesperson data" />
            ) : (
              <Table head={['User', 'Bookings', 'Value']}>
                {s.byUser.map((u) => (
                  <tr key={u.name ?? 'none'}>
                    <td className="td text-ink">{u.name ?? 'Unassigned'}</td>
                    <td className="td tabular-nums">{u.count}</td>
                    <td className="td tabular-nums">{Number(u.value).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="By lead source" subtitle="Bookings by lead source" />
            {s.bySource.length === 0 ? (
              <EmptyState title="No source data" />
            ) : (
              <Table head={['Source', 'Bookings']}>
                {s.bySource.map((src) => (
                  <tr key={src.source}>
                    <td className="td text-ink">{src.source}</td>
                    <td className="td tabular-nums">{src.count}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}

      {c && (
        <div className="mt-6">
          <Card>
            <CardHeader title="Cancellation analysis" subtitle={`${c.total} cancellations · ₹ ${c.totalRefund.toLocaleString('en-IN')} refunded`} />
            {c.byCategory.length === 0 ? (
              <EmptyState title="No cancellations" />
            ) : (
              <Table head={['Reason category', 'Status', 'Count', 'Refund amount']}>
                {c.byCategory.map((cat) => (
                  <tr key={cat.reasonCategory ?? 'other'}>
                    <td className="td text-ink">{cat.reasonCategory ?? 'Other'}</td>
                    <td className="td capitalize">{cat.status.toLowerCase()}</td>
                    <td className="td tabular-nums">{cat.count}</td>
                    <td className="td tabular-nums">₹ {Number(cat.amount).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* Export confirmation dialog */}
      <Dialog open={openExport !== null} onClose={() => setOpenExport(null)}
        title={openExport === 'sales' ? 'Export sales report' : 'Export cancellation report'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenExport(null)}>Cancel</Button>
            <Button onClick={openExport === 'sales' ? exportSalesCsv : exportCancellationsCsvFn}>Export CSV</Button>
          </>
        }>
        <p className="text-sm text-ink-muted">
          Export the {openExport === 'sales' ? 'sales' : 'cancellation'} report for the current filters to CSV.
        </p>
      </Dialog>
    </div>
  );
}
