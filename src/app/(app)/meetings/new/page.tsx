'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Dialog, Field, Input, PageHeader, Select, Textarea } from '@/components/ui';
import EntityPicker, { toLocalInput, type Picked } from '@/components/EntityPicker';
import { fetcher } from '@/lib/fetcher';
import { useApi } from '@/lib/useApi';
import { MEETING_TYPES } from '@/lib/constants';
import { buildMeetingPayload } from '@/lib/meetingPayload';

function defaultSchedule(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() > 30 ? 60 : 30);
  return toLocalInput(d);
}

type Project = { id: string; name: string; location?: string | null };

type EmailPreview = {
  to: string;
  from: string;
  fromName: string;
  replyTo: string | null;
  subject: string;
  text: string;
  adminEmails: string[];
  clientEmail: string | null;
};

type SendResponse = {
  meeting: { id: string };
  email: { status: 'SENT' | 'FAILED' | 'QUEUED'; to: string | null; error: string | null };
  ok: boolean;
};

function newRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function NewMeetingPage() {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked>(null);
  const [form, setForm] = useState({
    type: 'SITE_VISIT',
    projectId: '',
    visitNumber: '1',
    title: '',
    scheduledAt: defaultSchedule(),
    location: '',
    notes: '',
    unitNo: '',
  });
  const [error, setError] = useState<string | null>(null);

  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // Distinguishes pending/sent/failed so the UI never claims a queued email was
  // delivered. The meeting row is created idempotently (requestKey) and the
  // email job is retried safely with the same key.
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle');
  const [savedMeetingId, setSavedMeetingId] = useState<string | null>(null);

  const projectsUrl = useMemo(() => '/api/projects?pageSize=100', []);
  const { data: projectData } = useApi<{ items: Project[] }>(projectsUrl, { deps: [] });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const isVisit = form.type === 'SITE_VISIT';

  const payload = () => (picked ? buildMeetingPayload(form, picked) : null);

  const validate = (): boolean => {
    if (!picked) {
      setError('Pick a lead or customer to continue.');
      return false;
    }
    if (!form.scheduledAt || Number.isNaN(new Date(form.scheduledAt).getTime())) {
      setError('Choose a valid date and time for the meeting.');
      return false;
    }
    return true;
  };

  /** Step 1: build the ADMIN email preview the TEAM_LEADER reviews. */
  const openPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setPreviewing(true);
    setError(null);
    setSendError(null);
    setSendState('idle');
    setSavedMeetingId(null);
    try {
      const res = await fetcher<{ preview: EmailPreview }>('/api/meetings/email-preview', {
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

  /**
   * Step 2: create the meeting and send the ADMIN email, idempotently.
   *
   * The meeting is created with the same `requestKey` on every attempt, and the
   * email job uses a deterministic digest key, so retrying never duplicates
   * either. A non-SENT result is reported honestly (queued/failed) instead of
   * being treated as success.
   */
  const sendEmail = async () => {
    if (!preview || !requestKey) return;
    setSending(true);
    setSendState('sending');
    setSendError(null);
    try {
      const res = await fetcher<SendResponse>('/api/meetings/send-email', {
        method: 'POST',
        body: JSON.stringify({ requestKey, meeting: payload() }),
      });
      setSavedMeetingId(res.meeting?.id ?? null);
      if (res.email?.status === 'SENT') {
        router.push('/meetings');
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
      <PageHeader
        title="Schedule meeting"
        subtitle="Book a site visit or a call with a prospect"
        action={<Link href="/meetings" className="btn-secondary">Cancel</Link>}
      />

      <form onSubmit={openPreview} className="card space-y-6 p-7">
        <EntityPicker
          value={picked}
          onChange={setPicked}
          label="Customer / Lead Name"
          hint="Meetings must be attached to a lead or a customer so the activity is logged."
          autoFocus
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Type">
            <Select value={form.type} onChange={set('type')}>
              {MEETING_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, ' ').toLowerCase()}</option>
              ))}
            </Select>
          </Field>
          <Field label="Scheduled at">
            <Input type="datetime-local" value={form.scheduledAt} onChange={set('scheduledAt')} required />
          </Field>
          {isVisit && (
            <>
              <Field label="Project">
                <Select value={form.projectId} onChange={set('projectId')}>
                  <option value="">Not project specific</option>
                  {projectData?.items?.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}{p.location ? ` — ${p.location}` : ''}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Visit number" hint="Tracks repeat visits per lead">
                <Select value={form.visitNumber} onChange={set('visitNumber')}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>Visit #{n}</option>)}
                </Select>
              </Field>
            </>
          )}
        </div>

        <Field label="Title" hint="Shown on the calendar">
          <Input value={form.title} onChange={set('title')} placeholder="Site visit — Whitefield 3BHK" />
        </Field>

        <Field label="Unit" hint="Optional — e.g. A-1203">
          <Input value={form.unitNo} onChange={set('unitNo')} placeholder="A-1203" />
        </Field>

        <Field label="Location">
          <Input value={form.location} onChange={set('location')} placeholder="Project site office / customer office" />
        </Field>

        <Field label="Notes">
          <Textarea value={form.notes} onChange={set('notes')} placeholder="What to cover, who is joining, documents to carry…" />
        </Field>

        {error && (
          <p role="alert" className="rounded-xl bg-rose-100 px-4 py-3 text-sm font-medium text-rose-800 shadow-clay-inset-sm">
            {error}
          </p>
        )}

        <div className="flex flex-col items-end gap-2">
          <p className="text-xs text-ink-faint">
            The admin email is required. You will review it before the meeting is created.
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
                {savedMeetingId && (
                  <span className="mt-1 block text-xs font-normal">
                    The meeting was saved ({savedMeetingId.slice(0, 8)}…) so a retry will not create a duplicate.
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