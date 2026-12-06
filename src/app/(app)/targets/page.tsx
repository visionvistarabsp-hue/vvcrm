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
import { Calendar, Check, Download, Edit2, Plus, X } from 'lucide-react';
import { inr, monthLabel } from '@/lib/utils';
import { quarterKey } from '@/lib/services/forecast';

type Ach = {
  target: number | null;
  actual: number;
  attainment: number | null;
  gap: number;
  pct: number;
};

type Row = {
  userId: string;
  name: string;
  role: string;
  bookingValue: Ach;
  collection: Ach;
  leadCount: Ach;
  bookingCount: Ach;
  plotBookingCount: Ach;
  apartmentBookingCount: Ach;
  forecastValue: number;
};

type Report = {
  period: string;
  rows: Row[];
  totals: {
    bookingValue: Ach;
    collection: Ach;
    leadCount: Ach;
    bookingCount: Ach;
    plotBookingCount: Ach;
    apartmentBookingCount: Ach;
  };
  forecast: {
    pipelineValue: number;
    expectedValue: number;
    openCount: number;
    staleCount: number;
    byStage: Array<{ status: string; count: number; budget: number; expected: number }>;
  };
  focus: Array<{ id: string; name: string; status: string; expectedValue: number; daysSinceTouch: number; stale: boolean }>;
};

type ProjectOption = { id: string; name: string };

type DraftValues = {
  bookingValue: string;
  collection: string;
  leadCount: string;
  bookingCount: string;
  plotBookingCount: string;
  apartmentBookingCount: string;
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

const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - i + 1, 1);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
});

const QUARTERS = Array.from({ length: 8 }, (_, i) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - i * 3, 1);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
});

function Progress({ ach, money = true }: { ach: Ach; money?: boolean }) {
  if (ach.target === null) {
    return <span className="text-xs font-semibold text-ink-faint">Not set</span>;
  }
  const pct = Math.min(100, ach.pct);
  const tone = pct >= 100 ? 'bg-emerald-500' : pct >= 70 ? 'bg-primary-500' : pct >= 40 ? 'bg-accent-400' : 'bg-rose-400';
  return (
    <div className="min-w-[8rem]">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold tabular-nums text-ink">
          {money ? inr(ach.actual) : ach.actual}
        </span>
        <span className="text-[11px] font-semibold tabular-nums text-ink-faint">
          / {money ? inr(ach.target) : ach.target}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-clay-dark">
        <div className={cn(tone)} style={{ width: `${pct}%`, height: '100%' }} />
      </div>
    </div>
  );
}

function hasAnyTarget(row: Row): boolean {
  return [
    row.bookingValue,
    row.collection,
    row.leadCount,
    row.bookingCount,
    row.plotBookingCount,
    row.apartmentBookingCount,
  ].some((metric) => metric.target !== null);
}

export default function TargetsPage() {
  const [period, setPeriod] = useState(MONTHS[0]);
  const [periodType, setPeriodType] = useState<'month' | 'quarter'>('month');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, DraftValues>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const { data, error, loading, reload } = useApi<Report>(
    `/api/targets?period=${period}${projectFilter ? `&projectId=${projectFilter}` : ''}`,
  );

  const { toasts, success, error: showError } = useToast();

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const filteredRows = useMemo(() => {
    const q = search.toLowerCase();
    return rows.filter((r) => r.name.toLowerCase().includes(q) || r.role.toLowerCase().includes(q));
  }, [rows, search]);

  const withTarget = useMemo(() => filteredRows.filter(hasAnyTarget), [filteredRows]);

  useEffect(() => {
    fetcher<{ items: ProjectOption[] }>('/api/projects?limit=100')
      .then(({ items }) => {
        if (!Array.isArray(items)) throw new Error('Invalid projects response');
        setProjects(items);
      })
      .catch((err) => {
        setProjectsError(err instanceof Error ? err.message : 'Failed to load projects');
      });
  }, []);

  const closeEditor = useCallback(() => {
    setEditing(false);
    setEditUserId(null);
    setSaveError(null);
    setSavedCount(null);
  }, []);

  const openEditor = useCallback(() => {
    const d: Record<string, DraftValues> = {};
    for (const r of filteredRows) {
      d[r.userId] = {
        bookingValue: r.bookingValue.target !== null ? String(r.bookingValue.target) : '',
        collection: r.collection.target !== null ? String(r.collection.target) : '',
        leadCount: r.leadCount.target !== null ? String(r.leadCount.target) : '',
        bookingCount: r.bookingCount.target !== null ? String(r.bookingCount.target) : '',
        plotBookingCount: r.plotBookingCount.target !== null ? String(r.plotBookingCount.target) : '',
        apartmentBookingCount: r.apartmentBookingCount.target !== null ? String(r.apartmentBookingCount.target) : '',
      };
    }
    setDraft(d);
    setEditing(true);
    setEditUserId(null);
  }, [filteredRows]);

  const editRow = useCallback((userId: string) => {
    const r = filteredRows.find((x) => x.userId === userId);
    if (!r) return;
    setDraft({
      [userId]: {
        bookingValue: r.bookingValue.target !== null ? String(r.bookingValue.target) : '',
        collection: r.collection.target !== null ? String(r.collection.target) : '',
        leadCount: r.leadCount.target !== null ? String(r.leadCount.target) : '',
        bookingCount: r.bookingCount.target !== null ? String(r.bookingCount.target) : '',
        plotBookingCount: r.plotBookingCount.target !== null ? String(r.plotBookingCount.target) : '',
        apartmentBookingCount: r.apartmentBookingCount.target !== null ? String(r.apartmentBookingCount.target) : '',
      },
    });
    setEditUserId(userId);
    setEditing(false);
  }, [filteredRows]);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const payload = Object.entries(draft)
        .filter(([, v]) =>
          v.bookingValue.trim() !== '' ||
          v.collection.trim() !== '' ||
          v.leadCount.trim() !== '' ||
          v.bookingCount.trim() !== '' ||
          v.plotBookingCount.trim() !== '' ||
          v.apartmentBookingCount.trim() !== '')
        .map(([userId, v]) => ({
          userId,
          projectId: projectFilter || null,
          bookingValueTarget: v.bookingValue.trim() === '' ? null : Number(v.bookingValue),
          collectionTarget: v.collection.trim() === '' ? null : Number(v.collection),
          leadCountTarget: v.leadCount.trim() === '' ? null : Number(v.leadCount),
          bookingCountTarget: v.bookingCount.trim() === '' ? null : Number(v.bookingCount),
          plotBookingCountTarget: v.plotBookingCount.trim() === '' ? null : Number(v.plotBookingCount),
          apartmentBookingCountTarget: v.apartmentBookingCount.trim() === '' ? null : Number(v.apartmentBookingCount),
        }));
      if (payload.length === 0) {
        setSaveError('Enter at least one target value.');
        setSaving(false);
        return;
      }
      const res = await fetcher<{ saved: number }>('/api/targets', {
        method: 'POST',
        body: JSON.stringify({ period, rows: payload }),
      });
      setSavedCount(res.saved);
      setEditing(false);
      setEditUserId(null);
      success(`Targets saved for ${res.saved} person${res.saved === 1 ? '' : 's'}`);
      reload();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const headers = [
      'User', 'Role',
      'Booking Value Target', 'Booking Value Actual',
      'Collection Target', 'Collection Actual',
      'Lead Count Target', 'Lead Count Actual',
      'Booking Count Target', 'Booking Count Actual',
      'Plot Booking Target', 'Plot Bookings Actual',
      'Apartment Booking Target', 'Apartment Bookings Actual',
      'Forecast Value',
    ];
    const rowsCsv = filteredRows.map((r) => [
      r.name,
      r.role,
      r.bookingValue.target ?? '',
      r.bookingValue.actual,
      r.collection.target ?? '',
      r.collection.actual,
      r.leadCount.target ?? '',
      r.leadCount.actual,
      r.bookingCount.target ?? '',
      r.bookingCount.actual,
      r.plotBookingCount.target ?? '',
      r.plotBookingCount.actual,
      r.apartmentBookingCount.target ?? '',
      r.apartmentBookingCount.actual,
      r.forecastValue,
    ]);
    const csv = [headers.join(','), ...rowsCsv.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `targets-${period}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success('Targets exported to CSV');
  };

  const prevPeriod = () => {
    if (periodType === 'month') {
      const [y, m] = period.split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 2, 1));
      setPeriod(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    } else {
      const [y, q] = period.split('-Q').map(Number);
      const d = new Date(Date.UTC(y, (q - 2) * 3, 1));
      setPeriod(`${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`);
    }
  };

  const nextPeriod = () => {
    if (periodType === 'month') {
      const [y, m] = period.split('-').map(Number);
      const d = new Date(Date.UTC(y, m, 1));
      setPeriod(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    } else {
      const [y, q] = period.split('-Q').map(Number);
      const d = new Date(Date.UTC(y, q * 3, 1));
      setPeriod(`${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`);
    }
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
  if (!data) return <EmptyState title="No target data" />;

  const dash = data.totals;

  return (
    <div>
      <PageHeader title="Targets & Forecast" subtitle={`${monthLabel(data.period)} · ${withTarget.length} of ${filteredRows.length} have targets`}
        action={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            <div className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:w-auto">
              <Button variant="secondary" onClick={prevPeriod} disabled={period === MONTHS[MONTHS.length - 1] && periodType === 'month'} className="!px-3 !py-1.5 text-sm">
                <Calendar size={14} className="mr-1" />
              </Button>
              <Select value={period} onChange={(e) => { setPeriod(e.target.value); setPeriodType(period.includes('-Q') ? 'quarter' : 'month'); }} className="!w-full sm:!w-48">
                {periodType === 'month' ? MONTHS.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>) : QUARTERS.map((q) => <option key={q} value={q}>{monthLabel(q.replace('-Q', '-01'))} Q${q.slice(-1)}</option>)}
              </Select>
              <Button variant="secondary" onClick={nextPeriod} disabled={period === MONTHS[0] && periodType === 'month'} className="!px-3 !py-1.5 text-sm">
                Next <Calendar size={14} className="ml-1" />
              </Button>
            </div>
            <Button variant="ghost" className="flex-1 sm:flex-none" onClick={() => setPeriodType(periodType === 'month' ? 'quarter' : 'month')}>
              {periodType === 'month' ? 'Quarterly' : 'Monthly'}
            </Button>
            <Select value={projectFilter} onChange={(e) => { setProjectFilter(e.target.value); }} className="!w-full sm:!w-44">
              <option value="">All projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Button className="flex-1 sm:flex-none" onClick={openEditor}>Set targets</Button>
            <Button variant="ghost" className="flex-1 sm:flex-none" onClick={exportCsv}>
              <Download size={14} className="mr-1" /> Export
            </Button>
          </div>
        }
      />

      <ToastContainer toasts={toasts} />
      {projectsError && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          Could not load projects: {projectsError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <Stat
          label="Booking value"
          value={inr(dash.bookingValue.actual)}
          hint={
            dash.bookingValue.target === null
              ? 'No target set'
              : `${dash.bookingValue.attainment}% of ${inr(dash.bookingValue.target)}`
          }
          tone={dash.bookingValue.attainment !== null && dash.bookingValue.attainment >= 100 ? 'ring-2 ring-emerald-500/40' : undefined}
        />
        <Stat
          label="Collection"
          value={inr(dash.collection.actual)}
          hint={
            dash.collection.target === null
              ? 'No target set'
              : `${dash.collection.attainment}% of ${inr(dash.collection.target)}`
          }
        />
        <Stat
          label="Plot bookings"
          value={dash.plotBookingCount.actual}
          hint={dash.plotBookingCount.target === null
            ? 'No target set'
            : `${dash.plotBookingCount.attainment}% of ${dash.plotBookingCount.target}`}
        />
        <Stat
          label="Apartment bookings"
          value={dash.apartmentBookingCount.actual}
          hint={dash.apartmentBookingCount.target === null
            ? 'No target set'
            : `${dash.apartmentBookingCount.attainment}% of ${dash.apartmentBookingCount.target}`}
        />
        <Stat label="Open pipeline" value={inr(data.forecast.pipelineValue)} hint={`${data.forecast.openCount} open leads`} />
        <Stat
          label="Weighted forecast"
          value={inr(data.forecast.expectedValue)}
          hint={data.forecast.staleCount > 0 ? `${data.forecast.staleCount} going cold` : 'All leads recently touched'}
        />
      </div>

      {savedCount !== null && (
        <div className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          Saved targets for {savedCount} {savedCount === 1 ? 'person' : 'people'}.
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
        <div className="relative w-full sm:w-80">
          <Field label="Search team">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or role…" />
          </Field>
        </div>
        <Button variant="secondary" className="self-start sm:self-auto" onClick={() => setSearch('')}>Clear</Button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <Card>
            <CardHeader title="Team achievement" subtitle="Sales value and booking counts against targets" />
            {filteredRows.length === 0 ? (
              <EmptyState title="No salespeople to show" />
            ) : (
              <Table head={['Salesperson', 'Role', 'Booking value', 'Collection', 'Leads', 'Bookings', 'Plots', 'Apartments', 'Forecast', 'Value status', '']}>
                {filteredRows.map((r) => (
                  <tr key={r.userId}>
                    <td className="px-5 py-4">
                      <p className="text-sm font-semibold text-ink">{r.name}</p>
                      <p className="text-[11px] capitalize text-ink-faint">{r.role.replace(/_/g, ' ').toLowerCase()}</p>
                    </td>
                    <td className="px-5 py-4"><Progress ach={r.bookingValue} /></td>
                    <td className="px-5 py-4"><Progress ach={r.collection} /></td>
                    <td className="px-5 py-4"><Progress ach={r.leadCount} money={false} /></td>
                    <td className="px-5 py-4"><Progress ach={r.bookingCount} money={false} /></td>
                    <td className="px-5 py-4"><Progress ach={r.plotBookingCount} money={false} /></td>
                    <td className="px-5 py-4"><Progress ach={r.apartmentBookingCount} money={false} /></td>
                    <td className="px-5 py-4">
                      <span className="text-sm font-semibold tabular-nums text-ink">{inr(r.forecastValue)}</span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      {r.bookingValue.target !== null && r.bookingValue.gap > 0 ? (
                        <span className="text-xs font-bold text-rose-500">Short {inr(r.bookingValue.gap)}</span>
                      ) : r.bookingValue.target !== null ? (
                        <span className="text-xs font-bold text-emerald-600">Achieved</span>
                      ) : hasAnyTarget(r) ? (
                        <span className="text-xs font-bold text-ink-faint">No value target</span>
                      ) : (
                        <span className="text-xs font-bold text-ink-faint">No target</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Button variant="ghost" onClick={() => editRow(r.userId)} className="!px-3 !py-1.5 text-sm">
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Forecast by stage" subtitle="Where the open pipeline sits" />
            {data.forecast.byStage.length === 0 ? (
              <EmptyState title="No open leads" />
            ) : (
              <div className="space-y-2">
                {data.forecast.byStage.map((s) => (
                  <div key={s.status} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate text-ink-muted">{s.status.replace(/_/g, ' ').toLowerCase()}</span>
                    <span className="shrink-0 text-right">
                      <span className="font-semibold tabular-nums text-ink">{s.count}</span>
                      <span className="ml-2 text-xs tabular-nums text-ink-faint">{inr(s.expected)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Work these next" subtitle="Coldest, highest-value open leads" />
            {data.focus.length === 0 ? (
              <EmptyState title="Nothing urgent" subtitle="Every open lead has been touched recently" />
            ) : (
              <div className="space-y-2">
                {data.focus.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 rounded-xl bg-clay-deep px-3 py-2 shadow-clay-inset-sm">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{f.name || 'Unnamed lead'}</p>
                      <p className="text-[11px] text-ink-faint">
                        {f.status.replace(/_/g, ' ').toLowerCase()} · {f.daysSinceTouch}d idle
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 text-xs font-bold tabular-nums',
                        f.stale ? 'text-rose-500' : 'text-ink-muted',
                      )}
                    >
                      {inr(f.expectedValue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Bulk edit dialog */}
      <Dialog open={editing && !editUserId} onClose={closeEditor} title={`Sales targets · ${monthLabel(data.period)}`}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor}>Cancel</Button>
            <Button onClick={save} loading={saving}>Save targets</Button>
          </>
        }>
        <div className="mt-4 max-h-[60dvh] space-y-3 overflow-y-auto">
          {filteredRows.map((r) => {
            const f = draft[r.userId] ?? {
              bookingValue: '',
              collection: '',
              leadCount: '',
              bookingCount: '',
              plotBookingCount: '',
              apartmentBookingCount: '',
            };
            return (
              <div key={r.userId} className="grid grid-cols-2 gap-3 border-b pb-3 last:border-0 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.4fr)_repeat(6,minmax(4.5rem,1fr))] sm:items-center">
                <div className="col-span-2 min-w-0 sm:col-span-3 xl:col-span-1">
                  <p className="truncate text-sm font-semibold text-ink">{r.name}</p>
                  <p className="truncate text-[11px] capitalize text-ink-faint">{r.role.replace(/_/g, ' ').toLowerCase()}</p>
                </div>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Booking value
                  <Input
                    type="number"
                    inputMode="decimal"
                    placeholder="—"
                    value={f.bookingValue}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], bookingValue: e.target.value } }))}
                    aria-label={`Booking value target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Collection
                  <Input
                    type="number"
                    inputMode="decimal"
                    placeholder="—"
                    value={f.collection}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], collection: e.target.value } }))}
                    aria-label={`Collection target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Leads
                  <Input
                    type="number"
                    inputMode="decimal"
                    placeholder="—"
                    value={f.leadCount}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], leadCount: e.target.value } }))}
                    aria-label={`Lead-count target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Bookings
                  <Input
                    type="number"
                    inputMode="decimal"
                    placeholder="—"
                    value={f.bookingCount}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], bookingCount: e.target.value } }))}
                    aria-label={`Booking-count target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Plot bookings
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    placeholder="—"
                    value={f.plotBookingCount}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], plotBookingCount: e.target.value } }))}
                    aria-label={`Plot booking target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
                <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                  Apartment bookings
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    placeholder="—"
                    value={f.apartmentBookingCount}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.userId]: { ...d[r.userId], apartmentBookingCount: e.target.value } }))}
                    aria-label={`Apartment booking target for ${r.name}`}
                    className="mt-1 !w-full text-right"
                  />
                </label>
              </div>
            );
          })}
          {saveError && (
            <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{saveError}</p>
          )}
        </div>
      </Dialog>

      {/* Single row edit dialog */}
      <Dialog open={editUserId !== null} onClose={() => { setEditUserId(null); setEditing(false); }} title={`Edit targets · ${monthLabel(data.period)}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setEditUserId(null); setEditing(false); }}>Cancel</Button>
            <Button onClick={save} loading={saving}>Save targets</Button>
          </>
        }>
        {editUserId ? (
          <div className="mt-4 max-h-[60dvh] space-y-3 overflow-y-auto">
            <div className="grid grid-cols-2 gap-3 border-b pb-3 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.4fr)_repeat(6,minmax(4.5rem,1fr))] sm:items-center">
              <div className="col-span-2 min-w-0 sm:col-span-3 xl:col-span-1">
                <p className="truncate text-sm font-semibold text-ink">{filteredRows.find((r) => r.userId === editUserId)?.name}</p>
              </div>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Booking value
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="—"
                  value={draft[editUserId]?.bookingValue ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], bookingValue: e.target.value } }))}
                  aria-label="Booking value target"
                  className="mt-1 !w-full text-right"
                />
              </label>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Collection
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="—"
                  value={draft[editUserId]?.collection ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], collection: e.target.value } }))}
                  aria-label="Collection target"
                  className="mt-1 !w-full text-right"
                />
              </label>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Leads
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="—"
                  value={draft[editUserId]?.leadCount ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], leadCount: e.target.value } }))}
                  aria-label="Lead-count target"
                  className="mt-1 !w-full text-right"
                />
              </label>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Bookings
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="—"
                  value={draft[editUserId]?.bookingCount ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], bookingCount: e.target.value } }))}
                  aria-label="Booking-count target"
                  className="mt-1 !w-full text-right"
                />
              </label>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Plot bookings
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  placeholder="—"
                  value={draft[editUserId]?.plotBookingCount ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], plotBookingCount: e.target.value } }))}
                  aria-label="Plot booking target"
                  className="mt-1 !w-full text-right"
                />
              </label>
              <label className="min-w-0 text-[11px] text-ink-muted sm:text-center">
                Apartment bookings
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  placeholder="—"
                  value={draft[editUserId]?.apartmentBookingCount ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [editUserId]: { ...d[editUserId], apartmentBookingCount: e.target.value } }))}
                  aria-label="Apartment booking target"
                  className="mt-1 !w-full text-right"
                />
              </label>
            </div>
            {saveError && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{saveError}</p>
            )}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
