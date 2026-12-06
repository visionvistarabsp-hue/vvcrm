import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * EMAIL job handler contract.
 *
 * A queued EMAIL job must forward an optional `html` body to the transport so
 * meeting/lead notifications render as branded multipart emails instead of
 * plain text only. These tests pin that the handler:
 *  - passes `html` through to `sendEmail`,
 *  - still works when only `text` is present,
 *  - records a SENT log row on success and FAILED on failure.
 */
const h = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  resolveEmailConfig: vi.fn(),
  missingEmailEnvVars: vi.fn(() => [] as string[]),
  logOutboundMessage: vi.fn(async () => {}),
  emailJob: null as Record<string, unknown> | null,
  selectCalls: 0,
}));

vi.mock('@/lib/resend', () => ({
  resolveEmailConfig: h.resolveEmailConfig,
  sendEmail: h.sendEmail,
  missingEmailEnvVars: h.missingEmailEnvVars,
  isValidEmail: (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim()),
}));

vi.mock('@/lib/messageLog', () => ({
  logOutboundMessage: h.logOutboundMessage,
}));

vi.mock('@/lib/db', () => {
  const updateChain = () => {
    const c: any = {
      set() {
        return c;
      },
      where() {
        return c;
      },
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(resolve(undefined));
      },
    };
    return c;
  };
  return {
    db: {
      select: () => {
        h.selectCalls += 1;
        const rows = h.emailJob ? [h.emailJob] : [];
        const c: any = {
          from() {
            return c;
          },
          where() {
            return c;
          },
          orderBy() {
            return c;
          },
          limit() {
            return c;
          },
          then(resolve: (v: unknown) => unknown) {
            return Promise.resolve(resolve(rows));
          },
        };
        return c;
      },
      update: () => updateChain(),
    },
  };
});

const { processDueJobs } = await import('@/lib/queue');
const { registerEmailHandler } = await import('@/lib/reminders');

function makeEmailJob(payload: Record<string, unknown>) {
  return {
    id: 'job-1',
    type: 'EMAIL',
    payload,
    status: 'PENDING',
    attempts: 0,
    maxAttempts: 3,
    priority: 2,
    runAt: new Date(0),
    createdAt: new Date(0),
    updatedAt: new Date(0),
    digestKey: null,
    lastError: null,
    processedAt: null,
  };
}

beforeEach(() => {
  h.sendEmail.mockReset();
  h.resolveEmailConfig.mockReset();
  h.missingEmailEnvVars.mockReset();
  h.missingEmailEnvVars.mockReturnValue([]);
  h.logOutboundMessage.mockClear();
  h.emailJob = null;
  h.selectCalls = 0;
  h.resolveEmailConfig.mockResolvedValue({
    apiKey: 'test-key',
    fromEmail: 'from@example.com',
    fromName: 'CRM',
  });
  h.sendEmail.mockResolvedValue({ id: 'resend-id' });
});

describe('EMAIL job handler', () => {
  it('passes html through to sendEmail when present', async () => {
    await registerEmailHandler();
    h.emailJob = makeEmailJob({
      to: 'admin@example.com',
      subject: 'Meeting scheduled',
      text: 'Plain text fallback',
      html: '<p>HTML body</p>',
      leadId: 'lead-1',
      userId: 'tl-1',
    });

    await expect(processDueJobs()).resolves.toBe(1);

    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    const [, message] = h.sendEmail.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(message).toMatchObject({
      to: 'admin@example.com',
      subject: 'Meeting scheduled',
      text: 'Plain text fallback',
      html: '<p>HTML body</p>',
    });
    expect(h.logOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'EMAIL', status: 'SENT', recipient: 'admin@example.com' }),
    );
  });

  it('sends text-only when no html is supplied', async () => {
    await registerEmailHandler();
    h.emailJob = makeEmailJob({
      to: 'agent@example.com',
      subject: 'Digest',
      text: 'Plain text only',
    });

    await expect(processDueJobs()).resolves.toBe(1);

    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    const [, message] = h.sendEmail.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(message.text).toBe('Plain text only');
    expect(message.html).toBeUndefined();
  });

  it('records a FAILED log row and rethrows when sendEmail rejects', async () => {
    await registerEmailHandler();
    h.sendEmail.mockRejectedValue(new Error('smtp timeout'));
    h.emailJob = makeEmailJob({
      to: 'admin@example.com',
      subject: 'Meeting scheduled',
      text: 'fallback',
      html: '<p>html</p>',
    });

    await expect(processDueJobs()).resolves.toBe(0);

    expect(h.logOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'EMAIL', status: 'FAILED', error: 'smtp timeout' }),
    );
  });

  it('forwards a per-message from address so sender can equal recipient', async () => {
    await registerEmailHandler();
    h.emailJob = makeEmailJob({
      to: 'admin@example.com',
      from: 'admin@example.com',
      subject: 'Meeting scheduled',
      text: 'fallback',
    });

    await expect(processDueJobs()).resolves.toBe(1);

    const [, message] = h.sendEmail.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(message.from).toBe('admin@example.com');
    expect(message.to).toBe('admin@example.com');
  });

  it('fails with an actionable error and a FAILED log row when no transport is configured', async () => {
    await registerEmailHandler();
    h.resolveEmailConfig.mockResolvedValue(null);
    h.missingEmailEnvVars.mockReturnValue(['SMTP_HOST', 'SMTP_APP_PASSWORD']);
    h.emailJob = makeEmailJob({
      to: 'admin@example.com',
      from: 'admin@example.com',
      subject: 'Meeting scheduled',
      text: 'fallback',
    });

    // The job is requeued PENDING (attempts remain), not marked DONE.
    await expect(processDueJobs()).resolves.toBe(0);

    expect(h.sendEmail).not.toHaveBeenCalled();
    const [failed] = h.logOutboundMessage.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(failed).toMatchObject({ channel: 'EMAIL', status: 'FAILED' });
    expect(String(failed.error)).toContain('Email transport is not configured');
    expect(String(failed.error)).toContain('SMTP_HOST, SMTP_APP_PASSWORD');
    expect(String(failed.error)).toContain('smtp.gmail.com');
  });
});