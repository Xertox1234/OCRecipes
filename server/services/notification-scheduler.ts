/**
 * Server-driven reminder scheduler.
 *
 * Every hour, commitment reminders go to the users whose own clock is at
 * COMMITMENT_LOCAL_HOUR: one push per user, for their active commitment
 * entries whose followUpDate is today or earlier.
 *
 * After a delivered push the entries are set to "completed", so they are not
 * picked up again.
 *
 * Graceful degradation: if EXPO_ACCESS_TOKEN is not set, or the user has no
 * registered push tokens, the push fails (notify() returns pushDelivered:
 * false) and the entries are NOT completed — the in-app indicator and local
 * notification fallback (useNotebookNotifications) continue to serve the
 * reminder, and the next day's run tries again.
 *
 * Usage: call startNotificationScheduler() once at server startup.
 */
import cron from "node-cron";
import { logger, toError } from "../lib/logger";
import { reportError } from "../lib/error-reporter";
import { storage } from "../storage";
import { civilHourInTz, parseTimezone } from "../lib/civil-date";
import { notify } from "./notifications/notify";
import { forEachUserPaged, runBounded } from "./reminder-paging";
import { runWeeklyReports } from "./weekly-report/run";
import {
  nudgeAboutExpiringPantry,
  PANTRY_EXPIRY_LOCAL_HOUR,
} from "./proactive-coach/pantry-expiry";
import type { ReminderMutes } from "@shared/types/reminders";

function isMuted(
  mutes: ReminderMutes | null | undefined,
  type: keyof ReminderMutes,
): boolean {
  return !!mutes?.[type];
}

const DUE_COMMITMENT_PAGE_SIZE = 500;

/**
 * Fire the reminder batch for all due commitments, page by page. Paging (not
 * one capped fetch) matters: undelivered entries stay "active", so a single
 * oldest-first page could fill up with permanently-undeliverable rows and
 * starve every newer user's reminder. Exported for testing.
 */
export async function sendDueCommitmentReminders(
  opts: LocalHourReminderOptions = {},
): Promise<void> {
  let after: { followUpDate: Date; id: number } | undefined;
  // Users already handled in this run. Their entries on a later page stay
  // active for the next day: this run's push did not count them.
  const handled = new Set<string>();
  while (true) {
    let entries;
    try {
      entries = await storage.getDueCommitmentsAllUsers(
        DUE_COMMITMENT_PAGE_SIZE,
        after,
      );
    } catch (err) {
      logger.error(
        { err },
        "notification-scheduler: failed to fetch due commitments",
      );
      return;
    }
    if (entries.length === 0) return;

    await sendCommitmentReminderPage(entries, opts, handled);

    const last = entries[entries.length - 1];
    if (entries.length < DUE_COMMITMENT_PAGE_SIZE || !last.followUpDate) {
      return;
    }
    after = { followUpDate: last.followUpDate, id: last.id };
  }
}

type DueCommitment = Awaited<
  ReturnType<typeof storage.getDueCommitmentsAllUsers>
>[number];

async function sendCommitmentReminderPage(
  entries: DueCommitment[],
  opts: LocalHourReminderOptions,
  handled: Set<string>,
): Promise<void> {
  const byUser = new Map<string, DueCommitment[]>();
  for (const entry of entries) {
    const own = byUser.get(entry.userId);
    if (own) own.push(entry);
    else byUser.set(entry.userId, [entry]);
  }

  let userIds: string[];
  let mutes: Map<string, ReminderMutes | null>;
  try {
    const all = [...byUser.keys()];
    const tzMap = await storage.getUserTimezones(all);
    userIds = filterByLocalHour(
      all,
      tzMap,
      opts.now ?? new Date(),
      opts.localHour,
    );
    if (userIds.length === 0) return;
    mutes = await storage.getReminderMutes(userIds);
  } catch (err) {
    logger.error(
      { err },
      "notification-scheduler: failed to batch-fetch users for commitment page",
    );
    return;
  }

  logger.info(
    { users: userIds.length },
    "notification-scheduler: sending commitment reminders",
  );

  await runBounded(userIds, async (userId) => {
    try {
      if (isMuted(mutes.get(userId), "commitment")) return;
      if (handled.has(userId)) return;

      // Re-read: the user may have removed a note, or paused Coach's notes,
      // since the page was fetched.
      const fetched = byUser.get(userId) ?? [];
      const live = new Set(
        (
          await storage.getNotebookEntriesByIds(
            fetched.map((e) => e.id),
            userId,
          )
        )
          .filter((e) => e.status === "active")
          .map((e) => e.id),
      );
      const due = fetched.filter((e) => live.has(e.id));
      if (due.length === 0) return;
      handled.add(userId);
      if (!(await pushCommitments(userId, due))) return;

      // Only while still active: the user may have removed one while the
      // push was on its way.
      for (const entry of due) {
        await storage.updateNotebookEntryStatus(
          entry.id,
          userId,
          "completed",
          "active",
        );
      }
    } catch (err) {
      logger.error(
        { err, userId },
        "notification-scheduler: failed to process commitments for user",
      );
    }
  });
}

/** One push for all of a user's due commitments, led by one it may name. */
async function pushCommitments(
  userId: string,
  due: DueCommitment[],
): Promise<boolean> {
  // Certainty rule (visible memory, 2026-11-08): name the commitment only
  // when the user confirmed it and it has a label in their words.
  const named = due.find((e) => e.confirmedAt && e.label);
  const lead = named ?? due[0];
  const more = due.length - 1;
  const body = named?.label
    ? // No singular verb before the label: "How's" broke on plural labels.
      `How are you getting on with ${named.label.slice(0, 80)}?${more > 0 ? ` You have ${more} more ${more === 1 ? "check-in" : "check-ins"}.` : ""}`
    : "Coach has a quick check-in for you.";
  const { pushDelivered } = await notify(userId, "commitment", {
    title: "Coach reminder",
    body,
    // `url` is what client/navigation/linking.ts's getInitialURL/subscribe
    // resolve a notification tap through. `entryId` stays alongside it —
    // the same shape client/hooks/useNotebookNotifications.ts already
    // sends — for back-compat with the entryId-only fallback there.
    data: { entryId: lead.id, url: `ocrecipes://notebook-entry/${lead.id}` },
    context: {
      notebookEntryId: lead.id,
      content: lead.content.slice(0, 200),
    },
  });
  return pushDelivered;
}

/**
 * Options for the per-user local-time reminders. With `localHour` set, only
 * users whose wall-clock hour (in their stored IANA tz, NULL/invalid → UTC)
 * equals `localHour` at `now` are processed — the scheduler runs these hourly
 * so each user gets the nudge at their own local time, not the server's.
 * Without `localHour`, every user is processed (manual/test invocation).
 */
export interface LocalHourReminderOptions {
  now?: Date;
  localHour?: number;
}

export { runWeeklyReports };

/** Local hour each per-user reminder is delivered at. */
export const COMMITMENT_LOCAL_HOUR = 9;
export const DAILY_CHECKIN_LOCAL_HOUR = 9;
export const MEAL_LOG_LOCAL_HOUR = 12;

function filterByLocalHour(
  userIds: string[],
  tzMap: Map<string, string | null>,
  now: Date,
  localHour: number | undefined,
): string[] {
  if (localHour === undefined) return userIds;
  return userIds.filter(
    (id) => civilHourInTz(now, parseTimezone(tzMap.get(id))) === localHour,
  );
}

interface LocalHourReminderSpec {
  type: "daily-checkin" | "meal-log";
  /** Tail of the "failed to fetch user IDs for ..." log line. */
  idsFailLabel: string;
  /** Runs for each due, unmuted user; day-bucket with the given timezone. */
  send: (userId: string, now: Date, tz: string) => Promise<void>;
}

/**
 * One per-user reminder sender: page through users, keep those whose local
 * hour is due, skip muted ones, then run `spec.send` with bounded concurrency.
 */
async function sendLocalHourReminders(
  spec: LocalHourReminderSpec,
  opts: LocalHourReminderOptions,
): Promise<void> {
  const now = opts.now ?? new Date();
  const { type } = spec;
  try {
    await forEachUserPaged(async (pageUserIds) => {
      let mutes: Map<string, ReminderMutes | null>;
      let tzMap: Map<string, string | null>;
      let userIds: string[];
      try {
        // Timezones first so the mutes query only covers users who are
        // actually due this hour.
        tzMap = await storage.getUserTimezones(pageUserIds);
        userIds = filterByLocalHour(pageUserIds, tzMap, now, opts.localHour);
        if (userIds.length === 0) return;
        mutes = await storage.getReminderMutes(userIds);
      } catch (err) {
        logger.error(
          { err },
          `notification-scheduler: failed to batch-fetch users for ${type} page`,
        );
        return;
      }

      await runBounded(userIds, async (userId) => {
        try {
          if (isMuted(mutes.get(userId), type)) return;
          // Day-bucket in the user's stored timezone (NULL/invalid → "UTC").
          await spec.send(userId, now, parseTimezone(tzMap.get(userId)));
        } catch (err) {
          logger.error(
            { err, userId },
            `notification-scheduler: failed ${type} reminder for user`,
          );
        }
      });
    });
  } catch (err) {
    logger.error(
      { err },
      `notification-scheduler: failed to fetch user IDs for ${spec.idsFailLabel}`,
    );
  }
}

/** Create a daily check-in pending reminder for each unmuted user. */
export function sendDailyCheckinReminders(
  opts: LocalHourReminderOptions = {},
): Promise<void> {
  return sendLocalHourReminders(
    {
      type: "daily-checkin",
      idsFailLabel: "daily checkin",
      send: async (userId, now, tz) => {
        const summary = await storage.getDailySummary(userId, now, tz);
        await notify(userId, "daily-checkin", {
          context: { calories: Math.round(summary.totalCalories) },
        });
      },
    },
    opts,
  );
}

/** Create a meal-log pending reminder for users who have no logs today. */
export function sendMealLogReminders(
  opts: LocalHourReminderOptions = {},
): Promise<void> {
  return sendLocalHourReminders(
    {
      type: "meal-log",
      idsFailLabel: "meal-log reminders",
      send: async (userId, now, tz) => {
        const logs = await storage.getDailyLogs(userId, now, tz);
        if (logs.length > 0) return;
        await notify(userId, "meal-log", { context: { lastLoggedAt: null } });
      },
    },
    opts,
  );
}

/**
 * Proactive Coach: for each user whose local hour is the target, who has a
 * phone to push to and has not switched the nudge off, tell them what in
 * their pantry expires within a day. The per-user rules (plan, daily cap, the
 * conversation) are in proactive-coach/pantry-expiry.
 */
export async function sendPantryExpiryNudges(
  opts: LocalHourReminderOptions = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  try {
    await forEachUserPaged(async (pageUserIds) => {
      let tzMap: Map<string, string | null>;
      let userIds: string[];
      try {
        tzMap = await storage.getUserTimezones(pageUserIds);
        const due = filterByLocalHour(pageUserIds, tzMap, now, opts.localHour);
        if (due.length === 0) return;
        const withPhone = new Set(
          (await storage.getPushTokensForUsers(due)).map((t) => t.userId),
        );
        userIds = due.filter((id) => withPhone.has(id));
      } catch (err) {
        logger.error(
          { err },
          "notification-scheduler: failed to batch-fetch users for pantry-expiry page",
        );
        return;
      }

      await runBounded(userIds, async (userId) => {
        try {
          const profile = await storage.getUserProfile(userId);
          if (isMuted(profile?.reminderMutes, "pantry-expiring")) return;
          await nudgeAboutExpiringPantry(
            userId,
            now,
            parseTimezone(tzMap.get(userId)),
          );
        } catch (err) {
          logger.error(
            { err, userId },
            "notification-scheduler: failed pantry-expiry nudge for user",
          );
        }
      });
    });
  } catch (err) {
    logger.error(
      { err },
      "notification-scheduler: failed to fetch user IDs for pantry-expiry nudges",
    );
  }
}

/**
 * Run slot for a cron tick: the nearest UTC hour boundary, e.g. "2026-11-01T09".
 * The job fires on the hour. node-cron itself never fires early, only on time
 * or late (up to MISSED_EXECUTION_TOLERANCE_MS), but instances' clocks differ:
 * one whose clock runs slightly behind reads 08:59:59.9 at its own tick.
 * Rounding gives both instances the SAME slot — truncating would split them
 * across two slots and both would run. A run more than 30 minutes late would
 * round to the next hour, so the tolerance must stay well under that.
 * Exported for testing.
 */
export function schedulerRunSlot(now: Date): string {
  const HOUR_MS = 3_600_000;
  return new Date(Math.round(now.getTime() / HOUR_MS) * HOUR_MS)
    .toISOString()
    .slice(0, 13);
}

/**
 * Run `job` only if this instance wins the durable (jobName, slot) claim, so a
 * tick that fires on several server instances sends once. `now` is taken once
 * and handed to the job. A failed claim (DB unreachable) skips the run — failing
 * open would reintroduce the double send, and the senders need the DB anyway.
 * The claim is consumed even if the run then crashes; commitments stay "active"
 * and are picked up by the next day's run.
 */
async function runIfClaimed(
  jobName: string,
  job: (now: Date) => Promise<unknown>,
): Promise<void> {
  const now = new Date();
  let claimed: boolean;
  try {
    claimed = await storage.claimSchedulerRun(jobName, schedulerRunSlot(now));
  } catch (err) {
    logger.error(
      { err: toError(err), jobName },
      "notification-scheduler: failed to claim run, skipping",
    );
    reportError(err, `notification-scheduler: claim ${jobName}`);
    return;
  }
  if (!claimed) {
    logger.info(
      { jobName },
      "notification-scheduler: run already claimed by another instance, skipping",
    );
    return;
  }
  await job(now);
}

let localHourTask: ReturnType<typeof cron.schedule> | null = null;

/**
 * How late a tick may wake and still run. node-cron's default is 1 second:
 * past it the tick is dropped, with no catch-up. Five minutes covers a busy
 * event loop or a slow start, keeps the run inside the same local hour for
 * every user, and stays far below the 30 minutes at which schedulerRunSlot
 * would round a late run into the next hour's slot.
 */
const MISSED_EXECUTION_TOLERANCE_MS = 5 * 60_000;

/**
 * node-cron drops a tick in two ways, and neither is retried: make both loud.
 * `execution:missed` is a tick later than the tolerance; `execution:overlap`
 * is a tick `noOverlap` blocked because the previous run was still going.
 */
function logMissedExecutions(
  task: ReturnType<typeof cron.schedule>,
  jobName: string,
): void {
  task.on("execution:missed", (ctx) => {
    logger.error(
      { jobName, missedSlot: ctx.date.toISOString() },
      "notification-scheduler: missed a scheduled run",
    );
  });
  task.on("execution:overlap", (ctx) => {
    logger.error(
      { jobName, skippedSlot: ctx.date.toISOString() },
      "notification-scheduler: skipped a scheduled run, the previous one was still running",
    );
  });
}

/**
 * Start the hourly cron job that sends reminders.
 * Safe to call multiple times — only one job instance is created.
 */
export function startNotificationScheduler(): void {
  if (localHourTask) return;

  // Explicit UTC: without `timezone` node-cron matches in the host's local
  // TZ, so firing time would silently depend on the deploy box. `noOverlap`
  // skips a tick while the previous run is still in flight — the handlers
  // RETURN their promise so node-cron can see when a run finishes.
  // Hourly — per-user local-time reminders. Each run selects only the users
  // whose local hour is the target (commitments and daily check-in at 09:00 local, meal-log
  // nudge at 12:00 local, pantry-expiry nudge at 16:00 local), so nobody gets
  // "nothing logged today" at 4am.
  // Re-runs are idempotent via pending_reminders_user_type_day_idx.
  localHourTask = cron.schedule(
    "0 * * * *",
    () =>
      runIfClaimed("local-hour-reminders", (now) =>
        Promise.all([
          sendDueCommitmentReminders({
            now,
            localHour: COMMITMENT_LOCAL_HOUR,
          }).catch((err) => {
            logger.error(
              { err: toError(err) },
              "notification-scheduler: unhandled error in commitment cron",
            );
            reportError(err, "notification-scheduler: commitment cron");
          }),
          sendDailyCheckinReminders({
            now,
            localHour: DAILY_CHECKIN_LOCAL_HOUR,
          }).catch((err) => {
            logger.error(
              { err: toError(err) },
              "notification-scheduler: unhandled error in daily-checkin cron",
            );
            reportError(err, "notification-scheduler: daily-checkin cron");
          }),
          sendMealLogReminders({ now, localHour: MEAL_LOG_LOCAL_HOUR }).catch(
            (err) => {
              logger.error(
                { err: toError(err) },
                "notification-scheduler: unhandled error in meal-log cron",
              );
              reportError(err, "notification-scheduler: meal-log cron");
            },
          ),
          sendPantryExpiryNudges({
            now,
            localHour: PANTRY_EXPIRY_LOCAL_HOUR,
          }).catch((err) => {
            logger.error(
              { err: toError(err) },
              "notification-scheduler: unhandled error in pantry-expiry cron",
            );
            reportError(err, "notification-scheduler: pantry-expiry cron");
          }),
          runWeeklyReports(now).catch((err) => {
            logger.error(
              { err: toError(err) },
              "notification-scheduler: unhandled error in weekly-report cron",
            );
            reportError(err, "notification-scheduler: weekly-report cron");
          }),
        ]),
      ),
    {
      timezone: "UTC",
      noOverlap: true,
      name: "local-hour-reminders",
      missedExecutionTolerance: MISSED_EXECUTION_TOLERANCE_MS,
    },
  );
  logMissedExecutions(localHourTask, "local-hour-reminders");

  logger.info(
    "notification-scheduler: started (hourly local-time commitments and check-in 09:00 / meal-log 12:00 / pantry expiry 16:00 / weekly report Sun 18:00)",
  );
}

/** Stop the scheduler (used in tests). */
export function stopNotificationScheduler(): void {
  if (localHourTask) {
    void localHourTask.stop();
    localHourTask = null;
  }
}
