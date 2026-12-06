import { registerReminderHandler } from './notifications';
import { registerEmailHandler } from './reminders';
import { registerWhatsAppHandler } from './whatsapp';
import { registerIntegrationSyncHandler } from './services/incomingLeadSync';
import { registerExternalErpJobHandler } from './services/externalErp';

let registered = false;
let registering: Promise<void> | null = null;

/**
 * Register every background-job handler exactly once per process.
 *
 * Handlers live in a module-level map inside `queue.ts`. In the previous
 * design only `/api/internal/process-queue` called the individual registration
 * functions, so the opportunistic drain in `enqueueJob` and any other web
 * process left EMAIL / REMINDER / WHATSAPP jobs PENDING forever. This helper
 * makes registration idempotent and safe to call from both the cron route and
 * the main Next.js server (via `processDueJobs`).
 *
 * Each registration function checks whether its job type already has a handler
 * before overwriting, so a test that registers its own mock handler is not
 * clobbered by the real one.
 */
export async function ensureJobHandlers(): Promise<void> {
  // Skip during tests: test files register their own mock handlers and assert
  // on exact call counts; registering the real handlers here would overwrite
  // or add unexpected handlers.
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
  if (registered) return;
  if (registering) return registering;
  registering = (async () => {
    await registerReminderHandler();
    await registerEmailHandler();
    await registerWhatsAppHandler();
    registerIntegrationSyncHandler();
    registerExternalErpJobHandler();
    registered = true;
  })();
  try {
    await registering;
  } finally {
    registering = null;
  }
}