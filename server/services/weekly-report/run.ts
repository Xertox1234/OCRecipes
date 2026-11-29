// server/services/weekly-report/run.ts
// The hourly weekly-report runner, called by the notification scheduler.
import { logger, toError } from "../../lib/logger";
import { storage } from "../../storage";
import { parseTimezone } from "../../lib/civil-date";
import { forEachUserPaged, runBounded } from "../reminder-paging";
import {
  generateWeeklyReportForUser,
  sendDueWeeklyReportPushes,
} from "./generate";
import { reportWeekFor } from "./week-window";

/** Fewest users tried before "failed for every user it tried" is an alarm. */
const WEEKLY_REPORT_ALL_FAILED_MIN_TRIED = 2;

/**
 * Coach weekly report, run every hour: write the report for each user whose
 * local time is Sunday 18:00–21:59 (the later ticks catch up a missed one —
 * see WEEKLY_REPORT_CATCH_UP_HOURS), then send every push that is due (including
 * ones held overnight). Generation is idempotent per (user, week) and pushes
 * are claimed before sending, so a re-run sends nothing twice.
 */
export async function runWeeklyReports(now: Date): Promise<void> {
  // Counts only — one summary line per tick, never report or health data.
  const counts = {
    inWindow: 0,
    created: 0,
    exists: 0,
    skippedNotPro: 0,
    skippedDisabled: 0,
    failed: 0,
    // Of `created`: reports written with the template because the AI call
    // failed, or because its reply was unusable.
    aiCallFailed: 0,
    badReply: 0,
  };
  try {
    await forEachUserPaged(async (pageUserIds) => {
      let tzMap: Map<string, string | null>;
      try {
        tzMap = await storage.getUserTimezones(pageUserIds);
      } catch (err) {
        logger.error(
          { err: toError(err) },
          "notification-scheduler: failed to fetch timezones for weekly report page",
        );
        return;
      }
      const due = pageUserIds.filter(
        (id) => reportWeekFor(now, parseTimezone(tzMap.get(id))).isReportDue,
      );
      counts.inWindow += due.length;
      await runBounded(due, async (userId) => {
        try {
          const result = await generateWeeklyReportForUser(
            userId,
            now,
            parseTimezone(tzMap.get(userId)),
          );
          if (result === "created") counts.created++;
          else if (result === "created-ai-call-failed") {
            counts.created++;
            counts.aiCallFailed++;
          } else if (result === "created-bad-reply") {
            counts.created++;
            counts.badReply++;
          } else if (result === "exists") counts.exists++;
          else if (result === "skipped-not-pro") counts.skippedNotPro++;
          else counts.skippedDisabled++;
        } catch (err) {
          counts.failed++;
          logger.error(
            { err: toError(err), userId },
            "notification-scheduler: failed weekly report for user",
          );
        }
      });
    });
  } catch (err) {
    logger.error(
      { err },
      "notification-scheduler: failed to page users for weekly report",
    );
  }
  // A tick that wrote nothing and failed nothing says nothing: a catch-up
  // hour where everyone already has the report or is skipped for their plan
  // or setting (those are checked before "already has one", so they recur on
  // every tick of the window).
  if (counts.created + counts.failed > 0) {
    logger.info(counts, "notification-scheduler: weekly report run");
    // Users skipped for their plan or setting, or already done, were not tried.
    const tried =
      counts.inWindow -
      counts.exists -
      counts.skippedNotPro -
      counts.skippedDisabled;
    // A single failing user is that user's problem (logged above), not a
    // systemic one: in a catch-up hour everyone else already has the report,
    // so `tried` shrinks to whoever failed last time.
    if (
      tried >= WEEKLY_REPORT_ALL_FAILED_MIN_TRIED &&
      counts.failed === tried
    ) {
      logger.error(
        { inWindow: counts.inWindow, tried, failed: counts.failed },
        "notification-scheduler: weekly report failed for every user it tried",
      );
    }
    // One error for the run, not one per user: the writer only warns. An
    // unusable reply is counted in the summary and raises nothing.
    if (counts.aiCallFailed > 0) {
      logger.error(
        { created: counts.created, aiCallFailed: counts.aiCallFailed },
        "notification-scheduler: weekly report AI call failed, template text used",
      );
    }
  }
  try {
    await sendDueWeeklyReportPushes(now);
  } catch (err) {
    logger.error(
      { err },
      "notification-scheduler: failed sending weekly report pushes",
    );
  }
}
