import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  type AiSend,
  type InsertAiSend,
  aiSends,
  chatMessages,
} from "@shared/schema";
import { db } from "../db";
import { AI_SENDS_RETENTION_DAYS, cutoffFor } from "../lib/retention-policy";

export const AI_SENDS_PAGE_SIZE = 50;

/** Both lists, each name once; the app puts them in order. */
const merged = (kept: PgColumn, added: string) =>
  sql`ARRAY(SELECT DISTINCT unnest(${kept} || excluded.${sql.identifier(added)}))`;

/**
 * Logs one AI request. The later requests of an event (`requestId` with
 * `occasion`) add to its entry, in one statement: they can leave together.
 */
export async function recordAiSend(
  // idor-safe: userId and messageId come from the server's own turn
  send: Required<
    Pick<
      InsertAiSend,
      | "userId"
      | "requestId"
      | "occasion"
      | "sent"
      | "lookedUp"
      | "companies"
      | "messageId"
    >
  >,
): Promise<void> {
  await db
    .insert(aiSends)
    .values({
      ...send,
      // Null when the message is already deleted: that must not cost the
      // entry. The lock holds off a delete until this row is in.
      messageId:
        send.messageId === null
          ? null
          : sql`(SELECT ${chatMessages.id} FROM ${chatMessages} WHERE ${chatMessages.id} = ${send.messageId} FOR KEY SHARE)`,
    })
    .onConflictDoUpdate({
      target: [aiSends.userId, aiSends.requestId, aiSends.occasion],
      set: {
        sent: merged(aiSends.sent, "sent"),
        lookedUp: merged(aiSends.lookedUp, "looked_up"),
        companies: merged(aiSends.companies, "companies"),
        // A chat can ask the AI something before the message is saved.
        messageId: sql`COALESCE(${aiSends.messageId}, excluded.message_id)`,
      },
    });
}

/**
 * A page of the user's entries, newest first. `before` is the last page's
 * `nextCursor`. Nothing older than the 90 days we promise, even when the
 * clean-up is late.
 */
export async function listAiSends(
  userId: string,
  before?: number,
): Promise<{ sends: AiSend[]; nextCursor: number | null }> {
  const rows = await db
    .select()
    .from(aiSends)
    .where(
      and(
        eq(aiSends.userId, userId),
        gte(aiSends.createdAt, cutoffFor(AI_SENDS_RETENTION_DAYS)),
        before === undefined ? undefined : lt(aiSends.id, before),
      ),
    )
    .orderBy(desc(aiSends.id))
    .limit(AI_SENDS_PAGE_SIZE + 1);
  const sends = rows.slice(0, AI_SENDS_PAGE_SIZE);
  const last = sends.at(-1);
  return {
    sends,
    nextCursor: rows.length > AI_SENDS_PAGE_SIZE && last ? last.id : null,
  };
}
