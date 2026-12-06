'use client';

import { useEffect, useState } from 'react';
import { MessageCircle, ShieldCheck, Trash2 } from 'lucide-react';
import { Button, Card, CardHeader, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { ApiErrorView, fetcher, useApi } from '@/lib/fetcher';

type WhatsAppSettings = {
  encryptionConfigured: boolean;
  configured: boolean;
  accessTokenMask: string | null;
  phoneNumberId: string;
  fromPhone: string;
  templateName: string;
  templateLanguage: string;
};

export default function MyWhatsAppPage() {
  const { data, error, loading, reload } = useApi<WhatsAppSettings>('/api/auth/me/whatsapp');
  const [accessToken, setAccessToken] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [fromPhone, setFromPhone] = useState('');
  const [templateName, setTemplateName] = useState('lead_alert');
  const [templateLanguage, setTemplateLanguage] = useState('en');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setPhoneNumberId(data.phoneNumberId);
    setFromPhone(data.fromPhone);
    setTemplateName(data.templateName);
    setTemplateLanguage(data.templateLanguage);
  }, [data]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    setFormError(null);
    try {
      await fetcher('/api/auth/me/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
          phoneNumberId,
          fromPhone,
          templateName,
          templateLanguage,
        }),
      });
      setAccessToken('');
      setFeedback('Your WhatsApp Business connection is saved.');
      await reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm('Disconnect your WhatsApp Business account from this CRM?')) return;
    setRemoving(true);
    setFeedback(null);
    setFormError(null);
    try {
      await fetcher('/api/auth/me/whatsapp', { method: 'DELETE' });
      setAccessToken('');
      setFeedback('Your WhatsApp Business account is disconnected.');
      await reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="My WhatsApp Business"
        subtitle="Connect your own Meta WhatsApp Business Cloud API account to message your CRM contacts."
      />

      <ApiErrorView error={error} onRetry={reload} />
      {loading && !data && <div className="flex justify-center py-10"><Spinner /></div>}

      {data && (
        <>
          {!data.encryptionConfigured && (
            <Card className="border border-error/40 bg-error-container">
              <p className="font-semibold text-error">Secure credential storage is not configured.</p>
              <p className="mt-1 text-sm text-error">
                Ask your CRM administrator to configure SETTINGS_ENCRYPTION_KEY before saving a WhatsApp token.
              </p>
            </Card>
          )}

          <Card>
            <CardHeader
              title={data.configured ? 'Business account connected' : 'Connect your business account'}
              subtitle={data.configured ? `Access token: ${data.accessTokenMask ?? 'set (hidden)'}` : 'Your access token is encrypted and never shown again.'}
              action={data.configured ? (
                <span className="flex items-center gap-1 text-xs font-semibold text-primary-700">
                  <ShieldCheck size={15} /> Connected
                </span>
              ) : undefined}
            />

            <div className="mb-5 rounded-xl border border-outline-variant bg-surface-low p-4 text-sm text-ink-muted">
              <p className="font-semibold text-ink">What you need from Meta</p>
              <p className="mt-1">
                A WhatsApp Business Cloud API access token, your Phone Number ID, and an approved message template.
                The template must have a body placeholder such as {'{{1}}'}; the message you write is sent in that placeholder.
              </p>
            </div>

            <form className="space-y-4" onSubmit={(event) => void save(event)}>
              <Field
                label="System user access token"
                hint={data.configured ? 'Leave blank to keep the current token; enter a new token to rotate it.' : 'Encrypted before it is stored.'}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={accessToken}
                  onChange={(event) => setAccessToken(event.target.value)}
                  placeholder={data.configured ? '•••••• (unchanged)' : 'Paste your Meta token'}
                  disabled={!data.encryptionConfigured}
                />
              </Field>
              <Field label="Phone Number ID" hint="Numeric ID from your WhatsApp Business API setup.">
                <Input value={phoneNumberId} onChange={(event) => setPhoneNumberId(event.target.value)} inputMode="numeric" />
              </Field>
              <Field label="Business phone number" hint="Optional display number, for example +919876543210.">
                <Input value={fromPhone} onChange={(event) => setFromPhone(event.target.value)} placeholder="+91…" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Approved template name">
                  <Input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="lead_alert" />
                </Field>
                <Field label="Template language">
                  <Input value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)} placeholder="en or en_US" />
                </Field>
              </div>

              {formError && <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-error">{formError}</p>}
              {feedback && <p role="status" className="rounded-xl bg-primary-50 px-4 py-3 text-sm text-primary-800">{feedback}</p>}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={saving} disabled={!data.encryptionConfigured}>
                  <MessageCircle size={16} /> Save WhatsApp setup
                </Button>
                {data.configured && (
                  <Button type="button" variant="secondary" loading={removing} onClick={() => void remove()}>
                    <Trash2 size={16} /> Disconnect
                  </Button>
                )}
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
