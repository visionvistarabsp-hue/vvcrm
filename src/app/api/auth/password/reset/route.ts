import { z } from 'zod';
import { withPublic } from '@/lib/handlers';
import { completePasswordResetOtp } from '@/lib/auth-otp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  password: z.string().min(1, 'Password is required').max(200),
});

export const POST = withPublic(async (req) => {
  const body = bodySchema.parse(await req.json().catch(() => ({})));
  await completePasswordResetOtp(body.challengeId, body.code, body.password);
  return { success: true };
});
