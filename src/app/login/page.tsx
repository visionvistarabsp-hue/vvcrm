import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import LoginForm from './LoginForm';

export const metadata = { title: 'Sign in' };

// Reads the session cookie, so this must render per request.
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  // Read server-side: the flag must not be exposed to the client bundle, and
  // AUTH_DEMO_MODE is intentionally not a NEXT_PUBLIC_ variable.
  const demoMode = process.env.AUTH_DEMO_MODE === 'true';

  // A genuinely signed-in visitor skips the form. This is a DB-validated check,
  // so a stale/expired/revoked cookie falls through and renders the form
  // instead of looping with the middleware redirect.
  if (!demoMode) {
    let me = null;
    try {
      me = await getCurrentUser();
    } catch {
      // A database hiccup must not make the login page unusable.
      me = null;
    }
    if (me) redirect('/');
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      {/* useSearchParams needs a Suspense boundary during prerender. */}
      <Suspense fallback={<div className="w-full max-w-sm" />}>
        <LoginForm demoMode={demoMode} />
      </Suspense>
    </main>
  );
}
