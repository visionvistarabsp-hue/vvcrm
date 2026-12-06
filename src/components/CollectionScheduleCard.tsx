'use client';

import { useState } from 'react';
import { useApi, fetcher } from '@/lib/fetcher';
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Spinner } from '@/components/ui';
import { formatDate, inr } from '@/lib/utils';

type Milestone = {
  id: string; seq: number; name: string; dueDate: string;
  amount: string; status: string; paidAmount: string;
  outstanding: number; daysUntilDue: number; overdue: boolean; notes: string | null;
};
type Schedule = {
  bookingId: string; bookingNo: string; saleValue: string;
  totalPlanned: number; totalReceived: number; totalOutstanding: number;
  unallocated: number; nextDue: { name: string; dueDate: string; amount: number } | null;
  overdueCount: number; milestones: Milestone[];
};

const STATUS_TONE: Record<string, string> = {
  PENDING: 'border border-outline-variant bg-surface-container text-outline',
  PARTIAL: 'border border-primary-200/40 bg-[#2a1a45] text-primary-100',
  PAID: 'border border-success/40 bg-[#002113] text-success',
  WAIVED: 'border border-outline-variant bg-surface-high text-ink-muted',
};

const label = (s: string) => s.toLowerCase();

type ScheduleEmailPreview = {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  adminEmails: string[];
  clientEmail: string | null;
  schedule: {
    bookingNo: string;
    customerName: string | null;
    projectName: string | null;
    unitNo: string | null;
    saleValue: string;
    totalPlanned: number;
    milestones: Array<{ name: string; dueDate: string; amount: string; percentage: string | null }>;
  };
};

function newRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sch_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Instalment plan for one booking, with a quick way to build the plan. */
export default function CollectionScheduleCard({ bookingId }: { bookingId: string }) {
  const { data, error, loading, reload } = useApi<Schedule>(
    `/api/collections/schedule?bookingId=${encodeURIComponent(bookingId)}`,
    { deps: [bookingId] },
  );
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<ScheduleEmailPreview | null>(null);
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [rows, setRows] = useState([
    { name: 'Booking amount', dueDate: '' },
    { name: 'Agreement registration', dueDate: '' },
    { name: 'Possession', dueDate: '' },
  ]);

  const openPreview = async () => {
    const filled = rows.filter((r) => r.name.trim() && r.dueDate);
    if (filled.length === 0) {
      setPlanError('Fill in a name and due date for at least one instalment.');
      return;
    }
    setPreviewing(true);
    setPlanError(null);
    setSendError(null);
    setSendState('idle');
    try {
      const res = await fetcher<{ preview: ScheduleEmailPreview }>('/api/collections/schedule-preview', {
        method: 'POST',
        body: JSON.stringify({
          bookingId,
          milestones: filled.map((r, i) => ({
            name: r.name.trim(),
            dueDate: r.dueDate,
            percentage: i === 0 ? '20' : i === 1 ? '30' : '50',
          })),
        }),
      });
      setPreview(res.preview);
      setRequestKey(newRequestKey());
    } catch (e) {
      setPlanError((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  const sendEmail = async () => {
    if (!preview || !requestKey) return;
    setSending(true);
    setSendState('sending');
    setSendError(null);
    const filled = rows.filter((r) => r.name.trim() && r.dueDate);
    try {
      const res = await fetcher<{ status: 'SENT' | 'FAILED' | 'QUEUED'; error: string | null }>('/api/collections/send-schedule-email', {
        method: 'POST',
        body: JSON.stringify({
          requestKey,
          bookingId,
          milestones: filled.map((r, i) => ({
            name: r.name.trim(),
            dueDate: r.dueDate,
            percentage: i === 0 ? '20' : i === 1 ? '30' : '50',
          })),
        }),
      });
      if (res.status === 'SENT') {
        setPreview(null);
        setPlanning(false);
        reload();
        return;
      }
      if (res.status === 'QUEUED') {
        setSendState('queued');
        setSendError('Email queued for delivery. It will be sent shortly — you can retry below.');
        return;
      }
      setSendState('failed');
      setSendError(res.error || 'Email delivery failed. Please retry.');
    } catch (e) {
      setSendState('failed');
      setSendError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (preview) {
    return (
      <Card>
        <CardHeader title="Review admin email — payment schedule" />
        <div className="space-y-4">
          <div className="space-y-1 text-sm">
            <p><span className="font-medium text-ink-soft">To:</span> {preview.to || '(no admin email configured)'}</p>
            <p><span className="font-medium text-ink-soft">Customer copy:</span> {preview.clientEmail ?? 'Not sent (no valid customer email)'}</p>
            <p><span className="font-medium text-ink-soft">From:</span> {preview.fromName} &lt;{preview.from}&gt;</p>
            {preview.replyTo && (
              <p><span className="font-medium text-ink-soft">Reply-To:</span> {preview.replyTo}</p>
            )}
            <p><span className="font-medium text-ink-soft">Subject:</span> {preview.subject}</p>
          </div>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-outline-variant bg-surface-low p-4 text-xs leading-relaxed text-ink-muted">
            {preview.text}
          </pre>
          {sendError && (
            <p role="alert" className="rounded border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-error">
              {sendError}
              <span className="mt-1 block text-xs font-normal">
                The schedule was saved so a retry will not create a duplicate.
              </span>
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPreview(null)}>Back</Button>
            <Button onClick={sendEmail} loading={sending}>
              {sendState === 'failed' || sendState === 'queued' ? 'Retry send' : 'Confirm & send'}
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  if (loading && !data) {
    return (
      <Card>
        <CardHeader title="Payment schedule" />
        <div className="flex justify-center py-6"><Spinner /></div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader title="Payment schedule" />
        <p className="text-sm text-ink-faint">{error.message}</p>
      </Card>
    );
  }

  const hasPlan = (data?.milestones.length ?? 0) > 0;

  return (
    <Card>
      <CardHeader
        title="Payment schedule"
        subtitle={hasPlan ? 'Instalments against the sale value' : 'No instalment plan yet'}
        action={
          <Button variant="secondary" onClick={() => setPlanning((v) => !v)}>
            {hasPlan ? 'Replace plan' : 'Set up plan'}
          </Button>
        }
      />

      {hasPlan && data && (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Sum label="Planned" value={inr(data.totalPlanned, true)} />
            <Sum label="Received" value={inr(data.totalReceived, true)} tone="text-emerald-600" />
            <Sum
              label="Outstanding"
              value={inr(data.totalOutstanding, true)}
              tone={data.totalOutstanding > 0 ? 'text-rose-600' : undefined}
            />
          </div>

          {data.overdueCount > 0 && (
            <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {data.overdueCount} {data.overdueCount === 1 ? 'instalment is' : 'instalments are'} overdue.
              {data.nextDue && ` Next due: ${data.nextDue.name} on ${formatDate(data.nextDue.dueDate)}.`}
            </p>
          )}
          {data.unallocated > 0 && (
            <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              {inr(data.unallocated)} received has no instalment to sit against.
            </p>
          )}

          <div className="space-y-2">
            {data.milestones.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl bg-clay-deep p-3 shadow-clay-inset-sm ${m.overdue ? 'ring-1 ring-rose-300' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{m.name}</p>
                    <p className={`text-xs ${m.overdue ? 'font-semibold text-rose-600' : 'text-ink-faint'}`}>
                      Due {formatDate(m.dueDate)}
                      {m.overdue ? ` · ${Math.abs(m.daysUntilDue)}d late` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold tabular-nums text-ink">{inr(m.amount)}</p>
                    <Badge tone={m.status === 'PAID' ? 'green' : 'gray'}>
                      {label(m.status)}
                    </Badge>
                  </div>
                </div>
                {m.status === 'PARTIAL' && (
                  <p className="mt-1.5 text-xs text-ink-muted">
                    {inr(m.paidAmount)} received · {inr(m.outstanding)} still due
                  </p>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {!hasPlan && !planning && (
        <EmptyState
          title="No instalment plan"
          subtitle="Set one up so collections can chase what is due, and when."
        />
      )}

      {planning && (
        <div className="mt-2 space-y-3 rounded-2xl bg-clay-deep p-4 shadow-clay-inset-sm">
          <p className="text-xs text-ink-muted">
            Percentages are applied to the sale value and spread across the instalments you list.
          </p>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-2 gap-2">
              <Field label="Instalment">
                <Input
                  value={r.name}
                  onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                />
              </Field>
              <Field label="Due date">
                <Input
                  type="date"
                  value={r.dueDate}
                  onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))}
                />
              </Field>
            </div>
          ))}
          <div className="flex gap-2">
            {rows.length < 6 && (
              <Button
                variant="secondary"
                onClick={() => setRows((rs) => [...rs, { name: '', dueDate: '' }])}
              >
                Add instalment
              </Button>
            )}
            <Button onClick={openPreview} loading={previewing} className="ml-auto">Send email to admin</Button>
          </div>
          {planError && <p className="text-xs font-semibold text-rose-600">{planError}</p>}
        </div>
      )}
    </Card>
  );
}

function Sum({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-clay-deep px-3 py-2 shadow-clay-inset-sm">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">{label}</p>
      <p className={`mt-0.5 text-sm font-bold tabular-nums ${tone ?? 'text-ink'}`}>{value}</p>
    </div>
  );
}
