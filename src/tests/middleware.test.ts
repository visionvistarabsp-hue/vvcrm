import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

/**
 * Authentication redirect guard.
 *
 * These tests pin the redirect contract and guard against the
 * `ERR_TOO_MANY_REDIRECTS` regression: a stale/expired `sp_session` cookie must
 * not make `/login` bounce to `/` while `/` bounces back to `/login`.
 */

function request(path: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  return new NextRequest(new URL(path, 'http://localhost:3000'), { headers });
}

function location(res: Response): string | null {
  return res.headers.get('location');
}

describe('middleware authentication redirects', () => {
  it('sends an unauthenticated browser from / to /login', () => {
    const res = middleware(request('/'));

    expect(res.status).toBe(307);
    const loc = new URL(location(res)!);
    expect(loc.pathname).toBe('/login');
    // The middleware deliberately omits `next` for the root path.
    expect(loc.searchParams.get('next')).toBeNull();
  });

  it('preserves the original path in the next param for deep links', () => {
    const res = middleware(request('/leads?status=NEW'));

    expect(res.status).toBe(307);
    const loc = new URL(location(res)!);
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('next')).toBe('/leads?status=NEW');
  });

  it('lets a request with a session cookie through to the protected page', () => {
    const res = middleware(request('/leads', 'sp_session=anything'));

    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(location(res)).toBeNull();
  });

  it('does NOT redirect /login to / when a stale cookie is present (loop regression)', () => {
    const res = middleware(request('/login', 'sp_session=stale-or-expired'));

    // Must render the login page, never bounce back to `/`.
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(location(res)).toBeNull();
  });

  it('does NOT redirect /signup to / when a stale cookie is present', () => {
    const res = middleware(request('/signup', 'sp_session=stale-or-expired'));

    expect(res.status).toBe(200);
    expect(location(res)).toBeNull();
  });

  it('always renders public pages even with a cookie', () => {
    for (const path of ['/login', '/signup', '/forgot-password']) {
      const res = middleware(request(path, 'sp_session=stale-or-expired'));
      expect(res.status).toBe(200);
      expect(location(res)).toBeNull();
    }
  });

  it('returns JSON 401 for API routes without a session', () => {
    const res = middleware(request('/api/leads'));

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('lets public API auth routes through without a session', () => {
    for (const path of [
      '/api/auth/login',
      '/api/auth/login/verify',
      '/api/auth/signup/verify',
      '/api/auth/password/forgot',
      '/api/auth/password/reset',
    ]) {
      const res = middleware(request(path));
      expect(res.status).toBe(200);
      expect(res.headers.get('x-middleware-next')).toBe('1');
    }
  });
});

describe('redirect chain (no loop)', () => {
  it('never produces a two-step cycle for a stale cookie', () => {
    // Reproduce the two hops that used to loop: `/` -> `/login` (server page)
    // and `/login` -> `/` (old middleware rule). With the fix, the middleware
    // no longer emits the second hop, so the chain terminates at `/login`.
    const login = middleware(request('/login', 'sp_session=stale'));
    const root = middleware(request('/', 'sp_session=stale'));

    expect(login.status).toBe(200);
    expect(location(login)).toBeNull();

    // The root page's server-side redirect is to `/login`; that is the only hop.
    const loc = location(root);
    if (loc) {
      const next = new URL(loc, 'http://localhost:3000');
      expect(next.pathname).toBe('/login');
    }
  });
});