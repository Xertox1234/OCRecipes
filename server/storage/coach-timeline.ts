/**
 * Coach v2 one continuous chat (Phase 2): the user's main coach conversation
 * and the timeline that reads every coach conversation as one history.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import {
  type ChatConversation,
  type ChatMessage,
  chatConversations,
  chatMessages,
} from "@shared/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { isMainCoachConversation } from "@shared/lib/main-coach-conversation";
import { db } from "../db";
import {
  ConversationLimitError,
  MAX_CONVERSATIONS_PER_USER,
} from "./chat-errors";
import { lockUser } from "./chat-quota";

export const MAIN_COACH_TITLE = "Coach";

export { isMainCoachConversation };

const isMain = sql`${chatConversations.metadata} ->> 'main' = 'true'`;

/**
 * The user's main coach conversation, created on first use. Runs under the
 * user's advisory lock, so two first sends at once make one conversation.
 * Older coach conversations are left as they are; the timeline reads them.
 */
export async function getOrCreateMainCoachConversation(
  userId: string,
): Promise<ChatConversation> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const [existing] = await tx
      .select()
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.userId, userId),
          eq(chatConversations.type, "coach"),
          isMain,
        ),
      )
      .orderBy(chatConversations.id)
      .limit(1);
    if (existing) return existing;
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(chatConversations)
      .where(eq(chatConversations.userId, userId));
    if (n >= MAX_CONVERSATIONS_PER_USER) throw new ConversationLimitError();
    const [created] = await tx
      .insert(chatConversations)
      .values({
        userId,
        title: MAIN_COACH_TITLE,
        type: "coach",
        metadata: { main: true },
      })
      .returning();
    return created;
  });
}

export interface TimelinePage {
  /** Newest first. */
  messages: ChatMessage[];
  /** More, older messages wait before the last one here. */
  hasMore: boolean;
}

const TIMELINE_ROLES = ["user", "assistant"];

/**
 * The user's coach messages across all their coach conversations, newest
 * first by (createdAt, id). `before` is a message id from an earlier page.
 * When that message is gone (deleted since, or never this user's), paging
 * carries on from its id instead of failing: ids rise with time, and only
 * this user's rows are ever read.
 */
export async function getCoachTimeline(
  userId: string,
  opts: { before?: number; limit: number },
): Promise<TimelinePage> {
  const take = opts.limit + 1;

  let cursor = sql``;
  if (opts.before !== undefined) {
    const [anchor] = await db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .innerJoin(
        chatConversations,
        eq(chatMessages.conversationId, chatConversations.id),
      )
      .where(
        and(
          eq(chatConversations.userId, userId),
          eq(chatConversations.type, "coach"),
          inArray(chatMessages.role, TIMELINE_ROLES),
          eq(chatMessages.id, opts.before),
        ),
      );
    // Compared in SQL: the column keeps microseconds that a JS Date drops,
    // so a round-tripped timestamp could skip rows in the same millisecond.
    cursor = anchor
      ? sql`AND (m.created_at, m.id) < (SELECT a.created_at, a.id FROM chat_messages a WHERE a.id = ${anchor.id})`
      : sql`AND m.id < ${opts.before}`;
  }

  // The newest rows of each of the user's coach conversations, then the
  // newest of those. chat_messages has no user column, so one ORDER BY over
  // the join would sort every coach message the user has on each page; per
  // conversation, chat_messages_conv_created_id_idx hands back the top rows
  // already in order (audit 2026-12-19, M8).
  const top = await db.execute<{ id: number }>(sql`
    SELECT m.id
    FROM chat_conversations c
    CROSS JOIN LATERAL (
      SELECT m.id, m.created_at
      FROM chat_messages m
      WHERE m.conversation_id = c.id
        AND m.role IN ('user', 'assistant')
        ${cursor}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ${take}
    ) m
    WHERE c.user_id = ${userId} AND c.type = 'coach'
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ${take}
  `);
  const ids = top.rows.map((r) => r.id);
  if (ids.length === 0) return { messages: [], hasMore: false };

  const rows = await db
    .select()
    .from(chatMessages)
    .where(inArray(chatMessages.id, ids))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id));

  return {
    messages: rows.slice(0, opts.limit),
    hasMore: rows.length > opts.limit,
  };
}
