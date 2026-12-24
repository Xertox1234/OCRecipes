import cron from "node-cron";
import { storage } from "../storage";
import type { UnalertedRecipeReport } from "../storage/recipe-takedown";
import { signRecipeReviewToken } from "../lib/recipe-review-token";
import { createServiceLogger, toError } from "../lib/logger";
import {
  sendRecipeReportEmail,
  sendRecipeReportSummaryEmail,
  type RecipeReportSummaryEntry,
} from "./email";

const log = createServiceLogger("recipe-report-alerts");

// Long enough for a new report's own email, retries included, to finish.
const SUMMARY_MIN_AGE_MS = 10 * 60 * 1000;
// Bounds one email. Any more wait for the next hour.
const SUMMARY_MAX_REPORTS = 200;

/** Email us a new report. Unsent, it stays unmarked and the summary has it. */
export async function alertRecipeReport(
  report: UnalertedRecipeReport,
): Promise<void> {
  const { id, recipeId, title, reason } = report;
  const sent = await sendRecipeReportEmail({
    recipeId,
    title,
    reason,
    reviewToken: signRecipeReviewToken(recipeId),
  });
  if (sent) await storage.markRecipeReportsAlerted([id]);
}

function groupByRecipe(
  reports: UnalertedRecipeReport[],
): RecipeReportSummaryEntry[] {
  const byRecipe = new Map<
    number,
    { title: string; counts: Map<UnalertedRecipeReport["reason"], number> }
  >();
  for (const { recipeId, title, reason } of reports) {
    const entry = byRecipe.get(recipeId) ?? { title, counts: new Map() };
    entry.counts.set(reason, (entry.counts.get(reason) ?? 0) + 1);
    byRecipe.set(recipeId, entry);
  }
  return [...byRecipe].map(([recipeId, { title, counts }]) => ({
    recipeId,
    title,
    reports: [...counts].map(([reason, count]) => ({ reason, count })),
    reviewToken: signRecipeReviewToken(recipeId),
  }));
}

/**
 * One email for every report no email has covered: over the hourly cap, a
 * failed send, or a restart in the middle of one. Marked only once sent, so a
 * failure is retried the next hour.
 */
export async function sendRecipeReportSummary(): Promise<void> {
  const reports = await storage.getUnalertedRecipeReports(
    new Date(Date.now() - SUMMARY_MIN_AGE_MS),
    SUMMARY_MAX_REPORTS,
  );
  if (reports.length === 0) return;
  if (await sendRecipeReportSummaryEmail(groupByRecipe(reports))) {
    await storage.markRecipeReportsAlerted(reports.map((r) => r.id));
  }
}

/**
 * Hourly, by the clock: every merge restarts the server, and an interval would
 * begin its hour again each time.
 */
export function startRecipeReportSummaryJob(): ReturnType<
  typeof cron.schedule
> {
  return cron.schedule(
    "20 * * * *",
    () =>
      sendRecipeReportSummary().catch((err) => {
        log.error({ err: toError(err) }, "recipe report summary failed");
      }),
    { timezone: "UTC", noOverlap: true, name: "recipe-report-summary" },
  );
}
