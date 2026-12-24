/**
 * Reads for scripts/feedback-review.ts, run by the owner. Across every user,
 * so kept off the `storage` facade: no route may reach them.
 */
import { and, desc, eq, lt, sql } from "drizzle-orm";

import { chatMessages } from "@shared/schema";
import { db } from "../db";

/** Coach replies rated down since `since`, newest rating first. */
export async function /* idor-safe: all users */ getDownRatedReplies(
  since: Date,
  limit: number,
) {
  // The rating's time, cast only when it looks like an ISO date: Postgres
  // may test this before the rating filter, so one malformed row would
  // otherwise abort the whole report. A row that is skipped compares as null.
  const ratedAt = sql`(case when ${chatMessages.metadata} -> 'feedback' ->> 'at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (${chatMessages.metadata} -> 'feedback' ->> 'at')::timestamptz end)`;
  return db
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
    .limit(limit);
}

/** Up to `limit` messages before one in its conversation, newest first. */
export async function getMessagesBefore( // idor-safe: ids come from getDownRatedReplies
  conversationId: number,
  messageId: number,
  limit: number,
) {
  return db
    .select({
      id: chatMessages.id,
      role: chatMessages.role,
      content: chatMessages.content,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        lt(chatMessages.id, messageId),
      ),
    )
    .orderBy(desc(chatMessages.id))
    .limit(limit);
}
