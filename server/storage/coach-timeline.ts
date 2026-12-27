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
  coachResponseCache,
} from "@shared/schema";
import { type SQL, and, desc, eq, inArray, sql } from "drizzle-orm";

import { isMainCoachConversation } from "@shared/lib/main-coach-conversation";
import { db } from "../db";
import {
  ConversationLimitError,
  MAX_CONVERSATIONS_PER_USER,
} from "./chat-errors";
import { lockUser } from "./chat-quota";
import { holdUser } from "./helpers";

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

/**
 * Deletes the user's whole Coach chat for good: every coach conversation, as
 * the timeline shows them all as one, and the kept copies of its answers. The
 * Coach's notes, the notes about past days and side chats stay. A reply still
 * being written has no conversation left to be saved in.
 */
export async function deleteCoachChat(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await holdUser(tx, userId);
    // The answers before the chats, as withdrawing health consent does.
    await tx
      .delete(coachResponseCache)
      .where(eq(coachResponseCache.userId, userId));
    await tx
      .delete(chatConversations)
      .where(
        and(
          eq(chatConversations.userId, userId),
          eq(chatConversations.type, "coach"),
        ),
      );
  });
}

export interface TimelinePage {
  /** Newest first. */
  messages: ChatMessage[];
  /** More, older messages wait before the last one here. */
  hasMore: boolean;
  /** Newer messages wait after the first one here. */
  hasNewer: boolean;
}

const TIMELINE_ROLES = ["user", "assistant"];

export interface TimelineRequest {
  limit: number;
  /** At most one of these; none reads the newest messages. */
  before?: number;
  after?: number;
  around?: number;
  from?: Date;
}

/**
 * The user's coach messages across all their coach conversations, newest
 * first by (createdAt, id): the newest ones, those `before` or `after` a
 * message, those `around` one (half of them it and older), or the first ones
 * `from` a moment on.
 * When the message named is gone (deleted since, or never this user's),
 * reading carries on from its id instead of failing: ids rise with time, and
 * only this user's rows are ever read.
 */
export async function getCoachTimeline(
  userId: string,
  { limit, before, after, around, from }: TimelineRequest,
): Promise<TimelinePage> {
  if (from) {
    const [newer, older] = await Promise.all([
      readSlice(userId, "newer", sql`AND m.created_at >= ${from}`, limit),
      readSlice(userId, "older", sql`AND m.created_at < ${from}`, 0),
    ]);
    return page(newer.ids, older.more, newer.more);
  }
  if (after !== undefined) {
    const { found, place } = await placeOf(userId, after);
    const newer = await readSlice(userId, "newer", place(sql`>`), limit);
    // The message itself is older; with it gone, there may be none.
    const hasMore =
      found || (await readSlice(userId, "older", place(sql`<`), 0)).more;
    return page(newer.ids, hasMore, newer.more);
  }
  if (around !== undefined) {
    const { place } = await placeOf(userId, around);
    const half = Math.floor(limit / 2);
    const [newer, older] = await Promise.all([
      readSlice(userId, "newer", place(sql`>`), half),
      readSlice(userId, "older", place(sql`<=`), limit - half),
    ]);
    return page([...newer.ids, ...older.ids], older.more, newer.more);
  }
  if (before !== undefined) {
    const { found, place } = await placeOf(userId, before);
    const older = await readSlice(userId, "older", place(sql`<`), limit);
    const hasNewer =
      found || (await readSlice(userId, "newer", place(sql`>`), 0)).more;
    return page(older.ids, older.more, hasNewer);
  }
  const newest = await readSlice(userId, "older", sql``, limit);
  return page(newest.ids, newest.more, false);
}

/**
 * Compares a row's place in the timeline with a message's. The rows compared
 * are of a query that calls chat_messages `m`.
 */
export async function placeOf(
  userId: string,
  messageId: number,
): Promise<{ found: boolean; place: (compare: SQL) => SQL }> {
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
        eq(chatMessages.id, messageId),
      ),
    );
  // Compared in SQL: the column keeps microseconds that a JS Date drops,
  // so a round-tripped timestamp could skip rows in the same millisecond.
  return {
    found: anchor !== undefined,
    place: anchor
      ? (compare) =>
          sql`AND (m.created_at, m.id) ${compare} (SELECT a.created_at, a.id FROM chat_messages a WHERE a.id = ${messageId})`
      : (compare) => sql`AND m.id ${compare} ${messageId}`,
  };
}

/**
 * The ids of the `limit` rows nearest to `where`, going older or newer, and
 * whether more wait beyond them. Newest first either way.
 *
 * The nearest rows of each of the user's coach conversations, then the
 * nearest of those. chat_messages has no user column, so one ORDER BY over
 * the join would sort every coach message the user has on each page; per
 * conversation, chat_messages_conv_created_id_idx hands back the top rows
 * already in order (audit 2026-12-19, M8), read backwards for newer ones.
 */
async function readSlice(
  userId: string,
  going: "older" | "newer",
  where: SQL,
  limit: number,
): Promise<{ ids: number[]; more: boolean }> {
  const take = limit + 1;
  const order =
    going === "older"
      ? sql`ORDER BY m.created_at DESC, m.id DESC`
      : sql`ORDER BY m.created_at ASC, m.id ASC`;
  const top = await db.execute<{ id: number }>(sql`
    SELECT m.id
    FROM chat_conversations c
    CROSS JOIN LATERAL (
      SELECT m.id, m.created_at
      FROM chat_messages m
      WHERE m.conversation_id = c.id
        AND m.role IN ('user', 'assistant')
        ${where}
      ${order}
      LIMIT ${take}
    ) m
    WHERE c.user_id = ${userId} AND c.type = 'coach'
    ${order}
    LIMIT ${take}
  `);
  const ids = top.rows.slice(0, limit).map((r) => r.id);
  return {
    ids: going === "older" ? ids : ids.reverse(),
    more: top.rows.length > limit,
  };
}

async function page(
  ids: number[],
  hasMore: boolean,
  hasNewer: boolean,
): Promise<TimelinePage> {
  const messages =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(chatMessages)
          .where(inArray(chatMessages.id, ids))
          .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id));
  return { messages, hasMore, hasNewer };
}
