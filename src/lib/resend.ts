import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { integrations, users } from './db/schema';
import { getSetting } from './settings';
import { decryptSecret, looksEncrypted } from './secrets';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const RESEND_TEST_FROM = 'onboarding@resend.dev';
const REQUEST_TIMEOUT_MS = 15_000;

export interface ResendConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
}

/**
 * SMTP transport, used where the operator supplies a real mailbox (e.g. Gmail
 * via SMTP_HOST/SMTP_USER/SMTP_APP_PASSWORD). `secure` mirrors the port:
 * 465 speaks implicit TLS, 587 upgrades through STARTTLS.
 */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  appPassword: string;
  fromEmail: string;
  fromName: string;
}

export type EmailConfig = ResendConfig | SmtpConfig;

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Optional HTML body. When present, both transports send a multipart/alternative email. */
  html?: string;
  /**
   * Optional per-message sender address. When set (and valid) it overrides the
   * transport's configured `fromEmail`. Callers must only set this to an address
   * the provider is authorized to send from (e.g. the verified CRM mailbox); an
   * arbitrary user address is never used as the envelope sender.
   */
  from?: string;
  /**
   * Optional per-message display name. Combined with the resolved sender address
   * to form `Display Name <sender@example.com>`, e.g. "Aadarsh Ojha via CRM".
   */
  fromName?: string;
  /**
   * Optional Reply-To. Meeting notifications set this to the authenticated
   * TEAM_LEADER's registered address so replies reach the person who created
   * the meeting without spoofing the From header.
   */
  replyTo?: string;
}

export interface EmailSent {
  id: string | null;
}

export function isSmtpConfig(config: EmailConfig): config is SmtpConfig {
  return 'host' in config && 'appPassword' in config && 'secure' in config;
}

export function defaultFromEmail(): string {
  return process.env.EMAIL_FROM?.trim() || RESEND_TEST_FROM;
}

export function defaultFromName(): string {
  return process.env.EMAIL_FROM_NAME?.trim() || 'CRM';
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

/**
 * List the environment variables that are still unset for an SMTP or Resend
 * transport. Used to turn "no email transport" into an actionable error rather
 * than a silent skip. Never returns values, only variable names.
 */
export function missingEmailEnvVars(): string[] {
  const smtpMissing: string[] = [];
  if (!process.env.SMTP_HOST?.trim()) smtpMissing.push('SMTP_HOST');
  if (!process.env.SMTP_PORT?.trim()) smtpMissing.push('SMTP_PORT');
  if (!process.env.SMTP_USER?.trim()) smtpMissing.push('SMTP_USER');
  if (!process.env.SMTP_APP_PASSWORD?.trim()) smtpMissing.push('SMTP_APP_PASSWORD');
  // A complete SMTP env config needs no Resend key, so don't report one.
  if (smtpMissing.length === 0) return [];
  const missing = [...smtpMissing];
  if (!process.env.RESEND_API_KEY?.trim()) missing.push('RESEND_API_KEY');
  return missing;
}

function fromHeader(config: { fromEmail: string; fromName: string }): string {
  return config.fromName ? `${config.fromName} <${config.fromEmail}>` : config.fromEmail;
}

function lookupSender() {
  return Promise.all([
    getSetting<string>('email.from_email', ''),
    getSetting<string>('email.from_name', ''),
  ]);
}

/**
 * Resolve the active ADMIN's email address from the database.
 *
 * The CRM enforces exactly one ADMIN, so this is the mailbox that both sends
 * and receives meeting notification email. Returns null when no active ADMIN
 * row exists or the stored address is not a usable email, so callers can fall
 * back to the configured sender instead of crashing.
 */
export async function resolveAdminSenderEmail(): Promise<string | null> {
  try {
    const row = await db.query.users.findFirst({
      where: and(eq(users.role, 'ADMIN'), eq(users.isActive, true)),
      columns: { email: true },
    });
    const email = row?.email?.trim() ?? '';
    return isValidEmail(email) ? email : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the sender for an outgoing message: a per-message override wins, then
 * the transport's configured address. Invalid overrides are ignored so a bad
 * value can never turn a deliverable email into a hard failure.
 */
function resolveFrom(config: { fromEmail: string; fromName: string }, override?: string): string {
  const candidate = override?.trim();
  if (candidate && isValidEmail(candidate)) return candidate;
  return config.fromEmail;
}

/**
 * Resolve the active SMTP credentials. An enabled integration row wins so an
 * admin can rotate the app password from the UI; `SMTP_HOST` / `SMTP_USER` /
 * `SMTP_APP_PASSWORD` are the fallback for env-only deployments. Returns null
 * when no usable credential exists, so callers can degrade instead of crashing.
 */
export async function resolveSmtpConfig(): Promise<SmtpConfig | null> {
  let row: typeof integrations.$inferSelect | undefined;
  try {
    row = await db.query.integrations.findFirst({ where: eq(integrations.provider, 'smtp') });
  } catch {
    row = undefined;
  }

  const config = (row?.config ?? {}) as Record<string, unknown>;
  const read = (key: string, envKey: string): string | null => {
    const stored = typeof config[key] === 'string' ? (config[key] as string).trim() : '';
    return stored || process.env[envKey]?.trim() || null;
  };

  const host = read('host', 'SMTP_HOST');
  const user = read('user', 'SMTP_USER');
  if (!host || !user) return null;

  let appPassword: string | null = null;
  const stored = typeof config.appPassword === 'string' ? config.appPassword : null;
  if (stored && looksEncrypted(stored)) {
    try {
      appPassword = decryptSecret(stored);
    } catch {
      appPassword = null;
    }
  }
  if (!appPassword) appPassword = process.env.SMTP_APP_PASSWORD?.trim() || null;
  if (!appPassword) return null;

  const rawPort = read('port', 'SMTP_PORT') || '465';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  const [dbFromEmail, dbFromName] = await lookupSender();
  // The active ADMIN's mailbox is both the sender and the recipient for
  // notification mail. Gmail SMTP only relays as the authenticated account (or
  // a verified alias), so the ADMIN address wins over the instance setting and
  // the EMAIL_FROM fallback. `user` (SMTP_USER) is the last resort because for
  // Gmail it is the account address itself.
  const adminEmail = await resolveAdminSenderEmail();
  const fromEmail = adminEmail || dbFromEmail.trim() || user;

  return {
    host,
    port,
    secure: port === 465,
    user,
    appPassword,
    fromEmail,
    fromName: dbFromName.trim() || defaultFromName(),
  };
}

/**
 * Resolve the best available email transport. SMTP wins when configured (the
 * dedicated mailbox is the primary channel); Resend is the fallback so a
 * tenant that only has an API key still gets its notifications.
 */
export async function resolveEmailConfig(): Promise<EmailConfig | null> {
  const smtp = await resolveSmtpConfig();
  if (smtp) return smtp;
  return resolveResendConfig();
}

/**
 * Whether the configured provider authorizes an arbitrary per-user From address.
 *
 * Gmail/SMTP relays only as the authenticated mailbox (or a verified alias) and
 * Resend only sends from addresses on a verified domain. Neither authorizes an
 * arbitrary TEAM_LEADER address, so meeting notifications keep the verified CRM
 * sender and carry the TEAM_LEADER identity in the display name, Reply-To and
 * body. Callers must not treat a user-supplied address as the envelope sender.
 */
export function providerAllowsPerUserSender(_config: EmailConfig): boolean {
  return false;
}

/**
 * Build the RFC-5322 `From` display name for a CRM notification sent by a
 * specific team member: `"<name> via CRM"`. Falls back to the plain CRM name
 * when the team member has no name on file.
 */
export function senderDisplayName(teamMemberName: string | null | undefined): string {
  const name = teamMemberName?.trim();
  return name ? `${name} via CRM` : defaultFromName();
}

/**
 * Resolve the active Resend credentials. An enabled integration row wins so an
 * admin can rotate the key from the UI; `RESEND_API_KEY` is the fallback for
 * deployments that configure the provider purely through the environment.
 * Returns null when no usable credential exists, so callers can degrade instead
 * of crashing.
 */
export async function resolveResendConfig(): Promise<ResendConfig | null> {
  let row: typeof integrations.$inferSelect | undefined;
  try {
    row = await db.query.integrations.findFirst({ where: eq(integrations.provider, 'resend') });
  } catch {
    row = undefined;
  }

  // Instance-level overrides saved from the Settings UI beat both the
  // integration row and the env defaults, so an admin can change the sender
  // address without touching code or redeploying.
  const [dbFromEmail, dbFromName] = await lookupSender();
  const resolveFrom = (config?: Record<string, unknown>): string => {
    const fromRow =
      config && typeof config.fromEmail === 'string' && config.fromEmail.trim()
        ? config.fromEmail.trim()
        : null;
    return fromRow || dbFromEmail.trim() || defaultFromEmail();
  };
  const resolveName = (config?: Record<string, unknown>): string => {
    const fromRow =
      config && typeof config.fromName === 'string' && config.fromName.trim()
        ? config.fromName.trim()
        : null;
    return fromRow || dbFromName.trim() || defaultFromName();
  };

  if (row?.isActive) {
    const config = (row.config ?? {}) as Record<string, unknown>;
    const stored = typeof config.apiKey === 'string' ? config.apiKey : null;
    if (stored && looksEncrypted(stored)) {
      let apiKey: string | null = null;
      try {
        apiKey = decryptSecret(stored);
      } catch {
        apiKey = null;
      }
      if (apiKey) {
        return { apiKey, fromEmail: resolveFrom(config), fromName: resolveName(config) };
      }
    }
  }

  const envKey = process.env.RESEND_API_KEY?.trim();
  if (!envKey) return null;
  return { apiKey: envKey, fromEmail: resolveFrom(), fromName: resolveName() };
}

/**
 * Send a transactional email over whichever transport the config describes.
 * Throws on failure so the queue's retry wrapper can back off and try again.
 */
export async function sendEmail(config: EmailConfig, message: EmailMessage): Promise<EmailSent> {
  const to = message.to.trim();
  if (!isValidEmail(to)) {
    throw new Error(`Refusing to send email to an invalid address: ${to || '(empty)'}`);
  }
  if (message.from && !isValidEmail(message.from)) {
    throw new Error(`Refusing to send email from an invalid address: ${message.from}`);
  }
  if (message.replyTo && !isValidEmail(message.replyTo)) {
    throw new Error(`Refusing to set an invalid Reply-To address: ${message.replyTo}`);
  }
  // Never spoof the envelope sender: a per-message `from` override is honoured
  // only when the provider is explicitly authorized to send as that address.
  // Otherwise the transport's verified sender is used and the caller's identity
  // travels in the display name and Reply-To.
  const safeMessage = providerAllowsPerUserSender(config) ? message : { ...message, from: undefined };
  if (isSmtpConfig(config)) return sendEmailViaSmtp(config, safeMessage);
  return sendViaResend(config, safeMessage);
}

async function sendViaResend(config: ResendConfig, message: EmailMessage): Promise<EmailSent> {
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      // The envelope sender is always the verified CRM address; the per-message
      // display name carries the TEAM_LEADER identity instead of spoofing From.
      from: fromHeader({
        fromEmail: resolveFrom(config, message.from),
        fromName: message.fromName?.trim() || config.fromName,
      }),
      to: [message.to],
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Resend request failed with status ${response.status}: ${raw.slice(0, 300)}`);
  }

  let id: string | null = null;
  try {
    id = (JSON.parse(raw) as { id?: string | null }).id ?? null;
  } catch {
    id = null;
  }
  return { id };
}

/** Shared transports are reused so a burst of reminder emails does not pay a TCP+TLS handshake per send. */
const smtpTransports = new Map<string, Transporter>();

function transportFor(config: SmtpConfig): Transporter {
  const key = `${config.host}:${config.port}:${config.user}`;
  let transport = smtpTransports.get(key);
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.appPassword },
      connectionTimeout: REQUEST_TIMEOUT_MS,
      greetingTimeout: REQUEST_TIMEOUT_MS,
      socketTimeout: REQUEST_TIMEOUT_MS,
    });
    smtpTransports.set(key, transport);
  }
  return transport;
}

export async function sendEmailViaSmtp(config: SmtpConfig, message: EmailMessage): Promise<EmailSent> {
  const fromEmail = resolveFrom(config, message.from);
  if (!fromEmail || !isValidEmail(fromEmail)) {
    throw new Error(`Refusing to send SMTP email from an invalid sender: ${fromEmail || '(empty)'}`);
  }
  const transport = transportFor(config);
  const info = await transport.sendMail({
    from: fromHeader({
      fromEmail,
      fromName: message.fromName?.trim() || config.fromName,
    }),
    to: message.to,
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
  });
  return { id: info.messageId ?? null };
}