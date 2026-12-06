'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView } from '@/lib/fetcher';
import {
  AlertCircle,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatIndicator,
  TrendDown,
  TrendUp,
} from '@/components/ui';
import { monthLabel } from '@/lib/utils';
import {
  Area,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type Dashboard = {
  leads: {
    total: number; new: number; followUp: number; meeting: number; overdueFollowups: number;
    byStatus?: Array<{ status: string; count: number }>;
  };
  bookings: { total: number; saleValue: number; newThisMonth: number };
  collections: number;
  customers: number;
  visits: { scheduled: number; completed: number; total: number };
  commissions: { entitlements: number };
  conversion: number;
  trend: Array<{ month: string; leads: number; bookings: number; saleValue: number; collected: number }>;
};

type Followup = {
  id: string; leadId: string | null; type: string; status: string; scheduledAt: string;
  contactName?: string | null; leadName?: string | null;
};

type Meeting = {
  id: string; type: string; title: string | null; scheduledAt: string; status: string;
  contactName?: string | null; leadName?: string | null; projectName?: string | null;
};

type SalesReport = { byUser: Array<{ name: string | null; count: number; value: string }> };

const STATUS_COLORS: Record<string, string> = {
  NEW: '#2F7DF6', CONTACTED: 'var(--primary-500)', FOLLOW_UP: '#D97706', QUALIFIED: 'var(--primary-400)',
  VISIT_SCHEDULED: 'var(--primary-300)', NEGOTIATION: '#E24B5A', BOOKING: '#1F9D61',
  DEAL_COMPLETED: '#178553', CANCELLED: '#E24B5A', DROPPED: '#8A96A8', DUPLICATE: '#5D6B82',
};
const FALLBACK_COLORS = ['var(--primary-500)', '#2F7DF6', 'var(--primary-400)', '#1F9D61', '#D97706', '#E24B5A', 'var(--primary-300)', '#5D6B82'];

const inrCompact = (v: number) => {
  if (!v) return '0';
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(1)}Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `₹${(v / 1e3).toFixed(0)}k`;
  return `₹${v}`;
};

export default function DashboardClient() {
  const [projectId, setProjectId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const sp = useMemo(() => {
    const p = new URLSearchParams();
    if (projectId) p.set('projectId', projectId);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return p.toString();
  }, [projectId, from, to]);
  const q = sp ? `?${sp}` : '';

  const { data, error, loading, reload } = useApi<Dashboard>(`/api/dashboard${q}`, { refresh: 60000 });
  const projects = useApi<{ items: Array<{ id: string; code: string; name: string }> }>('/api/projects');
  const followupsToday = useApi<{ items: Followup[] }>('/api/followups?view=today&pageSize=5', { refresh: 60000 });
  const followupsOverdue = useApi<{ items: Followup[] }>('/api/followups?view=overdue&pageSize=5', { refresh: 60000 });
  const sales = useApi<SalesReport>(`/api/reports/sales${q}`);

  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const meetingsToday = useApi<{ items: Meeting[] }>(
    `/api/meetings?type=ALL&from=${todayStr}&to=${tomorrowStr}&pageSize=5`,
    { refresh: 60000 },
  );

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-6 w-6 text-primary-200" />
      </div>
    );
  }
  if (error && !data) return <ApiErrorView error={error} onRetry={reload} />;
  if (!data) return <EmptyState title="No data yet" />;

  const leadStatusData = (data.leads.byStatus ?? [])
    .filter((s) => s.count > 0)
    .map((s, i) => ({
      name: s.status.replace(/_/g, ' '),
      value: s.count,
      fill: STATUS_COLORS[s.status] ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length],
    }));

  const trendData = data.trend.map((t) => ({ ...t, month: monthLabel(t.month) }));

  const dir = (key: 'leads' | 'bookings' | 'saleValue' | 'collected') => {
    const t = data.trend;
    if (t.length < 2) return 'flat' as const;
    const prev = t[t.length - 2][key];
    const last = t[t.length - 1][key];
    return last > prev ? ('up' as const) : last < prev ? ('down' as const) : ('flat' as const);
  };

  const topPerformers = [...(sales.data?.byUser ?? [])]
    .sort((a, b) => Number(b.value) - Number(a.value))
    .slice(0, 3);

  const filtered = Boolean(projectId || from || to);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        subtitle={`Last refreshed ${new Date().toLocaleTimeString()}`}
        action={<Button variant="secondary" onClick={reload}>Refresh</Button>}
      />

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <Field label="Project">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="!w-auto">
            <option value="">All projects</option>
            {(projects.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </Select>
        </Field>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="!w-auto" /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="!w-auto" /></Field>
        {filtered && (
          <Button variant="secondary" onClick={() => { setProjectId(''); setFrom(''); setTo(''); }}>Clear</Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link href="/leads" className="block">
          <Stat
            label="Active leads"
            value={data.leads.total}
            hint={`${data.leads.new} new · ${data.leads.followUp} follow-up left`}
            indicator={<Trend dir={dir('leads')} />}
          />
        </Link>
        <Link href="/bookings" className="block">
          <Stat
            label="Bookings"
            value={data.bookings.total}
            hint={`${data.bookings.newThisMonth} this month`}
            indicator={<Trend dir={dir('bookings')} />}
          />
        </Link>
        <Link href="/bookings" className="block">
          <Stat
            label="Sale value"
            value={<Money value={data.bookings.saleValue} />}
            hint={`Collection ₹ ${new Intl.NumberFormat('en-IN').format(data.collections)}`}
            indicator={<Trend dir={dir('saleValue')} />}
          />
        </Link>
        <Link href="/reports" className="block">
          <Stat
            label="Conversion"
            value={`${data.conversion}%`}
            hint={`${data.customers} customers · ${data.leads.meeting} in negotiation/booking`}
          />
        </Link>
        <Link href="/commissions" className="block">
          <Stat label="Expected commissions" value={<Money value={data.commissions.entitlements} />} hint="PAYABLE entitlements" />
        </Link>
        <Link href="/meetings" className="block">
          <Stat label="Visits" value={data.visits.total} hint={`${data.visits.completed} completed`} />
        </Link>
        <Link href="/followups" className="block">
          <Stat
            label="Overdue follow-ups"
            value={data.leads.overdueFollowups}
            hint="Requires attention"
            tone={data.leads.overdueFollowups > 0 ? 'red' : undefined}
            indicator={data.leads.overdueFollowups > 0 ? <StatIndicator><AlertCircle className="h-3 w-3 text-red-500" /></StatIndicator> : undefined}
          />
        </Link>
        <Link href="/customers" className="block">
          <Stat label="Customers" value={data.customers} hint="Converted from leads" />
        </Link>
      </div>

      <Card>
        <CardHeader title="Aaj ka kaam" subtitle="Today's follow-ups, overdue items and meetings" />
        <CardBody>
          <div className="grid gap-5 sm:grid-cols-3">
            <DueList
              title="Today's follow-ups"
              empty="Nothing scheduled today"
              href="/followups"
              items={(followupsToday.data?.items ?? []).map((f) => ({
                id: f.id,
                label: f.contactName ?? f.leadName ?? 'Follow-up',
                meta: `${new Date(f.scheduledAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · ${f.type}`,
                href: f.leadId ? `/leads/${f.leadId}` : '/followups',
              }))}
            />
            <DueList
              title="Overdue"
              empty="Nothing overdue"
              href="/followups"
              items={(followupsOverdue.data?.items ?? []).map((f) => ({
                id: f.id,
                label: f.contactName ?? f.leadName ?? 'Follow-up',
                meta: new Date(f.scheduledAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                href: f.leadId ? `/leads/${f.leadId}` : '/followups',
              }))}
            />
            <DueList
              title="Today's meetings"
              empty="No meetings today"
              href="/meetings"
              items={(meetingsToday.data?.items ?? []).map((m) => ({
                id: m.id,
                label: m.title ?? (m.type === 'SITE_VISIT' ? 'Site visit' : 'Meeting'),
                meta: `${new Date(m.scheduledAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · ${m.type.replace(/_/g, ' ')}`,
                href: '/meetings',
              }))}
            />
          </div>
        </CardBody>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Lead Status Distribution" subtitle="All leads by stage" />
          <CardBody>
            {leadStatusData.length === 0 ? (
              <EmptyState title="No lead data yet" />
            ) : (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={leadStatusData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                    {leadStatusData.map((item, index) => <Cell key={index} fill={item.fill} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: '#FFFFFF', border: '1px solid #E6EAF2', borderRadius: 10, color: '#182132', boxShadow: '0 8px 24px rgba(24,33,50,0.12)' }} />
                  <Legend wrapperStyle={{ color: '#5D6B82', fontSize: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="6-Month Trend" subtitle="Leads/bookings (left) · value/collection (right)" />
          <CardBody>
            {trendData.length === 0 ? (
              <EmptyState title="No trend data" />
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <ComposedChart data={trendData}>
                  <XAxis dataKey="month" stroke="#C9D2E0" tick={{ fill: '#5D6B82', fontSize: 10 }} />
                  <YAxis yAxisId="left" stroke="#C9D2E0" strokeDasharray="3 3" tick={{ fill: '#5D6B82', fontSize: 10 }} allowDecimals={false} />
                  <YAxis yAxisId="right" orientation="right" stroke="#C9D2E0" strokeDasharray="3 3" tick={{ fill: '#5D6B82', fontSize: 10 }} tickFormatter={inrCompact} />
                  <Tooltip
                    contentStyle={{ background: '#FFFFFF', border: '1px solid #E6EAF2', borderRadius: 10, color: '#182132', boxShadow: '0 8px 24px rgba(24,33,50,0.12)' }}
                    labelStyle={{ color: '#5D6B82' }}
                  />
                  <Legend wrapperStyle={{ color: '#5D6B82', fontSize: 10 }} />
                  <Area yAxisId="right" type="monotone" dataKey="collected" stroke="var(--primary-500)" fill="rgb(var(--primary-500-rgb) / 0.12)" activeDot={{ r: 8 }} />
                  <Line yAxisId="left" type="monotone" dataKey="leads" stroke="#2F7DF6" activeDot={{ r: 8 }} dot={false} />
                  <Line yAxisId="left" type="monotone" dataKey="bookings" stroke="#1F9D61" activeDot={{ r: 8 }} dot={false} />
                  <Line yAxisId="right" type="monotone" dataKey="saleValue" stroke="var(--primary-400)" activeDot={{ r: 8 }} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Top performers" subtitle="By booking value for the selected period" />
        <CardBody>
          {topPerformers.length === 0 ? (
            <EmptyState title="No sales yet" />
          ) : (
            <ul className="divide-y divide-outline-variant">
              {topPerformers.map((p, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded bg-surface-low text-xs font-semibold text-ink-muted">{i + 1}</span>
                    <span className="font-medium text-ink">{p.name ?? 'Unassigned'}</span>
                  </div>
                  <span className="text-sm text-ink-muted">{p.count} bookings</span>
                  <span className="font-semibold tabular-nums text-ink">₹ {Number(p.value).toLocaleString('en-IN')}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Trend({ dir }: { dir: 'up' | 'down' | 'flat' }) {
  if (dir === 'up') return <StatIndicator><TrendUp className="h-3 w-3 text-green-500" /></StatIndicator>;
  if (dir === 'down') return <StatIndicator><TrendDown className="h-3 w-3 text-red-500" /></StatIndicator>;
  return null;
}

function DueList({ title, empty, href, items }: {
  title: string;
  empty: string;
  href: string;
  items: Array<{ id: string; label: string; meta: string; href: string }>;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-label-sm font-semibold uppercase text-outline">{title}</h4>
        <Link href={href} className="text-xs text-primary-200 hover:underline">View all</Link>
      </div>
      {items.length === 0 ? (
        <p className="py-3 text-sm text-ink-faint">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="block rounded px-2 py-1.5 hover:bg-surface-low">
                <p className="truncate text-sm font-medium text-ink">{item.label}</p>
                <p className="truncate text-xs text-ink-faint">{item.meta}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Money({ value }: { value: number }) {
  return (
    <>
      {new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(value ?? 0)}
    </>
  );
}
