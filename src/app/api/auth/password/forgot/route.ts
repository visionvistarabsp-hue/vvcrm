import { z } from 'zod';
import { withPublic } from '@/lib/handlers';
import { requestMeta } from '@/lib/api';
import { beginPasswordResetOtp } from '@/lib/auth-otp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  email: z.string().trim().min(1, 'Email is required').max(320),
});

export const POST = withPublic(async (req) => {
  const body = bodySchema.parse(await req.json().catch(() => ({})));
  return beginPasswordResetOtp(body.email, requestMeta(req).ip);
});
