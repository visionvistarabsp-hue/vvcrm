'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/useApi';
import { Button, Dialog, Field, Input, PageHeader, Select } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import EntityPicker, { type Picked } from '@/components/EntityPicker';

type ProjectOption = { id: string; name: string };

type EmailPreview = {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  adminEmails: string[];
  clientEmail: string | null;
  booking: {
    projectName: string;
    towerName: string | null;
    unitNo: string | null;
    customerName: string | null;
    saleValue: string;
    bookingAmount: string;
    bookingDate: string;
  };
};

type SendResponse = {
  booking: { id: string };
  email: { status: 'SENT' | 'FAILED' | 'QUEUED'; to: string | null; error: string | null };
  ok: boolean;
};

function newRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function NewBookingPage() {
  const router = useRouter();
  const projects = useApi<{ items: ProjectOption[] }>('/api/projects');
  const [picked, setPicked] = useState<Picked>(null);
  const [form, setForm] = useState({
    projectId: '', unitNo: '', customerName: '', phone: '', email: '',
    saleValue: '', bookingAmount: '', notes: '', bookingDate: new Date().toISOString().slice(0, 10),
  });
  const [error, setError] = useState<string | null>(null);

  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [savedBookingId, setSavedBookingId] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    const allProjects = projects.data?.items ?? [];
    if (allProjects.length === 1 && !form.projectId) setForm((f) => ({ ...f, projectId: allProjects[0].id }));
  }, [projects.data, form.projectId]);

  const pickProject = async (projectId: string) => {
    setForm((f) => ({ ...f, projectId }));
  };

  const payload = () => {
    if (!picked && !form.customerName.trim()) return null;
    return {
      projectId: form.projectId,
      unitNo: form.unitNo.trim() || undefined,
      leadId: picked?.kind === 'lead' ? picked.id : undefined,
      customerId: picked?.kind === 'customer' ? picked.id : undefined,
      newCustomer: !picked ? {
        name: form.customerName,
        phone: form.phone,
        email: form.email || undefined,
      } : undefined,
      bookingAmount: form.bookingAmount ? Number(form.bookingAmount) : 0,
      saleValue: Number(form.saleValue),
      bookingDate: new Date(form.bookingDate).toISOString(),
      notes: form.notes || undefined,
    };
  };

  const validate = (): boolean => {
    if (!form.projectId) {
      setError('Select a property.');
      return false;
    }
    if (!form.unitNo.trim()) {
      setError('Enter the unit identifier.');
      return false;
    }
    if (!picked && (!form.customerName.trim() || !form.phone.trim())) {
      setError('Pick a lead/customer or enter the customer name and phone.');
      return false;
    }
    if (!form.saleValue || Number(form.saleValue) <= 0) {
      setError('Enter the sale value for the booking.');
      return false;
    }
    if (!form.bookingDate || Number.isNaN(new Date(form.bookingDate).getTime())) {
      setError('Choose a valid booking date.');
      return false;
    }
    return true;
  };

  const openPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setPreviewing(true);
    setError(null);
    setSendError(null);
    setSendState('idle');
    setSavedBookingId(null);
    try {
      const res = await fetcher<{ preview: EmailPreview }>('/api/bookings/email-preview', {
        method: 'POST',
        body: JSON.stringify(payload()),
      });
      setPreview(res.preview);
      setRequestKey(newRequestKey());
    } catch (err) {
      setError((err as Error).message);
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
      const res = await fetcher<SendResponse>('/api/bookings/send-email', {
        method: 'POST',
        body: JSON.stringify({ requestKey, booking: payload() }),
      });
      setSavedBookingId(res.booking?.id ?? null);
      if (res.email?.status === 'SENT') {
        router.push(`/bookings/${res.booking.id}`);
        router.refresh();
        return;
      }
      if (res.email?.status === 'QUEUED') {
        setSendState('queued');
        setSendError('Email queued for delivery. It will be sent shortly — you can retry below.');
        return;
      }
      setSendState('failed');
      setSendError(res.email?.error || 'Email delivery failed. Please retry.');
    } catch (err) {
      setSendState('failed');
      setSendError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="New booking" subtitle="Pick an available unit and capture the deal" action={<Link href="/bookings" className="btn-ghost">Cancel</Link>} />

      <form onSubmit={openPreview} className="card space-y-5 p-6">
        <EntityPicker
          value={picked}
          onChange={setPicked}
          label="Lead or existing customer"
          hint="Booking will be linked to the selected lead or customer."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Property">
            <Select value={form.projectId} onChange={(e) => pickProject(e.target.value)}>
              <option value="">Select property…</option>
              {projects.data?.items?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Unit" hint="Type the unit number manually (e.g. A-1204)">
            <Input value={form.unitNo} onChange={set('unitNo')} placeholder="e.g. A-1204" required />
          </Field>
          <Field label="Customer name">
            <Input value={form.customerName} onChange={set('customerName')} required={!picked} placeholder="e.g. Ananya Sharma" />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set('phone')} required={!picked} placeholder="+91 …" />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set('email')} placeholder="Optional" />
          </Field>
          <Field label="Sale value (₹)">
            <Input type="number" value={form.saleValue} onChange={set('saleValue')} placeholder="Total deal value" />
          </Field>
          <Field label="Initial payment (₹)">
            <Input type="number" value={form.bookingAmount} onChange={set('bookingAmount')} placeholder="Amount paid at booking" />
          </Field>
          <Field label="Booking date">
            <Input type="date" value={form.bookingDate} onChange={set('bookingDate')} required />
          </Field>
        </div>
        <Field label="Notes"><Input value={form.notes} onChange={set('notes')} placeholder="Payment plan, terms…" /></Field>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-col items-end gap-2">
          <p className="text-xs text-ink-faint">
            The admin email is required. You will review it before the booking is created.
          </p>
          <Button type="submit" loading={previewing}>Send email to admin</Button>
        </div>
      </form>

      <Dialog
        open={preview !== null}
        onClose={() => setPreview(null)}
        title="Review admin email"
        footer={
          sendState === 'failed' || sendState === 'queued' ? (
            <>
              <Button variant="secondary" onClick={() => setPreview(null)}>Close</Button>
              <Button onClick={sendEmail} loading={sending}>Retry send</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setPreview(null)}>Back</Button>
              <Button onClick={sendEmail} loading={sending}>Confirm &amp; send</Button>
            </>
          )
        }
      >
        {preview && (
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
                {savedBookingId && (
                  <span className="mt-1 block text-xs font-normal">
                    The booking was saved ({savedBookingId.slice(0, 8)}…) so a retry will not create a duplicate.
                  </span>
                )}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}