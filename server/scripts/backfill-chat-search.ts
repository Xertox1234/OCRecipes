/* eslint-disable no-console */
/**
 * Fills chat_search_lines for the Coach chats saved before the search shipped
 * (Coach v2 Phase 5). Needs migration 0058. Run it once the server that writes
 * the lines itself is live, so no message falls in between. It only writes
 * chat_search_lines, and running it again changes nothing.
 *
 * Usage (production, through Railway):
 *   railway run --service Postgres --environment production -- sh -c \
 *     'DATABASE_URL="$DATABASE_PUBLIC_URL" npm run backfill:chat-search -- --allow-prod-backfill'
 */
import "dotenv/config";
import { pool } from "../db";
import { toError } from "../lib/logger";
import { backfillChatSearchLines } from "../storage/chat-search-lines";
import {
  ALLOW_FLAG,
  isBackfillAuthorized,
} from "./backfill-email-verified-utils";

async function main() {
  // The flag, not NODE_ENV: `railway run` doesn't set that.
  if (!isBackfillAuthorized(process.argv)) {
    console.error(
      `Refusing to fill in the chat search lines without ${ALLOW_FLAG}.`,
    );
    process.exit(1);
  }
  const { hostname, pathname } = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${hostname}${pathname}`);
  const { messages, lines } = await backfillChatSearchLines();
  console.log(
    `Read ${messages} message(s) with cards, wrote ${lines} line(s).`,
  );
  await pool.end();
}

main().catch((err) => {
  console.error("Backfill failed:", toError(err));
  process.exit(1);
});
