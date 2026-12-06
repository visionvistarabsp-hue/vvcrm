import { z } from 'zod';
import { withPublic } from '@/lib/handlers';
import { requestMeta } from '@/lib/api';
import { completeSignupOtp } from '@/lib/auth-otp';
import { setSessionCookie } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const POST = withPublic(async (req) => {
  const body = bodySchema.parse(await req.json().catch(() => ({})));
  const { token, maxAgeSeconds, user } = await completeSignupOtp(
    body.challengeId,
    body.code,
    requestMeta(req),
  );
  await setSessionCookie(token, maxAgeSeconds);
  return { user };
});
