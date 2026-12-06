import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  sendEmail,
  senderDisplayName,
  providerAllowsPerUserSender,
  defaultFromName,
  type ResendConfig,
} from '@/lib/resend';

/**
 * Sender identity for CRM notification email.
 *
 * The envelope sender must stay on the verified CRM mailbox; the acting
 * TEAM_LEADER is identified through the display name and Reply-To. An arbitrary
 * user address is never used as the From header.
 */
const config: ResendConfig = {
  apiKey: 'test-key',
  fromEmail: 'crm@salespoint.in',
  fromName: 'SalesPoint CRM',
};

function stubFetch(): Array<{ url: string; body: Record<string, unknown> }> {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return { ok: true, text: async () => JSON.stringify({ id: 'email-1' }) } as unknown as Response;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

beforeEach(() => {
  delete process.env.EMAIL_FROM_NAME;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('senderDisplayName', () => {
  it('renders "<name> via CRM" for a named team member', () => {
    expect(senderDisplayName('Aadarsh Ojha')).toBe('Aadarsh Ojha via CRM');
  });

  it('falls back to the CRM default when the team member has no name', () => {
    expect(senderDisplayName(null)).toBe(defaultFromName());
    expect(senderDisplayName('   ')).toBe(defaultFromName());
  });
});

describe('providerAllowsPerUserSender', () => {
  it('is false for Resend (only verified-domain senders are authorized)', () => {
    expect(providerAllowsPerUserSender(config)).toBe(false);
  });

  it('is false for SMTP (Gmail relays only as the authenticated mailbox)', () => {
    expect(
      providerAllowsPerUserSender({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        user: 'crm@salespoint.in',
        appPassword: 'app-pass',
        fromEmail: 'crm@salespoint.in',
        fromName: 'CRM',
      }),
    ).toBe(false);
  });
});

describe('sendEmail sender identity', () => {
  it('keeps the verified CRM sender and carries the team member in the display name and Reply-To', async () => {
    const calls = stubFetch();

    await sendEmail(config, {
      to: 'admin@example.com',
      subject: 'New Meeting Created — Amit Sharma',
      text: 'Meeting created by: Aadarsh Ojha',
      fromName: 'Aadarsh Ojha via CRM',
      replyTo: 'aadarsh@example.com',
    });

    expect(calls).toHaveLength(1);
    const { body } = calls[0];
    expect(body.from).toBe('Aadarsh Ojha via CRM <crm@salespoint.in>');
    expect(body.reply_to).toBe('aadarsh@example.com');
    expect(body.to).toEqual(['admin@example.com']);
  });

  it('never uses a team member address as the From header', async () => {
    const calls = stubFetch();

    await sendEmail(config, {
      to: 'admin@example.com',
      subject: 'Meeting',
      text: 'body',
      from: 'aadarsh@example.com',
      fromName: 'Aadarsh Ojha via CRM',
      replyTo: 'aadarsh@example.com',
    });

    const { body } = calls[0];
    expect(body.from).toBe('Aadarsh Ojha via CRM <crm@salespoint.in>');
    expect(String(body.from)).not.toContain('aadarsh@example.com');
  });

  it('omits Reply-To when no team member email is available', async () => {
    const calls = stubFetch();

    await sendEmail(config, {
      to: 'admin@example.com',
      subject: 'Meeting',
      text: 'body',
      fromName: 'Aadarsh Ojha via CRM',
    });

    expect(calls[0].body.reply_to).toBeUndefined();
  });

  it('rejects an invalid Reply-To address', async () => {
    stubFetch();

    await expect(
      sendEmail(config, {
        to: 'admin@example.com',
        subject: 'Meeting',
        text: 'body',
        replyTo: 'not-an-email',
      }),
    ).rejects.toThrow(/Invalid Reply-To/i);
  });
});