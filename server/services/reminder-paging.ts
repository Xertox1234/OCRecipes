// server/services/reminder-paging.ts
// Paging and bounded-concurrency helpers shared by the notification scheduler
// and the weekly-report runner.
import pLimit from "p-limit";
import { storage } from "../storage";

/**
 * Max number of per-user reminder tasks processed concurrently. Bounds DB
 * round-trips so a 500-user page runs in ~50 rounds of 10 rather than 500
 * serial awaits, without unbounded `Promise.all` overwhelming the connection
 * pool. Idempotency is enforced by the `pending_reminders_user_type_day_idx`
 * unique index (createPendingReminder uses onConflictDoNothing), so parallel
 * execution cannot create duplicate reminders.
 */
const REMINDER_CONCURRENCY = 10;

/**
 * Run `task` for each item with at most `REMINDER_CONCURRENCY` in flight.
 * Each task is awaited via Promise.all; callers must keep their own try/catch
 * inside `task` so one user's failure never rejects the whole batch.
 */
export async function runBounded<T>(
  items: readonly T[],
  task: (item: T) => Promise<void>,
): Promise<void> {
  const limit = pLimit(REMINDER_CONCURRENCY);
  await Promise.all(items.map((item) => limit(() => task(item))));
}

/**
 * Iterate all user IDs in cursor-based pages (500 at a time) and invoke
 * `processPage` with each full page. Keeps the scheduler's heap footprint
 * bounded regardless of user count by never loading all IDs at once.
 *
 * Throws on any page fetch failure; callers should catch and return.
 */
export async function forEachUserPaged(
  processPage: (userIds: string[]) => Promise<void>,
): Promise<void> {
  const PAGE_SIZE = 500;
  let cursor: string | null = null;

  while (true) {
    const page = await storage.getUserIdPage(cursor, PAGE_SIZE);
    if (page.length === 0) break;

    await processPage(page);

    cursor = page[page.length - 1];
    if (page.length < PAGE_SIZE) break;
  }
}
