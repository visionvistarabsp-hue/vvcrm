'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Field, Input, PageHeader, Select, Textarea, Button } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import { buildNewLeadPayload } from '@/lib/lead-form';
import { useApi } from '@/lib/useApi';

const EMPTY = {
  name: '', phone: '', whatsapp: '', preferredLocation: '', projectId: '', requirement: '', notes: '',
};

export default function NewLeadPage() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectsUrl = useMemo(() => '/api/projects?pageSize=100', []);
  const { data: projectData } = useApi<{ items: Array<{ id: string; name: string; location?: string | null }> }>(projectsUrl, { deps: [] });
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetcher<{ lead: { id: string }; duplicates: unknown[] }>('/api/leads', {
        method: 'POST',
        body: JSON.stringify(buildNewLeadPayload(form)),
      });
      router.push(`/leads/${res.lead.id}${res.duplicates?.length ? '?duplicates=1' : ''}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="New lead" subtitle="Capture a prospect from any channel" action={<Link href="/leads" className="btn-ghost">Cancel</Link>} />
      <form onSubmit={submit} className="card space-y-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" hint="As provided by the prospect">
            <Input value={form.name} onChange={set('name')} required placeholder="e.g. Ravi Kumar" />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set('phone')} required placeholder="+91 98xxxxxx" />
          </Field>
          <Field label="WhatsApp">
            <Input value={form.whatsapp} onChange={set('whatsapp')} placeholder="Optional" />
          </Field>
          <Field label="Preferred location">
            <Input value={form.preferredLocation} onChange={set('preferredLocation')} placeholder="e.g. Whitefield, Bengaluru" />
          </Field>
          <Field label="Interested property">
            <Select value={form.projectId} onChange={set('projectId')}>
              <option value="">No specific property</option>
              {projectData?.items?.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}{project.location ? ` — ${project.location}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Requirement">
          <Textarea value={form.requirement} onChange={set('requirement')} placeholder="Bedrooms, budget range, timeline…" />
        </Field>
        <Field label="Notes">
          <Textarea value={form.notes} onChange={set('notes')} placeholder="Anything valuable for the sales team" />
        </Field>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Link href="/leads" className="btn-secondary">Cancel</Link>
          <Button type="submit" loading={saving}>Create lead</Button>
        </div>
      </form>
    </div>
  );
}