'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView } from '@/lib/fetcher';
import {
  Badge, Button, EmptyState, Input, Menu, PageHeader, Pagination, Select, Spinner, StatusBadge, Table,
} from '@/components/ui';
import { LEAD_SOURCES, LEAD_STATUSES, PRIORITIES } from '@/lib/constants';
import {
  LEAD_SORT_OPTIONS,
  buildLeadSearchParams,
  canLeadAction,
  isOverdueFollowup,
  quickViewFilters,
  whatsappHref,
  type LeadQuery,
  type LeadQuickView,
  type Me,
} from '@/lib/leadUi';
import LeadActionsDialog, { type LeadActionMode } from '@/components/LeadActionsDialog';

type LeadRow = {
  id: string;
  leadNo: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  source: string;
  status: string;
  priority: string;
  ownerName: string | null;
  projectName: string | null;
  nextFollowupAt: string | null;
  createdAt: string;
  isDuplicate: boolean;
};

type ProjectOption = { id: string; name: string; location?: string | null };
type UserOption = { id: string; name: string; role: string };
type DialogState = { mode: LeadActionMode; ids: string[]; currentStatus?: string; leadLabel?: string };
type RowMenuItem = { key: string; label: string; danger?: boolean; onClick: () => void };

const DEFAULT_PARAMS: LeadQuery = {
  page: 1,
  pageSize: 25,
  status: '',
  owner: '',
  ownerId: '',
  duplicate: false,
  q: '',
  source: '',
  priority: '',
  projectId: '',
  from: '',
  to: '',
  sort: 'newest',
};

const QUICK_VIEWS: Array<{ key: LeadQuickView; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'mine', label: 'Mine' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'duplicates', label: 'Duplicates' },
];

function followupLabel(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function LeadsPage() {
  const router = useRouter();
  const [params, setParams] = useState<LeadQuery>({ ...DEFAULT_PARAMS });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const me = useApi<Me>('/api/auth/me', { deps: [] });
  const isAuthenticated = me.data != null;
  const isAdmin = me.data?.user?.role === 'ADMIN';
  const canCreate = canLeadAction(me.data, 'leads.create');
  const canUpdate = canLeadAction(me.data, 'leads.update');
  const canDelete = canLeadAction(me.data, 'leads.delete');
  const canAssign = canLeadAction(me.data, 'leads.assign');
  const canExport = canLeadAction(me.data, 'leads.export');

  const projects = useApi<{ items: ProjectOption[] }>('/api/projects?pageSize=100', { deps: [] });
  const users = useApi<{ items: UserOption[] }>(
    canAssign ? '/api/users/assignable' : null,
    { deps: [canAssign] },
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setParams((prev) => (prev.q === search ? prev : { ...prev, q: search, page: 1 }));
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  const sp = useMemo(() => buildLeadSearchParams(params), [params]);
  const url = `/api/leads?${sp.toString()}`;

  const { data, error, loading, reload } = useApi<{ items: LeadRow[]; total: number }>(url, { deps: [params] });

  useEffect(() => {
    setSelected([]);
  }, [url]);

  const rows = data?.items ?? [];
  const allSelected = rows.length > 0 && rows.every((lead) => selected.includes(lead.id));

  const patch = (next: Partial<LeadQuery>) => setParams((prev) => ({ ...prev, ...next, page: 1 }));
  const applyView = (view: LeadQuickView) => patch(quickViewFilters(view));
  const reset = () => {
    setSearch('');
    setParams({ ...DEFAULT_PARAMS });
  };

  const activeView: LeadQuickView | null =
    params.duplicate ? 'duplicates'
      : params.status === 'OPEN' && !params.owner && !params.ownerId ? 'open'
        : params.status === 'CLOSED' && !params.owner && !params.ownerId ? 'closed'
          : params.owner === 'mine' ? 'mine'
            : params.owner === 'unassigned' ? 'unassigned'
              : !params.status && !params.owner && !params.ownerId && !params.duplicate ? 'all'
                : null;

  const toggleAll = () => setSelected(allSelected ? [] : rows.map((lead) => lead.id));
  const toggleOne = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const response = await fetch(`/api/export/leads?${sp.toString()}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'leads.csv';
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const rowActions = (lead: LeadRow): RowMenuItem[] => {
    const wa = whatsappHref(lead.whatsapp, lead.phone);
    const actions: RowMenuItem[] = [
      { key: 'open', label: 'Open', onClick: () => router.push(`/leads/${lead.id}`) },
    ];
    if (lead.phone) {
      actions.push({ key: 'call', label: 'Call', onClick: () => { window.location.href = `tel:${lead.phone}`; } });
    }
    if (wa) {
      actions.push({ key: 'whatsapp', label: 'WhatsApp', onClick: () => window.open(wa, '_blank', 'noopener,noreferrer') });
    }
    if (canUpdate) {
      actions.push({
        key: 'status',
        label: 'Change status',
        onClick: () => setDialog({ mode: 'status', ids: [lead.id], currentStatus: lead.status }),
      });
    }
    if (canAssign) {
      actions.push({ key: 'assign', label: 'Assign', onClick: () => setDialog({ mode: 'assign', ids: [lead.id] }) });
    }
    if (canDelete) {
      actions.push({
        key: 'delete',
        label: 'Delete',
        danger: true,
        onClick: () => setDialog({ mode: 'delete', ids: [lead.id], leadLabel: lead.name }),
      });
    }
    return actions;
  };

  // Not authenticated - show sign-in prompt
  if (!isAuthenticated && !me.loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="card p-8 text-center max-w-md w-full">
          <h2 className="text-headline-sm text-ink mb-2">Sign in required</h2>
          <p className="text-body-sm text-ink-muted mb-6">
            You need to sign in to access the Leads workspace.
          </p>
          <Link href="/login" className="btn-primary flex items-center justify-center gap-2">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  // Loading state
  if (me.loading || loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6">
        <PageHeader
          title="Leads"
          subtitle={`${data?.total?.toLocaleString('en-IN') ?? '…'} total`}
          action={
            <>
              {canExport && (
                <Button
                  variant="secondary"
                  loading={exporting}
                  onClick={exportCsv}
                  className="flex items-center gap-2"
                  disabled={!isAuthenticated}
                >
                  Export
                </Button>
              )}
              {canCreate && (
                <Link href="/leads/new" className="btn-primary flex items-center gap-2">
                  New lead
                </Link>
              )}
            </>
          }
        />

        {exportError && (
          <div className="mb-4 rounded border border-error/40 bg-error-container px-4 py-3 text-sm text-error">
            {exportError}
          </div>
        )}

        {/* Quick view chips */}
        <div className="mb-4 flex flex-wrap gap-2">
          {QUICK_VIEWS.filter((view) => view.key !== 'unassigned' || isAdmin).map((view) => (
            <button
              key={view.key}
              type="button"
              onClick={() => applyView(view.key)}
              className={
                activeView === view.key
                  ? 'btn-primary px-3 py-1.5 text-xs font-medium'
                  : 'btn-secondary px-3 py-1.5 text-xs font-medium hover:bg-surface-high'
              }
            >
              {view.label}
            </button>
          ))}
        </div>

        {/* Filters card */}
        <div className="mb-6 card p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <Input
                aria-label="Search leads"
                placeholder="Search name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full"
              />
            </div>
            <Select
              aria-label="Filter by status"
              value={params.status}
              onChange={(e) => patch({ status: e.target.value })}
              className="w-full"
            >
              <option value="">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="CLOSED">Closed</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </Select>
            <Select
              aria-label="Filter by owner"
              value={params.owner}
              onChange={(e) => patch({ owner: e.target.value })}
              className="w-full"
            >
              <option value="">All owners</option>
              <option value="mine">Mine</option>
              {isAdmin && <option value="unassigned">Unassigned</option>}
            </Select>
            <Select
              aria-label="Filter by source"
              value={params.source}
              onChange={(e) => patch({ source: e.target.value })}
              className="w-full"
            >
              <option value="">All sources</option>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select
              aria-label="Filter by priority"
              value={params.priority}
              onChange={(e) => patch({ priority: e.target.value })}
              className="w-full"
            >
              <option value="">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
            <Select
              aria-label="Sort by"
              value={params.sort}
              onChange={(e) => patch({ sort: e.target.value })}
              className="w-full"
            >
              {LEAD_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
            <div className="flex items-end">
              <Button variant="secondary" onClick={reset} className="w-full">
                Reset
              </Button>
            </div>
          </div>
        </div>

        {/* Leads table */}
        <div className="overflow-x-auto card">
          <Table
            head={[
              '',
              'Lead',
              'Contact',
              'Project',
              'Source',
              'Status',
              'Priority',
              'Owner',
              'Next follow-up',
              'Created',
              'Actions',
            ]}
          >
            {rows.map((lead) => {
              const overdue = isOverdueFollowup(lead.nextFollowupAt, lead.status);
              return (
                <tr key={lead.id} className="group hover:bg-surface-high/50 transition-colors">
                  <td className="td w-8">
                    <input
                      type="checkbox"
                      checked={selected.includes(lead.id)}
                      onChange={() => toggleOne(lead.id)}
                      aria-label={`Select ${lead.name}`}
                      className="rounded border-surface"
                    />
                  </td>
                  <td className="td">
                    <Link href={`/leads/${lead.id}`} className="block">
                      <span className="font-medium text-ink hover:text-primary-700">{lead.name}</span>
                      <span className="block text-xs text-ink-faint">{lead.leadNo}</span>
                    </Link>
                    {lead.isDuplicate && (
                      <Badge tone="red" className="mt-1 inline-block">
                        Duplicate
                      </Badge>
                    )}
                  </td>
                  <td className="td">
                    <p className="text-ink-muted">{lead.phone || '—'}</p>
                    <p className="text-xs text-ink-faint">{lead.email || ''}</p>
                  </td>
                  <td className="td text-ink-muted">{lead.projectName ?? '—'}</td>
                  <td className="td"><Badge tone="purple">{lead.source}</Badge></td>
                  <td className="td"><StatusBadge status={lead.status} /></td>
                  <td className="td">{lead.priority || '—'}</td>
                  <td className="td text-ink-muted">{lead.ownerName ?? '—'}</td>
                  <td className={overdue ? 'td text-error' : 'td text-ink-muted'}>
                    {lead.nextFollowupAt ? followupLabel(lead.nextFollowupAt) : '—'}
                    {overdue && <Badge tone="red" className="ml-2 text-[10px]">Overdue</Badge>}
                  </td>
                  <td className="td text-ink-faint">
                    {new Date(lead.createdAt).toLocaleDateString('en-IN')}
                  </td>
                  <td className="td"><Menu items={rowActions(lead)} /></td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="td text-center py-8 text-ink-muted">
                  No rows
                </td>
              </tr>
            )}
          </Table>
        </div>

        {/* Mobile card view */}
        <div className="divide-y divide-line md:hidden">
          {rows.map((lead) => {
            const overdue = isOverdueFollowup(lead.nextFollowupAt, lead.status);
            return (
              <div key={lead.id} className="card p-4 mb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/leads/${lead.id}`} className="font-medium text-ink hover:text-primary-700">
                          {lead.name}
                        </Link>
                        <p className="text-xs text-ink-faint">
                          {lead.leadNo}{lead.isDuplicate ? ' · duplicate' : ''}
                        </p>
                      </div>
                      <Menu items={rowActions(lead)} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusBadge status={lead.status} />
                      <Badge tone="purple">{lead.source}</Badge>
                      <span className="text-xs text-ink-muted">{lead.priority}</span>
                    </div>
                    <p className="mt-2 truncate text-sm text-ink-muted">
                      {lead.phone ?? '—'}{lead.email ? ` · ${lead.email}` : ''}
                    </p>
                    <p className="truncate text-xs text-ink-faint">
                      {lead.projectName ?? 'No project'} · {lead.ownerName ?? 'Unassigned'}
                    </p>
                    <p className={overdue ? 'mt-1 text-xs text-error' : 'mt-1 text-xs text-ink-faint'}>
                      {lead.nextFollowupAt ? `Next: ${followupLabel(lead.nextFollowupAt)}` : 'No follow-up'}
                      {overdue ? ' · Overdue' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="checkbox"
                      checked={selected.includes(lead.id)}
                      onChange={() => toggleOne(lead.id)}
                      aria-label={`Select ${lead.name}`}
                      className="rounded border-surface"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {data && rows.length === 0 && (
          <EmptyState title="No leads match" subtitle="Try adjusting the filters or create a new lead." />
        )}
        {data && (
          <Pagination
            page={params.page}
            total={data.total}
            pageSize={params.pageSize}
            onChange={(page) => setParams((prev) => ({ ...prev, page }))}
          />
        )}

        <LeadActionsDialog
          open={Boolean(dialog)}
          mode={dialog?.mode ?? null}
          leadIds={dialog?.ids ?? []}
          leadLabel={dialog?.leadLabel}
          currentStatus={dialog?.currentStatus}
          me={me.data}
          users={users.data?.items ?? []}
          onClose={() => setDialog(null)}
          onDone={() => {
            setSelected([]);
            reload();
          }}
        />
      </div>
    </div>
  );
}
