/* eslint-disable no-console */
/**
 * Counts what the cards the Coach composed were made of (Coach v2 Phase 5): a
 * shape that keeps coming back may deserve a ready-made card. Prints part and
 * button names only, never a title, a food or a number from a card. It reads
 * chats and writes nothing: the transaction is read only.
 *
 * Usage (production, through Railway):
 *   railway run --service Postgres --environment production -- sh -c \
 *     'DATABASE_URL="$DATABASE_PUBLIC_URL" npm run count:composed-cards'
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, pool } from "../db";
import { toError } from "../lib/logger";
import { countShapes } from "./count-composed-cards-utils";

async function main() {
  const { hostname, pathname } = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${hostname}${pathname}`);
  const { rows } = await db.transaction(
    (tx) =>
      tx.execute<{ block: unknown }>(sql`
        SELECT jsonb_path_query(
          metadata, '$.blocks[*] ? (@.type == "composed_card")'
        ) AS block
        FROM chat_messages
        WHERE metadata @> '{"blocks": [{"type": "composed_card"}]}'
      `),
    { accessMode: "read only" },
  );
  const { total, unreadable, shapes } = countShapes(rows.map((r) => r.block));
  console.log(`${total} composed card(s), ${unreadable} unreadable.`);
  for (const [shape, count] of shapes) console.log(`${count}\t${shape}`);
  await pool.end();
}

main().catch((err) => {
  console.error("Count failed:", toError(err));
  process.exit(1);
});
