import { env } from '../config/env';
import { runDocumentRetentionAllShops } from '../services/retention.service';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export function startRetentionScheduler(): NodeJS.Timeout | null {
  if (env.NODE_ENV === 'test' || !env.DATABASE_URL) {
    return null;
  }

  const timer = setInterval(async () => {
    try {
      const results = await runDocumentRetentionAllShops();
      const deletedTotal = results.reduce((sum, r) => sum + r.deleted, 0);
      if (deletedTotal > 0) {
        console.log(`[RetentionScheduler] Deleted ${deletedTotal} expired document(s).`);
      }
    } catch (err) {
      console.error('[RetentionScheduler] Cleanup run failed:', err);
    }
  }, SIX_HOURS_MS);

  timer.unref();
  return timer;
}
