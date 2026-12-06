import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { ApiError, requirePermission, requireUserInScope } from '@/lib/api';
import { withApi } from '@/lib/handlers';
import { db } from '@/lib/db';
import { customers, leads } from '@/lib/db/schema';
import { canAccessLead } from '@/lib/services/leads';
import { enqueueJobOnceDetailed } from '@/lib/queue';
import { resolveUserWhatsAppConfig, toE164 } from '@/lib/whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const sendSchema = z.object({
  leadId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(1024),
  requestKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
}).strict().refine(
  (value) => Boolean(value.leadId) !== Boolean(value.customerId),
  { message: 'Provide exactly one leadId or customerId.' },
);

export const POST = withApi(async (actor, req) => {
  const input = sendSchema.parse(await req.json());
  let leadId: string | undefined;
  let recipientNumber: string | null = null;

  if (input.leadId) {
    requirePermission(actor.user, 'leads.update');
    if (!(await canAccessLead(actor, input.leadId))) throw new ApiError(404, 'Lead not found');
    const lead = await db.query.leads.findFirst({
      where: eq(leads.id, input.leadId),
      columns: { id: true, phone: true, whatsapp: true },
    });
    if (!lead) throw new ApiError(404, 'Lead not found');
    leadId = lead.id;
    recipientNumber = [lead.whatsapp, lead.phone].map((value) => value?.trim()).find((value) => value && toE164(value)) ?? null;
  } else if (input.customerId) {
    requirePermission(actor.user, 'customers.update');
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, input.customerId),
      columns: { id: true, ownerId: true, phone: true, whatsapp: true, leadId: true },
    });
    if (!customer) throw new ApiError(404, 'Customer not found');
    await requireUserInScope(actor.user, customer.ownerId, 'Customer');
    if (customer.leadId && !(await canAccessLead(actor, customer.leadId))) {
      throw new ApiError(404, 'Customer not found');
    }
    leadId = customer.leadId ?? undefined;
    recipientNumber = [customer.whatsapp, customer.phone].map((value) => value?.trim()).find((value) => value && toE164(value)) ?? null;
  }

  const to = recipientNumber ? toE164(recipientNumber) : null;
  if (!to) throw new ApiError(422, 'This contact does not have a valid WhatsApp number.', 'VALIDATION');

  let config;
  try {
    config = await resolveUserWhatsAppConfig(actor.user.id);
  } catch (error) {
    console.error('[whatsapp] could not decrypt personal configuration', error);
    throw new ApiError(503, 'Your saved WhatsApp credentials cannot be read. Re-enter your access token.', 'CONFIG');
  }
  if (!config) {
    throw new ApiError(422, 'Configure your WhatsApp Business account in My WhatsApp before sending.', 'CONFIG');
  }

  const outcome = await enqueueJobOnceDetailed(
    'WHATSAPP',
    {
      to,
      bodyParams: [input.message],
      leadId,
      userId: actor.user.id,
      senderUserId: actor.user.id,
    },
    {
      digestKey: `whatsapp-user-send:${actor.user.id}:${input.requestKey}`,
      priority: 2,
      maxAttempts: 3,
    },
  );
  if (outcome.status === 'failed') {
    console.error('[whatsapp] failed to queue personal send', outcome.error);
    throw new ApiError(503, 'Could not queue the WhatsApp message. Please try again.', 'QUEUE');
  }

  return { ok: true, status: 'QUEUED', duplicate: outcome.status === 'duplicate' };
});
