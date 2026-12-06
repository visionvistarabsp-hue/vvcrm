'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import BrandFooter from '@/components/BrandFooter';
import { fetcher } from '@/lib/fetcher';
import { MIN_PASSWORD_LENGTH, checkPasswordPolicy } from '@/lib/password-policy';

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [complete, setComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (complete) return;

    if (challengeId) {
      if (password !== confirm) {
        setError('Passwords do not match');
        return;
      }
      const policyError = checkPasswordPolicy(password);
      if (policyError) {
        setError(policyError);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (!challengeId) {
        const result = await fetcher<{ challengeId: string }>('/api/auth/password/forgot', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setChallengeId(result.challengeId);
      } else {
        await fetcher<{ success: true }>('/api/auth/password/reset', {
          method: 'POST',
          body: JSON.stringify({ challengeId, code, password }),
        });
        setComplete(true);
      }
      setSubmitting(false);
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold text-ink">Reset your password</h1>
        <p className="mt-2 text-sm text-ink-muted">
          {complete
            ? 'Your password has been updated. You can now sign in.'
            : challengeId
              ? `Enter the code sent to ${email} and choose a new password.`
              : 'Enter your account email. If it is registered, we will send a verification code.'}
        </p>
      </div>

      <div className="card bg-surface p-6">
        {complete ? (
          <Link href="/login" className="btn-primary block w-full text-center">Back to sign in</Link>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {!challengeId ? (
              <Field label="Email">
                <Input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@company.com"
                />
              </Field>
            ) : (
              <>
                <Field label="Verification code">
                  <Input
                    type="text"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    maxLength={6}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                  />
                </Field>
                <Field label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number`}>
                  <Input
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                  />
                </Field>
                <Field label="Confirm new password">
                  <Input
                    type="password"
                    name="confirm"
                    autoComplete="new-password"
                    required
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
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
              {challengeId ? 'Reset password' : 'Send verification code'}
            </Button>
            {challengeId && (
              <button
                type="button"
                className="w-full text-sm font-medium text-primary-700 hover:underline"
                onClick={() => {
                  setChallengeId(null);
                  setCode('');
                  setPassword('');
                  setConfirm('');
                  setError(null);
                }}
              >
                Request another code
              </button>
            )}
          </form>
        )}

        {!complete && (
          <p className="mt-5 text-center text-sm text-ink-muted">
            <Link href="/login" className="font-medium text-primary-700 underline">Back to sign in</Link>
          </p>
        )}
      </div>

      <BrandFooter className="mt-6" />
    </div>
  );
}
