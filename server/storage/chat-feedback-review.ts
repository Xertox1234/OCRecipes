/**
 * Reads for scripts/feedback-review.ts, run by the owner. Across every user,
 * so kept off the `storage` facade: no route may reach them.
 */
import { and, desc, eq, lt, sql } from "drizzle-orm";

import { chatConversations, chatMessages } from "@shared/schema";
import { db } from "../db";

/**
 * Where the connected Postgres says its own files are, and what its
 * `postmaster.pid` holds. The script compares that with the file on this
 * machine: a port-forwarded server answers with another machine's. Null when
 * the role may not ask (`pg_read_file` needs a superuser) or the query fails.
 */
export async function getDatabaseServerIdentity(): Promise<{
  dataDirectory: string;
  pidFile: string;
} | null> {
  try {
    const { rows } = await db.execute(
      sql`select current_setting('data_directory') as data_directory, pg_read_file('postmaster.pid') as pid_file`,
    );
    const { data_directory: dataDirectory, pid_file: pidFile } = rows[0] ?? {};
    return typeof dataDirectory === "string" && typeof pidFile === "string"
      ? { dataDirectory, pidFile }
      : null;
  } catch {
    return null;
  }
}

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
    .innerJoin(
      chatConversations,
      eq(chatConversations.id, chatMessages.conversationId),
    )
    .where(
      and(
        // Coach chats only: recipe and remix replies are not reviewed here.
        eq(chatConversations.type, "coach"),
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
