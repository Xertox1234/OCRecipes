/**
 * Coach v2 step 1: list the Coach replies people gave a thumbs down, newest
 * first, each with its saved AI call record (`metadata.ai`: route, model,
 * timing, cost) and the messages before it — the raw material for new cases
 * in evals/datasets/coach-production-cases.json.
 *
 *   npm run feedback:review -- [--days 7] [--limit 50] [--context 6]
 *
 * Read-only, Coach chats only. It prints JSON to stdout: real people's
 * messages, so never redirect it into the repo (a stdout that is a file is
 * refused), and rewrite a case in your own words before it goes into a
 * dataset. A database that is not on this machine (Railway's, through
 * `railway run` or a port-forward) is refused unless `--allow-prod` is passed;
 * reading production user data stays with the owner.
 */
import "dotenv/config";
import { fstatSync } from "node:fs";

import { pool } from "../server/db";
import { toError } from "../server/lib/logger";
import {
  getDatabaseServerIdentity,
  getDownRatedReplies,
  getMessagesBefore,
} from "../server/storage/chat-feedback-review";
import {
  isLocalDatabaseUrl,
  isServerOnThisMachine,
  parseFeedbackReviewArgs,
  shapeFeedbackReviewRow,
} from "./feedback-review-utils";

function refuse(why: string) {
  console.error(`Refusing: ${why}`);
  process.exitCode = 1;
}

export async function main(
  argv: readonly string[] = process.argv.slice(2),
  stdoutIsFile: () => boolean = () => fstatSync(1).isFile(),
) {
  const args = parseFeedbackReviewArgs(argv);
  if (stdoutIsFile())
    return refuse(
      "the report holds real people's messages and is never written to a file. Read it in the terminal.",
    );
  if (!args.allowProd) {
    // The URL first: a remote host is never even connected to.
    if (!isLocalDatabaseUrl(process.env.DATABASE_URL ?? ""))
      return refuse(
        "DATABASE_URL is not a local database. Pass --allow-prod to read production feedback.",
      );
    if (!isServerOnThisMachine(await getDatabaseServerIdentity()))
      return refuse(
        "could not prove the database server runs on this machine (a port-forward, a container, or a role that may not read postmaster.pid). Pass --allow-prod to read it anyway.",
      );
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
