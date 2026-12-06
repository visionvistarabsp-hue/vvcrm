'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import BrandFooter from '@/components/BrandFooter';
import { applyCrmTheme, DEFAULT_CRM_THEME } from '@/lib/crm-themes';
import { fetcher } from '@/lib/fetcher';
import { MIN_PASSWORD_LENGTH, checkPasswordPolicy } from '@/lib/password-policy';
import type { CurrentUser } from '@/lib/auth';

const EMPTY = { name: '', email: '', password: '', confirm: '' };

export default function SignupForm() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => applyCrmTheme(DEFAULT_CRM_THEME), []);
  const set =
    (k: keyof typeof EMPTY) =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (form.password !== form.confirm) {
      setError('Passwords do not match');
      return;
    }

    // Same policy the server enforces, so the user finds out before submitting.
    const problem = checkPasswordPolicy(form.password);
    if (problem) {
      setError(problem);
      return;
    }

    setSubmitting(true);
    try {
      if (!challengeId) {
        const result = await fetcher<{ challengeId: string; requiresOtp: true }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name: form.name, email: form.email, password: form.password }),
        });
        setChallengeId(result.challengeId);
        setSubmitting(false);
        return;
      }

      await fetcher<{ user: CurrentUser }>('/api/auth/signup/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, code }),
      });
      router.replace('/');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <div className="rounded-xl bg-primary-800 p-3">
          <Image
            src="/vision_vistara_logo.png"
            alt="Vision Vistara"
            width={221}
            height={76}
            unoptimized
            className="h-auto w-40 object-contain"
          />
        </div>
        <h1 className="text-xl font-bold text-ink">Create your account</h1>
        <p className="text-sm text-ink-muted">Get access to the SalesPoint CRM</p>
      </div>

      <div className="card bg-surface p-6">
        <form onSubmit={submit} className="space-y-4">
          {challengeId ? (
            <>
              <p className="text-sm text-ink-muted">
                We sent a 6-digit verification code to <strong>{form.email}</strong>.
              </p>
              <Field label="Email verification code">
                <Input
                  type="text"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Full name">
                <Input
                  name="name"
                  autoComplete="name"
                  required
                  autoFocus
                  value={form.name}
                  onChange={set('name')}
                  placeholder="e.g. Ravi Kumar"
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  value={form.email}
                  onChange={set('email')}
                  placeholder="you@company.com"
                />
              </Field>
              <Field label="Password" hint={`At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number`}>
                <Input
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={form.password}
                  onChange={set('password')}
                  placeholder="••••••••"
                />
              </Field>
              <Field label="Confirm password">
                <Input
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  required
                  value={form.confirm}
                  onChange={set('confirm')}
                  placeholder="••••••••"
                />
              </Field>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-error-50 px-3 py-2 text-sm font-medium text-error-700">
              {error}
            </p>
          )}

          <Button type="submit" loading={submitting} className="w-full">
            {challengeId ? 'Verify email and create account' : 'Create account'}
          </Button>
          {challengeId && (
            <button
              type="button"
              className="w-full text-sm font-medium text-primary-700 hover:underline"
              onClick={() => {
                setChallengeId(null);
                setCode('');
                setError(null);
              }}
            >
              Change signup details
            </button>
          )}
        </form>

        <p className="mt-5 text-center text-sm text-ink-muted">
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-primary-700 underline">Sign in</Link>
        </p>
      </div>

      <BrandFooter className="mt-6" />
    </div>
  );
}
