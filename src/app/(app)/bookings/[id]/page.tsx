'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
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
  Menu,
  Select,
  Spinner,
  StatusBadge,
  Textarea,
  cn,
} from '@/components/ui';
import { Check, Edit2, Mail, Phone, X } from 'lucide-react';
import CollectionScheduleCard from '@/components/CollectionScheduleCard';
import { whatsappHref } from '@/lib/leadUi';
import { BOOKING_STATUS } from '@/lib/constants';


type BookingDetail = {
  id: string; bookingNo: string; status: string; bookingDate: string; bookingAmount: string | null;
  saleValue: string | null; notes: string | null; unitNo: string | null;
  customer?: { name: string; phone: string; email: string } | null;
  unit?: { unitNo: string; towerName?: string | null } | null;
  project?: { name: string } | null;
  salesperson?: { name: string } | null;
  payments?: Array<{ id: string; amount: string; method: string; status: string; paymentDate: string }>;
  cancellations?: Array<{ id: string; reason: string | null; status: string }>;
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

export default function BookingDetailPage() {
  const { toasts, success, error: showError } = useToast();
  const params = useParams<{ id: string }>();
  const id = params.id as string;
  const { data: b, error, loading, reload } = useApi<BookingDetail>(`/api/bookings/${id}`, { deps: [id] });
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
      success('Saved');
    } catch (e) {
      showError((e as Error).message || 'Operation failed');
    } finally {
      setBusy(false);
    }
  }, [reload, success, showError]);

  if (loading && !b) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (error && !b) return <ApiErrorView error={error} onRetry={reload} />;
  if (!b) return <EmptyState title="Booking not found" />;

  return (
    <div>
      <ToastContainer toasts={toasts} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/bookings" className="text-sm text-ink-muted hover:underline">← Bookings</Link>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="text-2xl font-bold">{b.bookingNo}</h1>
            <StatusBadge status={b.status} />
          </div>
          <p className="text-sm text-ink-muted">
            {[b.customer?.name, b.project?.name, b.unit?.unitNo, b.salesperson?.name].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setPayOpen(true)}>Add payment</Button>
          <Button variant="secondary" onClick={() => setEditOpen(true)}>Edit</Button>
          {b.status !== 'CANCELLED' && b.status !== 'CANCELLATION_REQUESTED' && (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>Request cancellation</Button>
          )}
          <Menu items={[{ key: 'reload', label: 'Refresh', onClick: reload }]} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Payments" action={<Button onClick={() => setPayOpen(true)}>Add payment</Button>} />
            <div className="space-y-2">
              {(b.payments ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-2xl bg-clay-deep p-3 shadow-clay-inset-sm">
                  <div>
                    <p className="text-sm font-medium text-ink">₹ {Number(p.amount).toLocaleString('en-IN')}</p>
                    <p className="text-xs text-ink-faint">{p.method} · {new Date(p.paymentDate).toLocaleDateString('en-IN')}</p>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
              ))}
              {(b.payments ?? []).length === 0 && <p className="text-sm text-ink-faint">No payments recorded.</p>}
            </div>
          </Card>

          <CollectionScheduleCard bookingId={b.id} />

          <Card>
            <CardHeader title="Cancellations" />
            {(b.cancellations ?? []).map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-2xl bg-clay-deep p-3 shadow-clay-inset-sm">
                <p className="text-sm text-ink">{c.reason ?? 'Cancellation request'}</p>
                <StatusBadge status={c.status} />
              </div>
            ))}
            {(b.cancellations ?? []).length === 0 && <p className="text-sm text-ink-faint">No cancellation requests.</p>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Deal summary" />
            <dl className="space-y-2 text-sm">
              <Row label="Sale value" value={b.saleValue ? `₹ ${Number(b.saleValue).toLocaleString('en-IN')}` : '—'} />
              <Row label="Paid at booking" value={b.bookingAmount ? `₹ ${Number(b.bookingAmount).toLocaleString('en-IN')}` : '—'} />
              <Row label="Booking date" value={new Date(b.bookingDate).toLocaleDateString('en-IN')} />
              <Row label="Customer" value={b.customer?.name ?? '—'} />
              <Row label="Project" value={b.project?.name ?? '—'} />
              <Row label="Unit" value={[b.unit?.towerName, b.unit?.unitNo ?? b.unitNo].filter(Boolean).join(' · ') || '—'} />
              {b.notes && <Row label="Notes" value={b.notes} />}
            </dl>
          </Card>
          <Card>
            <CardHeader title="Actions" />
            <div className="space-y-2">
              <Link href={`/leads?q=${encodeURIComponent(b.customer?.name ?? '')}`} className="block rounded-xl bg-surface px-3 py-2 text-center font-semibold shadow-clay-sm text-center text-sm text-ink-muted hover:text-primary-700 hover:shadow-clay">
                View related lead
              </Link>
              <Button variant="danger" className="w-full" onClick={() => setCancelOpen(true)}>Cancel this booking</Button>
            </div>
          </Card>
        </div>
      </div>

      <Dialog open={payOpen} onClose={() => setPayOpen(false)} title="Add payment"
        footer={<><Button variant="secondary" onClick={() => setPayOpen(false)}>Close</Button></>}>
        <PaymentForm bookingId={id} onDone={() => { setPayOpen(false); reload(); }} />
      </Dialog>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Request cancellation"
        footer={<><Button variant="secondary" onClick={() => setCancelOpen(false)}>Close</Button></>}>
        <CancelForm bookingId={id} onDone={() => { setCancelOpen(false); reload(); }} />
      </Dialog>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title={`Edit ${b.bookingNo}`}
        footer={<><Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button><Button onClick={() => {}}>Save</Button></>}>
        <EditBookingForm booking={b} onDone={() => { setEditOpen(false); reload(); }} />
      </Dialog>
    </div>
  );

  function Row({ label, value }: { label: string; value: string }) {
    return (
      <div className="flex justify-between gap-3">
        <dt className="text-ink-faint">{label}</dt>
        <dd className="text-right font-medium text-ink">{value}</dd>
      </div>
    );
  }
}

type PaymentEmailPreview = {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  adminEmails: string[];
  clientEmail: string | null;
  payment: {
    bookingNo: string;
    customerName: string | null;
    projectName: string | null;
    unitNo: string | null;
    amount: string;
    method: string;
    paymentDate: string;
  };
};

function newRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function PaymentForm({ bookingId, onDone }: { bookingId: string; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<PaymentEmailPreview | null>(null);
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedPaymentId, setSavedPaymentId] = useState<string | null>(null);

  const payload = () => ({
    amount: Number(amount),
    method,
    paymentDate: new Date(paymentDate).toISOString(),
    reference: reference.trim() || undefined,
    notes: notes.trim() || undefined,
  });

  const openPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || Number(amount) <= 0) {
      setFormError('Enter a valid amount greater than 0.');
      return;
    }
    if (!paymentDate || Number.isNaN(new Date(paymentDate).getTime())) {
      setFormError('Choose a valid payment date.');
      return;
    }
    setPreviewing(true);
    setFormError(null);
    setSendError(null);
    setSendState('idle');
    setSavedPaymentId(null);
    try {
      const res = await fetcher<{ preview: PaymentEmailPreview }>(`/api/bookings/${bookingId}/payment-preview`, {
        method: 'POST',
        body: JSON.stringify(payload()),
      });
      setPreview(res.preview);
      setRequestKey(newRequestKey());
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  const sendEmail = async () => {
    if (!preview || !requestKey) return;
    setSending(true);
    setSendState('sending');
    setSendError(null);
    try {
      const res = await fetcher<{ status: 'SENT' | 'FAILED' | 'QUEUED'; payment?: { id: string }; error: string | null }>(
        `/api/bookings/${bookingId}/send-payment-email`,
        { method: 'POST', body: JSON.stringify({ requestKey, payment: payload() }) },
      );
      setSavedPaymentId(res.payment?.id ?? null);
      if (res.status === 'SENT') {
        onDone();
        return;
      }
      if (res.status === 'QUEUED') {
        setSendState('queued');
        setSendError('Email queued for delivery. It will be sent shortly — you can retry below.');
        return;
      }
      setSendState('failed');
      setSendError(res.error || 'Email delivery failed. Please retry.');
    } catch (err) {
      setSendState('failed');
      setSendError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (preview) {
    return (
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
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
          {preview.text}
        </pre>
        {sendError && (
          <p role="alert" className="rounded-xl bg-rose-100 px-4 py-3 text-sm font-medium text-rose-800">
            {sendError}
            {savedPaymentId && (
              <span className="mt-1 block text-xs font-normal">
                The payment was saved ({savedPaymentId.slice(0, 8)}…) so a retry will not create a duplicate.
              </span>
            )}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPreview(null)}>Back</Button>
          <Button onClick={sendEmail} loading={sending}>
            {sendState === 'failed' || sendState === 'queued' ? 'Retry send' : 'Confirm & send'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={openPreview} className="space-y-4">
      <Field label="Amount (₹)">
        <Input type="number" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" />
      </Field>
      <Field label="Method">
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {['CASH', 'CHEQUE', 'BANK_TRANSFER', 'UPI', 'CARD', 'NEFT', 'RTGS'].map((m) => <option key={m}>{m}</option>)}
        </select>
      </Field>
      <Field label="Payment date">
        <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required />
      </Field>
      <Field label="Reference" hint="Cheque no, UTR, etc. (optional)">
        <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. CHQ-001234" />
      </Field>
      <Field label="Notes" hint="Optional">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Additional notes…" />
      </Field>
      {formError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
      <div className="flex flex-col items-end gap-2">
        <p className="text-xs text-ink-faint">
          The admin email is required. You will review it before the payment is saved.
        </p>
        <Button type="submit" loading={previewing}>Send email to admin</Button>
      </div>
    </form>
  );
}

function CancelForm({ bookingId, onDone }: { bookingId: string; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetcher(`/api/bookings/${bookingId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason, reasonCategory: 'OTHER', refundAmount: refund ? Number(refund) : 0 }),
    });
    onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Reason"><textarea className="input min-h-[72px]" required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Field label="Refund amount (₹)" hint="0 if no refund due"><Input type="number" value={refund} onChange={(e) => setRefund(e.target.value)} /></Field>
      <Button type="submit" className="w-full">Submit request</Button>
    </form>
  );
}

function EditBookingForm({ booking, onDone }: { booking: BookingDetail; onDone: () => void }) {
  const [form, setForm] = useState({
    saleValue: booking.saleValue ?? '',
    bookingAmount: booking.bookingAmount ?? '',
    status: booking.status,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          saleValue: form.saleValue.trim() === '' ? null : Number(form.saleValue),
          bookingAmount: form.bookingAmount.trim() === '' ? null : Number(form.bookingAmount),
          status: form.status,
        }),
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Sale value (₹)">
          <Input type="number" min={0} step={1} value={form.saleValue} onChange={set('saleValue')} placeholder="Total deal value" />
        </Field>
        <Field label="Booking amount (₹)">
          <Input type="number" min={0} step={1} value={form.bookingAmount} onChange={set('bookingAmount')} placeholder="Amount paid at booking" />
        </Field>
        <Field label="Status">
          <Select value={form.status} onChange={set('status')}>
            {BOOKING_STATUS.map((s) => (
              <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
            ))}
          </Select>
        </Field>
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={saving}>Save changes</Button>
      </div>
    </form>
  );
}