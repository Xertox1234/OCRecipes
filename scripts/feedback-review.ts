/**
 * Coach v2 step 1: list the Coach replies people gave a thumbs down, newest
 * first, each with its saved AI call record (`metadata.ai`: route, model,
 * timing, cost) and the messages before it — the raw material for new cases
 * in evals/datasets/coach-production-cases.json.
 *
 *   npm run feedback:review -- [--days 7] [--limit 50] [--context 6]
 *
 * Read-only. It prints JSON to stdout: real people's messages, so never
 * redirect it into the repo, and rewrite a case in your own words before it
 * goes into a dataset. A database that is not on this machine (Railway's,
 * through `railway run`) is refused unless `--allow-prod` is passed; reading
 * production user data stays with the owner.
 */
import "dotenv/config";
import { and, desc, eq, lt, sql } from "drizzle-orm";

import { db, pool } from "../server/db";
import { toError } from "../server/lib/logger";
import { chatMessages } from "@shared/schema";
import {
  isLocalDatabaseUrl,
  parseFeedbackReviewArgs,
  shapeFeedbackReviewRow,
} from "./feedback-review-utils";

export async function main(argv: readonly string[] = process.argv.slice(2)) {
  const args = parseFeedbackReviewArgs(argv);
  if (!isLocalDatabaseUrl(process.env.DATABASE_URL ?? "") && !args.allowProd) {
    console.error(
      "Refusing: DATABASE_URL is not a local database. Pass --allow-prod to read production feedback.",
    );
    process.exitCode = 1;
    return;
  }

  const since = new Date(Date.now() - args.days * 24 * 60 * 60 * 1000);
  // The rating's time, cast only when it looks like an ISO date: Postgres
  // may test this before the rating filter, so one malformed row would
  // otherwise abort the whole report. A row that is skipped compares as null.
  const ratedAt = sql`(case when ${chatMessages.metadata} -> 'feedback' ->> 'at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (${chatMessages.metadata} -> 'feedback' ->> 'at')::timestamptz end)`;
  const rated = await db
    .select({
      id: chatMessages.id,
      conversationId: chatMessages.conversationId,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
      metadata: chatMessages.metadata,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.role, "assistant"),
        sql`${chatMessages.metadata} -> 'feedback' ->> 'rating' = 'down'`,
        sql`${ratedAt} >= ${since.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(sql`${ratedAt} desc`, desc(chatMessages.id))
    .limit(args.limit);

  const rows = [];
  for (const reply of rated) {
    const earlier =
      args.context === 0
        ? []
        : await db
            .select({
              id: chatMessages.id,
              role: chatMessages.role,
              content: chatMessages.content,
            })
            .from(chatMessages)
            .where(
              and(
                eq(chatMessages.conversationId, reply.conversationId),
                lt(chatMessages.id, reply.id),
              ),
            )
            .orderBy(desc(chatMessages.id))
            .limit(args.context);
    rows.push(shapeFeedbackReviewRow(reply, earlier));
  }

  console.log(
    JSON.stringify(
      { since: since.toISOString(), count: rows.length, rows },
      null,
      2,
    ),
  );
}

// Guard the auto-run so a test can import `main` without starting the CLI.
const isMain = (() => {
  try {
    return Boolean(process.argv[1]?.includes("feedback-review"));
  } catch {
    return false;
  }
})();
if (isMain) {
  main()
    .catch((err) => {
      console.error("Feedback review failed:", toError(err));
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
