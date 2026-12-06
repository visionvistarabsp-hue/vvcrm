'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView, fetcher } from '@/lib/fetcher';
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, Field, Input, Money, PageHeader, Pagination, Select, StatusBadge, Table, Textarea } from '@/components/ui';
import { COMMISSION_TYPES, COMMISSION_STATUS, PAYABLE_TO } from '@/lib/constants';

type Rule = {
  id: string; name: string; type: string; payableTo: string; rate: string | null;
  fixedAmount: string | null; isActive: boolean; version: number;
  personId?: string | null; projectId?: string | null; brokerName?: string | null;
  createdById?: string | null; effectiveFrom?: string | null; notes?: string | null;
};

type Snapshot = {
  id: string; bookingId: string; ruleName: string | null; ruleVersion: number | null;
  personId: string | null; personName: string | null; personRole: string | null;
  basis: string; baseAmount: string | null; rate: string | null; amount: string;
  status: string; payableOn: string | null; createdAt: string;
  booking?: { id: string; bookingNo: string; saleValue: string | null } | null;
};

type LedgerRow = {
  id: string; personId: string | null; personName: string | null;
  credit: string; debit: string; runningBalance: string;
  sourceType: string; notes: string | null; createdAt: string;
};

type Me = { user: { id: string; name: string; email: string; role: string; permissions: string[]; isSuperAdmin: boolean } };
type TeamMember = { id: string; name: string; role: string };
type Page<T> = { items: T[]; total?: number };

const rate = (n: any) => {
  const v = Number(n);
  return isNaN(v) ? 0 : v;
};

const day = (value?: string | null) => (value ? new Date(value).toLocaleDateString('en-IN') : '—');

export default function CommissionsPage() {
  const me = useApi<Me>('/api/auth/me');
  const canManage = Boolean(me.data?.user?.isSuperAdmin || me.data?.user?.permissions?.includes('commissions.manage'));
  const canApprove = Boolean(me.data?.user?.isSuperAdmin || me.data?.user?.permissions?.includes('commissions.approve'));
  const isAdmin = me.data?.user?.role === 'ADMIN';
  const myId = me.data?.user?.id;

  const rules = useApi<Page<Rule>>(canManage ? '/api/commissions/rules' : null);
  const team = useApi<Page<TeamMember>>(isAdmin ? '/api/team' : null);
  const [active, setActive] = useState(true);

  const [ruleOpen, setRuleOpen] = useState(false);
  const [editRule, setEditRule] = useState<Rule | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [personFilter, setPersonFilter] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const pageSize = 20;
  const snapshots = useApi<Page<Snapshot>>(
    canManage
      ? `/api/commissions/snapshots?page=${page}&pageSize=${pageSize}${statusFilter ? `&status=${statusFilter}` : ''}${personFilter ? `&personId=${personFilter}` : ''}`
      : null,
  );

  const [ledgerPerson, setLedgerPerson] = useState('');
  const ledger = useApi<Page<LedgerRow>>(
    canManage ? `/api/commissions/ledger${ledgerPerson ? `?personId=${ledgerPerson}` : ''}` : null,
  );

  const [busyId, setBusyId] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<Snapshot | null>(null);

  const visible = rules.data?.items?.filter((r) => (active ? r.isActive : !r.isActive)) ?? [];
  const snapshotItems = snapshots.data?.items ?? [];
  const ledgerItems = ledger.data?.items ?? [];

  const openCreate = () => { setEditRule(null); setRuleOpen(true); };
  const openEdit = (r: Rule) => { setEditRule(r); setRuleOpen(true); };

  /** A team leader may only change the rules they created or that name them. */
  const canEditRule = (r: Rule) =>
    Boolean(me.data?.user?.isSuperAdmin || r.createdById === myId || r.personId === myId);

  const archive = async (r: Rule) => {
    if (!window.confirm(`Archive rule "${r.name}"? Existing commissions keep their snapshot.`)) return;
    setBusyId(r.id);
    try {
      await fetcher(`/api/commissions/rules/${r.id}`, { method: 'DELETE' });
      await rules.reload();
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const actSnapshot = async (id: string, action: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await fetcher(`/api/commissions/snapshots/${id}`, { method: 'POST', body: JSON.stringify({ action }) });
      await Promise.all([snapshots.reload(), ledger.reload()]);
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const query = new URLSearchParams();
      if (statusFilter) query.set('status', statusFilter);
      if (personFilter) query.set('personId', personFilter);
      const response = await fetch(`/api/commissions/export?${query.toString()}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'commissions.csv';
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  if (me.error) {
    return <ApiErrorView error={me.error} onRetry={me.reload} />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commissions"
        subtitle="Rules, calculated commissions and ledger"
        action={canManage ? <Button onClick={openCreate}>New rule</Button> : undefined}
      />

      <Card>
        <CardHeader
          title="Commission rules"
          subtitle="Versioned — editing creates a new version"
          action={
            <div className="flex gap-1">
              <button className={active ? 'btn-primary !py-1' : 'btn-secondary !py-1'} onClick={() => setActive(true)}>Active</button>
              <button className={!active ? 'btn-primary !py-1' : 'btn-secondary !py-1'} onClick={() => setActive(false)}>Archived</button>
            </div>
          }
        />
        <ApiErrorView error={rules.error} onRetry={rules.reload} />
        <Table head={['Name', 'Type', 'Payable to', 'Rate / Fixed', 'Version', 'Effective from', 'Status', canManage ? 'Actions' : ''].filter(Boolean)}>
          {visible.map((r) => (
            <tr key={r.id}>
              <td className="td font-medium text-ink">{r.name}</td>
              <td className="td"><Badge tone="purple">{r.type.replace(/_/g, ' ')}</Badge></td>
              <td className="td text-ink-muted">{r.payableTo.replace(/_/g, ' ')}</td>
              <td className="td tabular-nums">
                {r.type === 'FIXED' ? `₹ ${rate(r.fixedAmount).toLocaleString('en-IN')}` : `${rate(r.rate)}%`}
              </td>
              <td className="td text-ink-faint">v{r.version}</td>
              <td className="td text-ink-muted">{day(r.effectiveFrom)}</td>
              <td className="td"><StatusBadge status={r.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
              {canManage && (
                <td className="td">
                  {canEditRule(r) && (
                    <div className="flex gap-2">
                      {r.isActive && <Button variant="secondary" className="!px-3 !py-1" onClick={() => openEdit(r)}>Edit</Button>}
                      {r.isActive && (
                        <Button variant="secondary" className="!px-3 !py-1" loading={busyId === r.id} disabled={busyId === r.id} onClick={() => archive(r)}>
                          Archive
                        </Button>
                      )}
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </Table>
        {rules.data && visible.length === 0 && (
          <EmptyState
            title={active ? 'No commission rules' : 'No archived rules'}
            action={active && canManage ? <Button onClick={openCreate}>Create a rule</Button> : undefined}
          />
        )}
      </Card>

      <Card>
        <CardHeader
          title="Calculated commissions"
          subtitle="Per-booking entitlements"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="!w-auto !py-1">
                <option value="">All statuses</option>
                {COMMISSION_STATUS.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
              </Select>
              {isAdmin && (
                <Select value={personFilter} onChange={(e) => { setPersonFilter(e.target.value); setPage(1); }} className="!w-auto !py-1">
                  <option value="">All people</option>
                  {(team.data?.items ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              )}
              {canManage && (
                <Button variant="secondary" className="!px-3 !py-1" loading={exporting} onClick={exportCsv}>Export CSV</Button>
              )}
            </div>
          }
        />
        <ApiErrorView error={snapshots.error} onRetry={snapshots.reload} />
        {exportError && (
          <div className="mb-4 rounded border border-error/40 bg-error-container px-4 py-3 text-sm text-error">{exportError}</div>
        )}
        <Table head={['Booking', 'Person', 'Rule', 'Base', 'Amount', 'Status', canApprove ? 'Actions' : ''].filter(Boolean)}>
          {snapshotItems.map((s) => (
            <tr key={s.id}>
              <td className="td font-medium text-ink">{s.booking?.bookingNo ?? s.bookingId ?? '—'}</td>
              <td className="td text-ink-muted">{s.personName ?? s.personId ?? '—'}</td>
              <td className="td text-ink-muted">{s.ruleName ? `${s.ruleName}${s.ruleVersion ? ` (v${s.ruleVersion})` : ''}` : '—'}</td>
              <td className="td tabular-nums">₹ <Money value={s.baseAmount} /></td>
              <td className="td tabular-nums font-medium">₹ <Money value={s.amount} /></td>
              <td className="td"><StatusBadge status={s.status} /></td>
              {canApprove && (
                <td className="td">
                  <div className="flex gap-2">
                    {['PENDING', 'PAYABLE'].includes(s.status) && (
                      <Button className="!px-3 !py-1" loading={busyId === s.id} disabled={busyId === s.id} onClick={() => actSnapshot(s.id, 'approve')}>Approve</Button>
                    )}
                    {!['REVERSED', 'PAID'].includes(s.status) && (
                      <>
                        <Button variant="secondary" className="!px-3 !py-1" disabled={busyId === s.id} onClick={() => actSnapshot(s.id, 'reject')}>Reject</Button>
                        <Button variant="secondary" className="!px-3 !py-1" onClick={() => setAdjust(s)}>Adjust</Button>
                      </>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </Table>
        {snapshots.data && snapshotItems.length === 0 && <EmptyState title="No calculated commissions" subtitle="They appear when a booking is created." />}
        <Pagination page={page} total={snapshots.data?.total ?? snapshotItems.length} pageSize={pageSize} onChange={setPage} />
      </Card>

      {canManage && (
        <Card>
          <CardHeader
            title="Commission ledger"
            subtitle="Running balance per person"
            action={
              <Select value={ledgerPerson} onChange={(e) => setLedgerPerson(e.target.value)} className="!w-auto !py-1">
                <option value="">All people</option>
                {(team.data?.items ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            }
          />
          <ApiErrorView error={ledger.error} onRetry={ledger.reload} />
          <Table head={['Date', 'Person', 'Credit', 'Debit', 'Balance', 'Note']}>
            {ledgerItems.map((l) => (
              <tr key={l.id}>
                <td className="td text-ink-muted">{day(l.createdAt)}</td>
                <td className="td text-ink">{l.personName ?? l.personId ?? '—'}</td>
                <td className="td tabular-nums">₹ <Money value={l.credit} /></td>
                <td className="td tabular-nums">₹ <Money value={l.debit} /></td>
                <td className="td tabular-nums font-medium">₹ <Money value={l.runningBalance} /></td>
                <td className="td text-ink-muted">{l.notes ?? l.sourceType ?? '—'}</td>
              </tr>
            ))}
          </Table>
          {ledger.data && ledgerItems.length === 0 && <EmptyState title="No ledger entries" subtitle="Entries are added when commissions are created or adjusted." />}
        </Card>
      )}

      <RuleDialog
        open={ruleOpen}
        initial={editRule}
        team={team.data?.items ?? []}
        canPickPerson={isAdmin}
        onClose={() => setRuleOpen(false)}
        onDone={() => { setRuleOpen(false); rules.reload(); }}
      />

      <AdjustDialog
        snapshot={adjust}
        onClose={() => setAdjust(null)}
        onDone={() => { setAdjust(null); snapshots.reload(); ledger.reload(); }}
      />
    </div>
  );
}

function RuleDialog({ open, initial, team, canPickPerson, onClose, onDone }: {
  open: boolean; initial: Rule | null; team: TeamMember[]; canPickPerson: boolean; onClose: () => void; onDone: () => void;
}) {
  const projects = useApi<{ items: Array<{ id: string; code: string; name: string }> }>('/api/projects');
  const empty = { name: '', type: 'PERCENTAGE', payableTo: 'SALES_EXECUTIVE', rate: '', fixedAmount: '', projectId: '', personId: '', brokerName: '', effectiveFrom: '', notes: '' };
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    setForm({
      name: initial?.name ?? '',
      type: initial?.type ?? 'PERCENTAGE',
      payableTo: initial?.payableTo ?? 'SALES_EXECUTIVE',
      rate: initial?.rate ?? '',
      fixedAmount: initial?.fixedAmount ?? '',
      projectId: initial?.projectId ?? '',
      personId: initial?.personId ?? '',
      brokerName: initial?.brokerName ?? '',
      // Blank means "starts now" — a new version supersedes the old one today.
      effectiveFrom: '',
      notes: initial?.notes ?? '',
    });
  }, [open, initial]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = {
        name: form.name,
        type: form.type,
        payableTo: form.payableTo,
        rate: form.type === 'PERCENTAGE' && form.rate ? Number(form.rate) : null,
        fixedAmount: form.type === 'FIXED' && form.fixedAmount ? Number(form.fixedAmount) : null,
        projectId: form.projectId || null,
        personId: form.personId || null,
        brokerName: form.payableTo === 'BROKER' && form.brokerName ? form.brokerName : null,
        effectiveFrom: form.effectiveFrom || undefined,
        notes: form.notes || null,
      };
      await fetcher(initial ? `/api/commissions/rules/${initial.id}` : '/api/commissions/rules', {
        method: initial ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={initial ? 'Edit commission rule' : 'New commission rule'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>{initial ? 'Save as new version' : 'Create'}</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name"><Input id="rule-name" name="name" value={form.name} onChange={set('name')} required placeholder="e.g. Sales executive — 8% on sale value" /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Type">
            <Select id="rule-type" name="type" value={form.type} onChange={set('type')}>
              {COMMISSION_TYPES.map((t) => <option key={t}>{t.replace(/_/g, ' ')}</option>)}
            </Select>
          </Field>
          <Field label="Payable to">
            <Select id="rule-payable-to" name="payableTo" value={form.payableTo} onChange={set('payableTo')}>
              {PAYABLE_TO.map((t) => <option key={t}>{t.replace(/_/g, ' ')}</option>)}
            </Select>
          </Field>
        </div>
        {form.type === 'PERCENTAGE' ? (
          <Field label="Commission percentage (%)">
            <Input id="rule-rate" name="rate" type="number" step="0.01" min="0" max="100" value={form.rate} onChange={set('rate')} placeholder="e.g. 8" required />
          </Field>
        ) : (
          <Field label="Fixed commission amount (₹)">
            <Input id="rule-fixed-amount" name="fixedAmount" type="number" step="0.01" min="0" value={form.fixedAmount} onChange={set('fixedAmount')} placeholder="e.g. 2000" required />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Project (optional)">
            <Select id="rule-project" name="projectId" value={form.projectId} onChange={set('projectId')}>
              <option value="">All projects</option>
              {projects.data?.items?.map((p) => (
                <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
              ))}
            </Select>
          </Field>
          {canPickPerson ? (
            <Field label="Person (optional)">
              <Select id="rule-person" name="personId" value={form.personId} onChange={set('personId')}>
                <option value="">Any / role-based</option>
                {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Person" hint="Rules you create apply to you">
              <Input id="rule-person" name="personId" value="Yourself" readOnly />
            </Field>
          )}
        </div>
        {form.payableTo === 'BROKER' && (
          <Field label="Broker name"><Input id="rule-broker" name="brokerName" value={form.brokerName} onChange={set('brokerName')} placeholder="e.g. ABC Properties" /></Field>
        )}
        <Field label="Effective from (optional)" hint="Blank starts the rule today">
          <Input id="rule-effective-from" name="effectiveFrom" type="date" value={form.effectiveFrom} onChange={set('effectiveFrom')} />
        </Field>
        <Field label="Notes (optional)"><Textarea id="rule-notes" name="notes" rows={2} value={form.notes} onChange={set('notes')} /></Field>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}

function AdjustDialog({ snapshot, onClose, onDone }: { snapshot: Snapshot | null; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [type, setType] = useState('ADJUSTMENT');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    setAmount('');
    setType('ADJUSTMENT');
    setReason('');
    setError(null);
    setSaving(false);
  }, [snapshot]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot) return;
    setSaving(true);
    setError(null);
    try {
      await fetcher('/api/commissions/adjustments', {
        method: 'POST',
        body: JSON.stringify({ snapshotId: snapshot.id, amount: Number(amount), type, reason }),
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(snapshot)} onClose={onClose} title="Adjust commission"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>Apply</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-ink-muted">
          {snapshot?.personName ?? 'This person'} · {snapshot?.booking?.bookingNo ?? snapshot?.bookingId}
        </p>
        <Field label="Amount (₹)" hint="Positive adds, negative deducts">
          <Input id="adjust-amount" name="amount" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Type">
          <Select id="adjust-type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="ADJUSTMENT">Adjustment</option>
            <option value="DEDUCTION">Deduction</option>
            <option value="REVERSAL">Reversal</option>
          </Select>
        </Field>
        <Field label="Reason"><Input id="adjust-reason" name="reason" value={reason} onChange={(e) => setReason(e.target.value)} required placeholder="e.g. Site visit bonus" /></Field>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}
