import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const beginLoginOtp = vi.fn();
const completeLoginOtp = vi.fn();
const beginSignupOtp = vi.fn();
const completeSignupOtp = vi.fn();
const setSessionCookie = vi.fn();

vi.mock('@/lib/auth-otp', () => ({
  beginLoginOtp,
  completeLoginOtp,
  beginSignupOtp,
  completeSignupOtp,
}));

vi.mock('@/lib/session', () => ({ setSessionCookie }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: vi.fn() }));

const { POST: startLogin } = await import('@/app/api/auth/login/route');
const { POST: verifyLogin } = await import('@/app/api/auth/login/verify/route');
const { POST: startSignup } = await import('@/app/api/auth/signup/route');
const { POST: verifySignup } = await import('@/app/api/auth/signup/verify/route');

function request(path: string, body: unknown) {
  return new NextRequest(`https://crm.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const context = { params: Promise.resolve({}) };

afterEach(() => {
  vi.clearAllMocks();
});

describe('authentication OTP routes', () => {
  it('does not create a session when login credentials only start OTP verification', async () => {
    beginLoginOtp.mockResolvedValue({ challengeId: '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca' });

    const response = await startLogin(
      request('/api/auth/login', { email: 'user@example.com', password: 'Password123!', role: 'TEAM_LEADER' }),
      context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      requiresOtp: true,
      challengeId: '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca',
    });
    expect(setSessionCookie).not.toHaveBeenCalled();
  });

  it('sets the session cookie only after login OTP verification succeeds', async () => {
    completeLoginOtp.mockResolvedValue({
      token: 'session-token',
      maxAgeSeconds: 3600,
      user: { id: 'user-1' },
    });

    const response = await verifyLogin(
      request('/api/auth/login/verify', {
        challengeId: '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca',
        code: '004219',
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(setSessionCookie).toHaveBeenCalledWith('session-token', 3600);
    expect(completeLoginOtp).toHaveBeenCalledWith(
      '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca',
      '004219',
      expect.objectContaining({ ip: null }),
    );
  });

  it('does not create a signup session until the email code is verified', async () => {
    beginSignupOtp.mockResolvedValue({ challengeId: '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca' });

    const response = await startSignup(
      request('/api/auth/signup', {
        name: 'Test User',
        email: 'user@example.com',
        password: 'Password123!',
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(setSessionCookie).not.toHaveBeenCalled();

    completeSignupOtp.mockResolvedValue({
      token: 'signup-session',
      maxAgeSeconds: 3600,
      user: { id: 'user-2' },
    });
    const verifyResponse = await verifySignup(
      request('/api/auth/signup/verify', {
        challengeId: '4ee586f4-4f90-45f1-bc18-c77fc0c1a8ca',
        code: '004219',
      }),
      context,
    );

    expect(verifyResponse.status).toBe(200);
    expect(setSessionCookie).toHaveBeenCalledWith('signup-session', 3600);
  });
});
