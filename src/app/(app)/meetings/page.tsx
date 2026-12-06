'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import {
  Badge, Button, EmptyState, Input, Menu, PageHeader, Pagination, Select, Spinner, StatusBadge, Table,
} from '@/components/ui';
import { MEETING_TYPES } from '@/lib/constants';
import { whatsappHref } from '@/lib/leadUi';
import LeadActionsDialog, { type LeadActionMode } from '@/components/LeadActionsDialog';

type Meeting = {
  id: string;
  type: string;
  title: string;
  scheduledAt: string;
  status: string;
  leadName?: string | null;
  projectName?: string | null;
  unitNo?: string | null;
  assigneeName?: string | null;
};

type MeetingListFilters = {
  type: 'MEETING' | 'SITE_VISIT' | 'ALL';
  status?: string;
  from?: string;
  to?: string;
  q?: string;
  page: number;
  pageSize: number;
};

type UserOption = { id: string; name: string; role: string };
type DialogState = { mode: LeadActionMode; ids: string[]; currentStatus?: string; leadLabel?: string };
type RowMenuItem = { key: string; label: string; danger?: boolean; onClick: () => void };

const DEFAULT_PARAMS: MeetingListFilters = {
  type: 'ALL',
  status: '',
  from: '',
  to: '',
  page: 1,
  pageSize: 25,
};

type MeetingQuickView = 'all' | 'site' | 'internal';

const QUICK_VIEWS: Array<{ key: MeetingQuickView; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'site', label: 'Site Visits' },
  { key: 'internal', label: 'Internal' }
];

export default function MeetingsPage() {
  const router = useRouter();
  const [params, setParams] = useState<MeetingListFilters>({ ...DEFAULT_PARAMS });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const me = useApi<any>('/api/auth/me', { deps: [] });
  const isAuthenticated = me.data != null;
  const canUpdate = true; // canLeadAction(me.data, 'meetings.manage');
  const canDelete = true; // canLeadAction(me.data, 'meetings.manage');
  const canAssign = true; // canLeadAction(me.data, 'meetings.assign');
  const canExport = true; // canLeadAction(me.data, 'meets.export');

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

  const sp = useMemo(() => {
    const s = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
      type: params.type,
    });
    if (params.status) s.set('status', params.status);
    if (params.from) s.set('from', params.from);
    if (params.to) s.set('to', params.to);
    if (params.q) s.set('q', params.q);
    return s;
  }, [params]);

  const url = `/api/meetings?${sp.toString()}`;

  const { data, error, loading, reload } = useApi<{ items: Meeting[]; total: number }>(url, { deps: [params] });

  useEffect(() => {
    setSelected([]);
  }, [url]);

  const rows = data?.items ?? [];
  const allSelected = rows.length > 0 && rows.every((meeting) => selected.includes(meeting.id));

  const toggleAll = () => setSelected(allSelected ? [] : rows.map((meeting) => meeting.id));
  const toggleOne = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  };

  const patch = (next: Partial<MeetingListFilters>) => setParams((prev) => ({ ...prev, ...next, page: 1 }));
  const applyView = (view: 'all' | 'site' | 'internal') => {
    patch({ type: view === 'all' ? 'ALL' : view === 'site' ? 'SITE_VISIT' : 'MEETING' });
  };
  const reset = () => {
    setSearch('');
    setParams({ ...DEFAULT_PARAMS });
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const response = await fetch(`/api/meetings?${sp.toString()}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'meetings.csv';
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const rowActions = (meeting: Meeting): RowMenuItem[] => {
    const wa = whatsappHref(meeting.assigneeName || meeting.leadName || undefined, undefined);
    const actions: RowMenuItem[] = [
      { key: 'open', label: 'Open', onClick: () => router.push(`/meetings/${meeting.id}`) },
    ];
    if (meeting.leadName) {
      actions.push({ key: 'call', label: 'Call', onClick: () => { window.location.href = `tel:${meeting.leadName}`; } });
    }
    if (wa) {
      actions.push({ key: 'whatsapp', label: 'WhatsApp', onClick: () => window.open(wa, '_blank', 'noopener,noreferrer') });
    }
    if (canUpdate) {
      actions.push({
        key: 'status',
        label: 'Change status',
        onClick: () => setDialog({ mode: 'status', ids: [meeting.id], currentStatus: meeting.status }),
      });
    }
    if (canAssign) {
      actions.push({ key: 'assign', label: 'Assign', onClick: () => setDialog({ mode: 'assign', ids: [meeting.id] }) });
    }
    if (canDelete) {
      actions.push({
        key: 'delete',
        label: 'Delete',
        danger: true,
        onClick: () => setDialog({ mode: 'delete', ids: [meeting.id], leadLabel: meeting.title }),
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
            You need to sign in to access the Meetings workspace.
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
          title="Meetings & visits"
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
              <Link href="/meetings/new" className="btn-primary flex items-center gap-2">
                Schedule
              </Link>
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
          {QUICK_VIEWS.map((view) => {
            const active =
              (view.key === 'all' && params.type === 'ALL') ||
              (view.key === 'site' && params.type === 'SITE_VISIT') ||
              (view.key === 'internal' && params.type === 'MEETING');
            return (
            <button
              key={view.key}
              type="button"
              onClick={() => applyView(view.key)}
              className={
                active ? 'btn-primary px-3 py-1.5 text-xs font-medium' : 'btn-secondary px-3 py-1.5 text-xs font-medium hover:bg-surface-high'
              }
            >
              {view.label}
            </button>
            );
          })}
        </div>

        {/* Filters card */}
        <div className="mb-6 card p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <Input
                aria-label="Search meetings"
                placeholder="Search title, lead…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full"
              />
            </div>
            <Select
              aria-label="Filter by type"
              value={params.type}
              onChange={(e) => patch({ type: (e.target.value as 'MEETING' | 'SITE_VISIT' | 'ALL') })}
              className="w-full"
            >
              <option value="">All types</option>
              {MEETING_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
              ))}
            </Select>
            <Select
              aria-label="Filter by status"
              value={params.status}
              onChange={(e) => patch({ status: e.target.value })}
              className="w-full"
            >
              <option value="">All statuses</option>
              {['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Input
              type="date"
              aria-label="Filter by from date"
              value={params.from}
              onChange={(e) => patch({ from: e.target.value })}
              className="w-full"
            />
            <Input
              type="date"
              aria-label="Filter by to date"
              value={params.to}
              onChange={(e) => patch({ to: e.target.value })}
              className="w-full"
            />
          </div>
        </div>

        {/* Leads table */}
        <div className="overflow-x-auto card">
          <Table
            head={['', 'Meeting', 'Type', 'Scheduled', 'Status', 'Lead', 'Unit', 'Actions']}
          >
            {rows.map((meeting) => {
              return (
                <tr key={meeting.id} className="group hover:bg-surface-high/50 transition-colors">
                  <td className="td w-8">
                    <input
                      type="checkbox"
                      checked={selected.includes(meeting.id)}
                      onChange={() => toggleOne(meeting.id)}
                      aria-label={`Select ${meeting.title}`}
                      className="rounded border-surface"
                    />
                  </td>
                  <td className="td">
                    <Link href={`/meetings/${meeting.id}`} className="block">
                      <span className="font-medium text-ink hover:text-primary-700">{meeting.title}</span>
                      <span className="block text-xs text-ink-faint">{meeting.id}</span>
                    </Link>
                  </td>
                  <td className="td">
                    <Badge tone={meeting.type === 'SITE_VISIT' ? 'green' : 'purple'}>
                      {meeting.type.replace(/_/g, ' ')}
                    </Badge>
                  </td>
                  <td className="td tabular-nums">
                    {new Date(meeting.scheduledAt).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="td"><StatusBadge status={meeting.status} /></td>
                  <td className="td text-ink-muted">{meeting.leadName ?? '—'}</td>
                  <td className="td text-ink-muted">{meeting.unitNo ?? '—'}</td>
                  <td className="td"><Menu items={rowActions(meeting)} /></td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="td text-center py-8 text-ink-muted">
                  No rows
                </td>
              </tr>
            )}
          </Table>
        </div>

        {/* Mobile card view */}
        <div className="divide-y divide-line md:hidden">
          {rows.map((meeting) => {
            return (
              <div key={meeting.id} className="card p-4 mb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/meetings/${meeting.id}`} className="font-medium text-ink hover:text-primary-700">
                          {meeting.title}
                        </Link>
                        <p className="text-xs text-ink-faint">{meeting.id}</p>
                      </div>
                      <Menu items={rowActions(meeting)} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge tone={meeting.type === 'SITE_VISIT' ? 'green' : 'purple'}>
                        {meeting.type.replace(/_/g, ' ')}
                      </Badge>
                      <StatusBadge status={meeting.status} />
                      <span className="text-xs text-ink-muted">{meeting.unitNo}</span>
                    </div>
                    <p className="mt-2 truncate text-sm text-ink-muted">
                      {meeting.leadName ?? '—'}
                    </p>
                    <p className="truncate text-xs text-ink-faint">{meeting.unitNo ?? 'No project'}</p>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="checkbox"
                      checked={selected.includes(meeting.id)}
                      onChange={() => toggleOne(meeting.id)}
                      aria-label={`Select ${meeting.title}`}
                      className="rounded border-surface"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {data && rows.length === 0 && (
          <EmptyState title="No meetings match" subtitle="Try adjusting the filters or schedule a new meeting." />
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
