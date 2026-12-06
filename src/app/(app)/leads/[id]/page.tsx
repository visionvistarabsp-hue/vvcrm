'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView, fetcher } from '@/lib/fetcher';
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, Field, Input, Menu, Select, Spinner, StatusBadge, Textarea } from '@/components/ui';
import LeadAiPanel from '@/components/LeadAiPanel';
import LeadOperations from '@/components/LeadOperations';
import WhatsAppSendDialog from '@/components/WhatsAppSendDialog';
import { canLeadAction, leadStatusOptions, type Me } from '@/lib/leadUi';

type LeadDetail = {
  id: string; leadNo: string; name: string; phone: string; whatsapp: string; email: string;
  source: string; campaign: string | null; adName: string | null; budget: string | null;
  preferredLocation: string | null; propertyType: string | null; requirement: string | null;
  priority: string; status: string; tags: string[] | null; notes: string | null; projectId: string | null;
  ownerId: string | null; ownerName: string | null; projectName: string | null;
  isDuplicate: boolean; duplicateOfId: string | null; createdAt: string;
  nextFollowupAt?: string | null;
  customer?: { id: string; customerNo: string; name: string } | null;
  activities?: unknown[];
};

type UserOption = { id: string; name: string; role: string };

export default function LeadDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id as string;
  const { data: lead, error, loading, reload } = useApi<LeadDetail>(`/api/leads/${id}`, { deps: [id] });
  const [busy, setBusy] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [assignUser, setAssignUser] = useState('');
  const [editing, setEditing] = useState(false);
  const [opsRefresh, setOpsRefresh] = useState(0);

  const me = useApi<Me>('/api/auth/me', { deps: [] });
  const canUpdate = canLeadAction(me.data, 'leads.update');
  const canDelete = canLeadAction(me.data, 'leads.delete');
  const canAssign = canLeadAction(me.data, 'leads.assign');
  const canMerge = canLeadAction(me.data, 'leads.merge');
  const isAdmin = me.data?.user?.role === 'ADMIN';
  const users = useApi<{ items: UserOption[] }>(
    isAdmin && canAssign ? '/api/users/assignable' : null,
    { deps: [isAdmin, canAssign] },
  );

  const isDuplicateBanner = lead?.isDuplicate ? (
    <div className="card mb-4 flex items-center justify-between border-amber-200 bg-amber-50 p-4">
      <p className="text-sm text-amber-800">This lead is marked as a duplicate.</p>
      {canMerge && (
        <Button variant="secondary" onClick={async () => { await fetcher('/api/leads/duplicates', { method: 'POST', body: JSON.stringify({ leadId: id, duplicateOfId: lead.duplicateOfId, resolution: 'NOT_DUPLICATE' }) }); reload(); }}>
          Mark as not duplicate
        </Button>
      )}
    </div>
  ) : null;

  if (loading && !lead) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (error && !lead) return <ApiErrorView error={error} onRetry={reload} />;
  if (!lead) return <EmptyState title="Lead not found" />;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
      setOpsRefresh((n) => n + 1);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Link href="/leads" className="text-sm text-ink-muted hover:underline">← Leads</Link>
          </div>
          <h1 className="mt-1 text-2xl font-bold">{lead.name}</h1>
          <p className="text-sm text-ink-muted">
            {lead.leadNo} · {lead.source} · {lead.ownerName ?? 'Unassigned'} · created {new Date(lead.createdAt).toLocaleDateString('en-IN')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <WhatsAppSendDialog leadId={id} leadName={lead.name} contactPhone={lead.whatsapp || lead.phone || null} />
          <StatusBadge status={lead.status} />
          <Badge tone={lead.priority === 'URGENT' ? 'red' : lead.priority === 'HIGH' ? 'amber' : 'gray'}>{lead.priority}</Badge>
          {(canUpdate || canDelete) && (
            <Menu
              items={[
                ...(canUpdate ? [
                  { key: 'complete', label: 'Mark deal completed', onClick: () => act(() => changeStatus('DEAL_COMPLETED')) },
                  { key: 'not_interested', label: 'Mark not interested', onClick: () => act(() => changeStatus('NOT_INTERESTED')) },
                ] : []),
                ...(canDelete ? [
                  { key: 'delete', label: 'Delete lead', danger: true, onClick: () => act(() => del()) },
                ] : []),
              ]}
            />
          )}
        </div>
      </div>

      {isDuplicateBanner}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Details" action={canUpdate ? <button type="button" onClick={() => setEditing(true)} className="text-sm text-primary-700">Edit</button> : undefined} />
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Detail label="Phone" value={lead.phone ?? '—'} />
              <Detail label="WhatsApp" value={lead.whatsapp ?? '—'} />
              <Detail label="Email" value={lead.email ?? '—'} />
              <Detail label="Budget" value={lead.budget ? `₹ ${Number(lead.budget).toLocaleString('en-IN')}` : '—'} />
              <Detail label="Preferred location" value={lead.preferredLocation ?? '—'} />
              <Detail label="Property type" value={lead.propertyType ?? '—'} />
              <Detail label="Campaign" value={lead.campaign ?? '—'} />
              <Detail label="Ad name" value={lead.adName ?? '—'} />
              <Detail label="Priority" value={lead.priority} />
            </dl>
            {lead.requirement && <p className="mt-4 text-sm text-ink">{lead.requirement}</p>}
            {lead.notes && <p className="mt-2 text-sm text-ink-muted">{lead.notes}</p>}
            {lead.tags?.length ? <div className="mt-3 flex gap-1.5">{lead.tags.map((t) => <Badge key={t}>{t}</Badge>)}</div> : null}
          </Card>
          {editing && (
            <EditLeadDialog
              lead={lead}
              onClose={() => setEditing(false)}
              onSaved={async () => {
                setEditing(false);
                await reload();
              }}
            />
          )}

          <LeadOperations leadId={id} refreshKey={opsRefresh} />
        </div>

        <div className="space-y-6">
          <LeadAiPanel leadId={id} />

          {canUpdate && (
            <Card>
              <CardHeader title="Change status" />
              <div className="space-y-3">
                <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                  <option value="">Select status…</option>
                  {leadStatusOptions(lead.status, me.data?.user?.role).map((status) => (
                    <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                  ))}
                </Select>
                <Button className="w-full" disabled={!newStatus || busy} onClick={() => act(() => changeStatus(newStatus))}>
                  Apply status
                </Button>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Assignee" subtitle={`Currently: ${lead.ownerName ?? 'unassigned'}`} />
            {isAdmin && canAssign && users.error && <ApiErrorView error={users.error} onRetry={users.reload} />}
            {isAdmin && canAssign ? (
              <div className="space-y-3">
                <Select value={assignUser} onChange={(e) => setAssignUser(e.target.value)}>
                  <option value="">Select user…</option>
                  {users.data?.items?.map((user) => (
                    <option key={user.id} value={user.id}>{user.name} ({user.role.replace(/_/g, ' ')})</option>
                  ))}
                </Select>
                <Button
                  className="w-full"
                  disabled={!assignUser || busy}
                  onClick={() => act(async () => {
                    await fetcher(`/api/leads/${id}/assign`, { method: 'POST', body: JSON.stringify({ userId: assignUser }) });
                    setAssignUser('');
                  })}
                >
                  Assign
                </Button>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">Only an admin can reassign this lead.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Linked" />
            <div className="space-y-1.5 text-sm">
              {lead.customer ? (
                <Link href={`/customers/${lead.customer.id}`} className="flex justify-between text-ink-muted hover:text-primary-700">
                  <span>Customer record</span>
                  <span className="font-medium text-ink">{lead.customer.customerNo}</span>
                </Link>
              ) : (
                <div className="flex justify-between text-ink-muted"><span>Customer record</span><span>Not created</span></div>
              )}
              <div className="flex justify-between text-ink-muted">
                <span>Next follow-up</span>
                <span>{lead.nextFollowupAt ? new Date(lead.nextFollowupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );

  async function changeStatus(status: string) {
    await fetcher(`/api/leads/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
    setNewStatus('');
  }
  async function del() {
    if (!confirm('Delete this lead permanently?')) return;
    await fetcher(`/api/leads/${id}`, { method: 'DELETE' });
    router.push('/leads');
  }
}

function EditLeadDialog({
  lead,
  onClose,
  onSaved,
}: {
  lead: LeadDetail;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    name: lead.name,
    phone: lead.phone ?? '',
    whatsapp: lead.whatsapp ?? '',
    email: lead.email ?? '',
    projectId: lead.projectId ?? '',
    budget: lead.budget ?? '',
    preferredLocation: lead.preferredLocation ?? '',
    propertyType: lead.propertyType ?? '',
    requirement: lead.requirement ?? '',
    notes: lead.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectsUrl = useMemo(() => '/api/projects?pageSize=100', []);
  const { data: projectData } = useApi<{ items: Array<{ id: string; name: string; location?: string | null }> }>(projectsUrl, { deps: [] });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          projectId: form.projectId || null,
          budget: form.budget ? Number(form.budget) : null,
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
      open
      onClose={onClose}
      title="Edit lead"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={saving}>Save changes</Button>
      </>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><Input value={form.name} onChange={set('name')} required /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={set('phone')} /></Field>
        <Field label="WhatsApp"><Input value={form.whatsapp} onChange={set('whatsapp')} /></Field>
        <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Interested property">
          <Select value={form.projectId} onChange={set('projectId')}>
            <option value="">No specific property</option>
            {projectData?.items?.map((project) => (
              <option key={project.id} value={project.id}>{project.name}{project.location ? ` — ${project.location}` : ''}</option>
            ))}
          </Select>
        </Field>
        <Field label="Budget (₹)"><Input type="number" value={form.budget} onChange={set('budget')} /></Field>
        <Field label="Preferred location"><Input value={form.preferredLocation} onChange={set('preferredLocation')} /></Field>
        <Field label="Property type"><Input value={form.propertyType} onChange={set('propertyType')} /></Field>
      </div>
      <div className="mt-4 space-y-4">
        <Field label="Requirement"><Textarea value={form.requirement} onChange={set('requirement')} /></Field>
        <Field label="Notes"><Textarea value={form.notes} onChange={set('notes')} /></Field>
      </div>
      {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </Dialog>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-faint">{label}</dt>
      <dd className="mt-0.5 text-ink">{value}</dd>
    </div>
  );
}