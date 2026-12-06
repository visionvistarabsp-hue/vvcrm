'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Button, Dialog, Field, Textarea } from '@/components/ui';
import { fetcher, useApi } from '@/lib/fetcher';

type WhatsAppSettings = {
  configured: boolean;
  fromPhone: string;
  templateName: string;
  templateLanguage: string;
};

type Props = {
  leadId: string;
  leadName: string;
  contactPhone: string | null;
};

function requestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `wa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function WhatsAppSendDialog({ leadId, leadName, contactPhone }: Props) {
  const { data: settings, loading } = useApi<WhatsAppSettings>('/api/auth/me/whatsapp');
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setSending(true);
    setError(null);
    setSent(false);
    try {
      await fetcher('/api/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({ leadId, message, requestKey: requestKey() }),
      });
      setSent(true);
      setMessage('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        disabled={!contactPhone || loading}
        onClick={() => { setOpen(true); setError(null); setSent(false); }}
      >
        <MessageCircle size={16} /> Send WhatsApp
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`WhatsApp ${leadName}`}
        footer={
          settings?.configured ? (
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
              <Button onClick={() => void send()} loading={sending} disabled={!message.trim()}>
                Send message
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
          )
        }
      >
        {!settings?.configured ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">
              Connect your own WhatsApp Business account before sending messages from the CRM.
            </p>
            <Link href="/my-whatsapp" className="text-sm font-semibold text-primary-700 hover:underline">
              Configure My WhatsApp
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-low p-3 text-xs text-ink-muted">
              <p>To: {contactPhone || 'contact number on file'}</p>
              <p>From: {settings.fromPhone || 'your connected business number'}</p>
              <p>Approved template: {settings.templateName} ({settings.templateLanguage})</p>
            </div>
            <Field label="Message" hint="This text is inserted into the approved template's {{1}} placeholder.">
              <Textarea
                rows={5}
                maxLength={1024}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder={`Write a WhatsApp message for ${leadName}…`}
              />
            </Field>
            {error && <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-error">{error}</p>}
            {sent && <p role="status" className="rounded-xl bg-primary-50 px-4 py-3 text-sm text-primary-800">WhatsApp message queued.</p>}
          </div>
        )}
      </Dialog>
    </>
  );
}
