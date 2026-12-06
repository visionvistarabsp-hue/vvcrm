import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashOtpCode } from '@/lib/auth-otp';

vi.mock('@/lib/db', () => ({ db: {} }));

const validKey = 'a'.repeat(64);

afterEach(() => {
  delete process.env.SETTINGS_ENCRYPTION_KEY;
});

describe('OTP code hashing', () => {
  it('uses the configured encryption key and binds a code to its challenge', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = validKey;

    const digest = hashOtpCode('challenge-1', '004219');

    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(hashOtpCode('challenge-1', '004219')).toBe(digest);
    expect(hashOtpCode('challenge-2', '004219')).not.toBe(digest);
    expect(hashOtpCode('challenge-1', '004220')).not.toBe(digest);
  });

  it('refuses to create OTP digests without the encryption key', () => {
    expect(() => hashOtpCode('challenge-1', '004219')).toThrow('SETTINGS_ENCRYPTION_KEY');
  });
});
