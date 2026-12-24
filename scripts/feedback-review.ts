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

import { pool } from "../server/db";
import { toError } from "../server/lib/logger";
import {
  getDownRatedReplies,
  getMessagesBefore,
} from "../server/storage/chat-feedback-review";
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
  const rated = await getDownRatedReplies(since, args.limit);

  const rows = [];
  for (const reply of rated) {
    const earlier =
      args.context === 0
        ? []
        : await getMessagesBefore(reply.conversationId, reply.id, args.context);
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
