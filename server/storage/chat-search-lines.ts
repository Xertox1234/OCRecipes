/**
 * Writes the lines the Coach chat's search reads (Coach v2 Phase 5).
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { PgInsertValue } from "drizzle-orm/pg-core";
import {
  type ChatMessage,
  chatConversations,
  chatMessages,
  chatSearchLines,
  coachWriteCards,
} from "@shared/schema";
import { db } from "../db";
import { searchLinesOf } from "../lib/chat-search-lines";
import { logger, toError } from "../lib/logger";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Writes the messages' lines, replacing any they had. How many it wrote. */
async function replaceSearchLines(
  tx: Tx,
  messages: { id: number; metadata: unknown }[],
): Promise<number> {
  const lines = messages.flatMap((m) =>
    searchLinesOf(m.metadata).map((l) => ({ ...l, messageId: m.id })),
  );
  const cardIds = [...new Set(lines.flatMap((l) => l.cardId ?? []))];
  // A card can be gone while its message stays; it was never saved then.
  const cards = cardIds.length
    ? await tx
        .select({ id: coachWriteCards.id })
        .from(coachWriteCards)
        .where(inArray(coachWriteCards.id, cardIds))
        .for("key share")
    : [];
  const known = new Set(cards.map((c) => c.id));
  const kept = lines.filter((l) => l.cardId === null || known.has(l.cardId));
  await tx.delete(chatSearchLines).where(
    inArray(
      chatSearchLines.messageId,
      messages.map((m) => m.id),
    ),
  );
  if (kept.length) await tx.insert(chatSearchLines).values(kept);
  return kept.length;
}

/**
 * Saves a chat message, and the lines a search finds its cards by. Every
 * message is inserted here. A fault in the lines is logged and costs only
 * them, never the message: the backfill script can write them later.
 */
export async function insertChatMessage( // idor-safe: callers must pre-verify conversation ownership
  tx: Tx,
  values: PgInsertValue<typeof chatMessages>,
): Promise<ChatMessage> {
  const [message] = await tx.insert(chatMessages).values(values).returning();
  try {
    if (searchLinesOf(message.metadata).length === 0) return message;
    // A savepoint: a failed statement would otherwise undo the message too.
    await tx.transaction(async (sp) => {
      const [chat] = await sp
        .select({ type: chatConversations.type })
        .from(chatConversations)
        .where(eq(chatConversations.id, message.conversationId));
      if (chat?.type === "coach") await replaceSearchLines(sp, [message]);
    });
  } catch (err) {
    logger.error(
      { err: toError(err), messageId: message.id },
      "chat search lines not saved",
    );
  }
  return message;
}

/**
 * Fills in the lines of the Coach messages already saved, a batch at a time.
 * Safe to run again: a message's lines are replaced, never added to.
 */
export async function backfillChatSearchLines({
  batch = 200,
  after = 0,
}: { batch?: number; after?: number } = {}): Promise<{
  messages: number;
  lines: number;
}> {
  const done = { messages: 0, lines: 0 };
  for (let last = after; ; ) {
    const page = await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: chatMessages.id, metadata: chatMessages.metadata })
        .from(chatMessages)
        .innerJoin(
          chatConversations,
          eq(chatMessages.conversationId, chatConversations.id),
        )
        .where(
          and(
            gt(chatMessages.id, last),
            eq(chatConversations.type, "coach"),
            sql`(jsonb_typeof(${chatMessages.metadata} -> 'blocks') = 'array'
              OR jsonb_typeof(${chatMessages.metadata} -> 'recipe') = 'object')`,
          ),
        )
        .orderBy(asc(chatMessages.id))
        .limit(batch)
        // Held until the lines are in, so none is deleted in between.
        .for("key share", { of: chatMessages });
      if (rows.length) done.lines += await replaceSearchLines(tx, rows);
      return rows;
    });
    done.messages += page.length;
    if (page.length < batch) return done;
    last = page[page.length - 1].id;
  }
}
