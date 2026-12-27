import {
  type ChatConversation,
  type ChatMessage,
  chatConversations,
  chatMessageReports,
  chatMessages,
} from "@shared/schema";
import type { ChatMessageReportReason } from "@shared/constants/chat-message-report";
import { db } from "../db";
import { eq, desc, and, gte, lt, or, sql, inArray, ilike } from "drizzle-orm";
import { escapeLike } from "./helpers";
import {
  ConversationLimitError,
  MAX_CONVERSATIONS_PER_USER,
} from "./chat-errors";
import { lockUser, type ReplacedExchange } from "./chat-quota";
import { insertChatMessage } from "./chat-search-lines";

type ChatMessageRole = "user" | "assistant" | "system";

function assertChatMessageRole(role: string): asserts role is ChatMessageRole {
  if (role !== "user" && role !== "assistant" && role !== "system") {
    throw new Error(`Invalid chat message role: ${role}`);
  }
}

// ============================================================================
// CHAT CONVERSATIONS
// ============================================================================

export async function getChatConversation(
  id: number,
  userId: string,
): Promise<ChatConversation | undefined> {
  const [conversation] = await db
    .select()
    .from(chatConversations)
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    );
  return conversation || undefined;
}

export async function getChatMessageCount(
  conversationId: number,
  userId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      and(
        eq(chatMessages.conversationId, chatConversations.id),
        eq(chatConversations.userId, userId),
      ),
    )
    .where(eq(chatMessages.conversationId, conversationId));
  return row?.count ?? 0;
}

export async function getChatConversations(
  userId: string,
  limit = 50,
  /** "side": recipe and remix chats together, all but the Coach's own. */
  type?: "coach" | "recipe" | "remix" | "side",
  opts?: { search?: string; page?: number },
): Promise<ChatConversation[]> {
  const page = opts?.page ?? 1;
  const offset = (page - 1) * limit;
  const conditions = [eq(chatConversations.userId, userId)];
  if (type === "side")
    conditions.push(inArray(chatConversations.type, ["recipe", "remix"]));
  else if (type) conditions.push(eq(chatConversations.type, type));
  if (opts?.search) {
    conditions.push(
      ilike(chatConversations.title, `%${escapeLike(opts.search)}%`),
    );
  }
  return db
    .select()
    .from(chatConversations)
    .where(and(...conditions))
    .orderBy(
      desc(chatConversations.isPinned),
      desc(chatConversations.pinnedAt),
      desc(chatConversations.updatedAt),
    )
    .limit(limit)
    .offset(offset);
}

export { ConversationLimitError, MAX_CONVERSATIONS_PER_USER };

/**
 * Throws ConversationLimitError once the user holds
 * MAX_CONVERSATIONS_PER_USER. The count and the insert run under the user's
 * advisory lock, so two creates at once cannot both pass the count.
 */
export async function createChatConversation(
  userId: string,
  title: string,
  type: "coach" | "recipe" | "remix" = "coach",
  metadata?: Record<string, unknown> | null,
): Promise<ChatConversation> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(chatConversations)
      .where(eq(chatConversations.userId, userId));
    if (n >= MAX_CONVERSATIONS_PER_USER) throw new ConversationLimitError();
    const [conversation] = await tx
      .insert(chatConversations)
      .values({ userId, title, type, metadata: metadata ?? null })
      .returning();
    return conversation;
  });
}

type AdjustLike = {
  type?: unknown;
  avoiding?: unknown;
  noted?: Record<string, unknown>;
};

/** The adjust card with the allergy list and diet type removed. */
function withoutAdjustHealth(block: unknown): unknown {
  const b = block as AdjustLike | null;
  if (!b || typeof b !== "object" || b.type !== "recipe_adjust") return block;
  const { dietType: _diet, ...noted } = b.noted ?? {};
  return { ...b, avoiding: [], noted };
}

/**
 * Clears the user's allergy list and diet type from the recipe adjust cards
 * saved in their chat history, on the withdrawal's own transaction (audit
 * 2026-11-24, L92). The card copies both from the profile; it is saved as
 * `metadata.finder` (recipe chat) or inside `metadata.blocks` (Coach). The
 * rest of the card, and every other block, stays as it was.
 */
export async function clearAdjustCardHealthData(
  userId: string,
  executor: Pick<typeof db, "select" | "update">,
): Promise<void> {
  const rows = await executor
    .select({ id: chatMessages.id, metadata: chatMessages.metadata })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatConversations.id, chatMessages.conversationId),
    )
    .where(
      and(
        eq(chatConversations.userId, userId),
        sql`(${chatMessages.metadata} -> 'finder' ->> 'type' = 'recipe_adjust'
          OR ${chatMessages.metadata} -> 'blocks' @> '[{"type":"recipe_adjust"}]'::jsonb)`,
      ),
    );
  // One row at a time on the one transaction client (database rules).
  for (const row of rows) {
    const meta = row.metadata as Record<string, unknown>;
    const cleaned: Record<string, unknown> = {};
    if ("finder" in meta) cleaned.finder = withoutAdjustHealth(meta.finder);
    if (Array.isArray(meta.blocks)) {
      cleaned.blocks = meta.blocks.map(withoutAdjustHealth);
    }
    // `||` replaces only these keys in the row as it is now, so a key written
    // since the read (a reply rating, `feedback`) is kept.
    await executor
      .update(chatMessages)
      .set({
        metadata: sql`coalesce(${chatMessages.metadata}, '{}'::jsonb) || ${JSON.stringify(cleaned)}::jsonb`,
      })
      .where(eq(chatMessages.id, row.id));
  }
}

/**
 * A Coach conversation that opens with a message from the Coach, written by a
 * scheduled job (nobody sent anything). One transaction, so a conversation
 * never exists without its opening message.
 */
export async function createConversationWithAssistantMessage(
  userId: string,
  title: string,
  content: string,
  messageMetadata: Record<string, unknown>,
): Promise<ChatConversation> {
  return db.transaction(async (tx) => {
    const [conversation] = await tx
      .insert(chatConversations)
      .values({ userId, title, type: "coach", metadata: null })
      .returning();
    await insertChatMessage(tx, {
      conversationId: conversation.id,
      role: "assistant",
      content,
      metadata: messageMetadata,
    });
    return conversation;
  });
}

export async function getChatMessages(
  conversationId: number,
  limit = 100,
  userId: string,
  /** Left out: the exchange a Regenerate is replacing. */
  replaced?: ReplacedExchange,
): Promise<ChatMessage[]> {
  // Fetch the newest `limit` rows (desc, with an `id` tiebreak since rows
  // inserted in the same transaction can share a `createdAt`), then reverse
  // in memory to hand the caller chronological (oldest-first) order. A plain
  // ascending `.orderBy(createdAt).limit(limit)` would instead return the
  // OLDEST `limit` rows, silently dropping the newest turns once a
  // conversation grows past `limit` messages.
  const rows = await db
    .select({ message: chatMessages })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        eq(chatConversations.userId, userId),
        replaced
          ? or(
              lt(chatMessages.id, replaced.from),
              gte(chatMessages.id, replaced.before),
            )
          : undefined,
      ),
    )
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(limit);
  return rows.map((r) => r.message).reverse();
}

/**
 * Get a single chat message by ID, verifying it belongs to the given
 * conversation. Returns undefined if not found or mismatched.
 *
 * Note: does not verify user ownership of the conversation. Callers must
 * pre-check ownership (e.g., via `getChatConversation(id, userId)`) before
 * using this function.
 */
export async function getChatMessageById( // idor-safe: callers must pre-verify conversation ownership via getChatConversation(id, userId)
  messageId: number,
  conversationId: number,
): Promise<ChatMessage | undefined> {
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.id, messageId),
        eq(chatMessages.conversationId, conversationId),
      ),
    );
  return message || undefined;
}

export async function createChatMessage(
  conversationId: number,
  userId: string,
  role: ChatMessageRole,
  content: string,
  metadata?: Record<string, unknown> | null,
  turnKey?: string,
): Promise<ChatMessage> {
  assertChatMessageRole(role);
  return db.transaction(async (tx) => {
    const [conversation] = await tx
      .select({ id: chatConversations.id })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.id, conversationId),
          eq(chatConversations.userId, userId),
        ),
      )
      .limit(1);

    if (!conversation) {
      throw new Error("Conversation not found");
    }

    const message = await insertChatMessage(tx, {
      conversationId,
      role,
      content,
      metadata: metadata ?? null,
      ...(turnKey ? { turnKey } : {}),
    });

    // Update conversation timestamp atomically
    await tx
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(chatConversations.id, conversationId),
          eq(chatConversations.userId, userId),
        ),
      );

    return message;
  });
}

export async function getChatMessageByTurnKey( // idor-safe: callers must pre-verify conversation ownership via getChatConversation(id, userId)
  conversationId: number,
  turnKey: string,
): Promise<ChatMessage | undefined> {
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        eq(chatMessages.turnKey, turnKey),
      ),
    )
    .limit(1);
  return message;
}

export async function deleteChatConversation(
  id: number,
  userId: string,
): Promise<boolean> {
  const result = await db
    .delete(chatConversations)
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .returning({ id: chatConversations.id });
  return result.length > 0;
}

export async function deleteChatMessage(
  messageId: number,
  userId: string,
): Promise<boolean> {
  const result = await db
    .delete(chatMessages)
    .where(
      and(
        eq(chatMessages.id, messageId),
        inArray(
          chatMessages.conversationId,
          db
            .select({ id: chatConversations.id })
            .from(chatConversations)
            .where(eq(chatConversations.userId, userId)),
        ),
      ),
    )
    .returning({ id: chatMessages.id });
  return result.length > 0;
}

/**
 * Save a person's report on an AI reply (privacy audit 2026-11-10, G7): the
 * reply's id, the reason and who reported, never the text. False when the
 * reply is not an assistant message in one of this person's own conversations
 * (IDOR: the ownership check is part of the insert). A repeat report keeps the
 * first row and still returns true.
 */
export async function reportChatMessage(
  messageId: number,
  userId: string,
  reason: ChatMessageReportReason,
): Promise<boolean> {
  const [owned] = await db
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatMessages.id, messageId),
        eq(chatMessages.role, "assistant"),
        eq(chatConversations.userId, userId),
      ),
    )
    .limit(1);
  if (!owned) return false;

  await db
    .insert(chatMessageReports)
    .values({ userId, messageId, reason })
    .onConflictDoNothing({
      target: [chatMessageReports.userId, chatMessageReports.messageId],
    });
  return true;
}

export async function updateChatConversationTitle(
  id: number,
  userId: string,
  title: string,
): Promise<ChatConversation | undefined> {
  const [updated] = await db
    .update(chatConversations)
    .set({ title, updatedAt: new Date() })
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .returning();
  return updated || undefined;
}

export async function pinChatConversation(
  id: number,
  userId: string,
  isPinned: boolean,
): Promise<ChatConversation | undefined> {
  const [updated] = await db
    .update(chatConversations)
    .set({
      isPinned,
      pinnedAt: isPinned ? new Date() : null,
    })
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .returning();
  return updated || undefined;
}

export {
  setChatMessageFeedback,
  clearChatMessageFeedback,
} from "./chat-ratings";
export { createChatMessageWithLimitCheck } from "./chat-limited-send";
export {
  getCoachCachedResponse,
  setCoachCachedResponse,
} from "./coach-response-cache";
