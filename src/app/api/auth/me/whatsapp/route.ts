import { eq } from 'drizzle-orm';
import { ApiError, readJson } from '@/lib/api';
import { withApi } from '@/lib/handlers';
import { db } from '@/lib/db';
import { userWhatsAppConfigs } from '@/lib/db/schema';
import { decryptSecret, encryptSecret, isSecretEncryptionConfigured, looksEncrypted, maskSecret } from '@/lib/secrets';
import { toE164 } from '@/lib/whatsapp';
import { writeAudit } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function optionalString(body: Record<string, unknown>, key: string, label: string, maxLength: number): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new ApiError(422, `${label} must be a string`, 'VALIDATION');
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw new ApiError(422, `${label} is too long`, 'VALIDATION');
  return trimmed;
}

function tokenMask(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!looksEncrypted(stored)) return 'stored (not encrypted)';
  try {
    return maskSecret(decryptSecret(stored));
  } catch {
    return 'unreadable';
  }
}

export const GET = withApi(async (actor) => {
  const row = await db.query.userWhatsAppConfigs.findFirst({
    where: eq(userWhatsAppConfigs.userId, actor.user.id),
  });
  const accessTokenMask = tokenMask(row?.accessToken);
  return {
    encryptionConfigured: isSecretEncryptionConfigured(),
    configured: Boolean(row?.isActive && row.phoneNumberId && accessTokenMask && accessTokenMask !== 'unreadable' && accessTokenMask !== 'stored (not encrypted)'),
    accessTokenMask,
    phoneNumberId: row?.phoneNumberId ?? '',
    fromPhone: row?.fromPhone ?? '',
    templateName: row?.templateName ?? 'lead_alert',
    templateLanguage: row?.templateLanguage ?? 'en',
  };
});

export const PUT = withApi(async (actor, req) => {
  if (!isSecretEncryptionConfigured()) {
    throw new ApiError(503, 'Secret storage is not configured. Set SETTINGS_ENCRYPTION_KEY first.', 'CONFIG');
  }

  const body = await readJson<Record<string, unknown>>(req);
  const existing = await db.query.userWhatsAppConfigs.findFirst({
    where: eq(userWhatsAppConfigs.userId, actor.user.id),
  });
  const rawToken = optionalString(body, 'accessToken', 'Access token', 8192);
  const accessToken = rawToken ? encryptSecret(rawToken) : existing?.accessToken;
  if (!accessToken || !looksEncrypted(accessToken)) {
    throw new ApiError(422, 'A WhatsApp Business access token is required the first time you save.', 'VALIDATION');
  }

  const phoneNumberId = optionalString(body, 'phoneNumberId', 'Phone number ID', 32) ?? existing?.phoneNumberId ?? '';
  if (!/^\d{6,32}$/.test(phoneNumberId)) {
    throw new ApiError(422, 'Phone number ID must contain 6 to 32 digits.', 'VALIDATION');
  }

  const fromPhone = optionalString(body, 'fromPhone', 'Business phone', 32) ?? existing?.fromPhone ?? '';
  const normalizedPhone = fromPhone ? toE164(fromPhone) : '';
  if (fromPhone && !normalizedPhone) {
    throw new ApiError(422, 'Business phone must be a valid phone number.', 'VALIDATION');
  }

  const templateName = optionalString(body, 'templateName', 'Template name', 512) ?? existing?.templateName ?? 'lead_alert';
  if (!/^[a-z0-9_]+$/.test(templateName)) {
    throw new ApiError(422, 'Template name may contain lowercase letters, numbers, and underscores only.', 'VALIDATION');
  }

  const templateLanguage = optionalString(body, 'templateLanguage', 'Template language', 16) ?? existing?.templateLanguage ?? 'en';
  if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(templateLanguage)) {
    throw new ApiError(422, 'Template language must look like en or en_US.', 'VALIDATION');
  }

  const values = {
    accessToken,
    phoneNumberId,
    fromPhone: normalizedPhone ?? '',
    templateName,
    templateLanguage,
    isActive: true,
    updatedAt: new Date(),
  };
  await db
    .insert(userWhatsAppConfigs)
    .values({ userId: actor.user.id, ...values })
    .onConflictDoUpdate({ target: userWhatsAppConfigs.userId, set: values });

  await writeAudit({
    actor,
    action: 'UPDATE',
    entity: 'user_whatsapp_config',
    entityId: actor.user.id,
    newValue: { configured: true, phoneNumberId, fromPhone: normalizedPhone ?? '', templateName, templateLanguage },
  });
  return { ok: true, configured: true };
});

export const DELETE = withApi(async (actor) => {
  const existing = await db.query.userWhatsAppConfigs.findFirst({
    where: eq(userWhatsAppConfigs.userId, actor.user.id),
    columns: { userId: true },
  });
  if (!existing) return { ok: true, removed: false };

  await db.delete(userWhatsAppConfigs).where(eq(userWhatsAppConfigs.userId, actor.user.id));
  await writeAudit({
    actor,
    action: 'DELETE',
    entity: 'user_whatsapp_config',
    entityId: actor.user.id,
    oldValue: { configured: true },
  });
  return { ok: true, removed: true };
});
