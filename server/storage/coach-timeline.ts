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
 * first by (createdAt, id). `before` is a message id from an earlier page;
 * null when it is not one of this user's coach messages.
 */
export async function getCoachTimeline(
  userId: string,
  opts: { before?: number; limit: number },
): Promise<TimelinePage | null> {
  const mine = and(
    eq(chatConversations.userId, userId),
    eq(chatConversations.type, "coach"),
    inArray(chatMessages.role, TIMELINE_ROLES),
  );

  let cursor;
  if (opts.before !== undefined) {
    const [anchor] = await db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .innerJoin(
        chatConversations,
        eq(chatMessages.conversationId, chatConversations.id),
      )
      .where(and(mine, eq(chatMessages.id, opts.before)));
    if (!anchor) return null;
    // Compared in SQL: the column keeps microseconds that a JS Date drops,
    // so a round-tripped timestamp could skip rows in the same millisecond.
    cursor = sql`(${chatMessages.createdAt}, ${chatMessages.id}) < (SELECT m.created_at, m.id FROM chat_messages m WHERE m.id = ${anchor.id})`;
  }

  const rows = await db
    .select({ message: chatMessages })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(cursor ? and(mine, cursor) : mine)
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(opts.limit + 1);

  return {
    messages: rows.slice(0, opts.limit).map((r) => r.message),
    hasMore: rows.length > opts.limit,
  };
}
