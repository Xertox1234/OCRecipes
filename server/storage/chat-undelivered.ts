// server/storage/chat-undelivered.ts
// Coach turns that ended without an answer, and how a Regenerate ends.
// Split from chat-quota.ts (over the 500-line storage threshold).
import {
  chatConversations,
  chatMessages,
  recipeFinderClaims,
} from "@shared/schema";
import { db } from "../db";
import { eq, and, gte, lt, inArray } from "drizzle-orm";
import {
  MESSAGE_CLAIM_KINDS,
  lockUser,
  type ChatTx,
  type ReplacedExchange,
} from "./chat-quota";

/**
 * The disconnect refund: the user's message got no reply at all, so the row
 * goes and its message claim with it, which hands the slot back. A paid
 * claim on the same row (a finder Generate, a Spoonacular search) stays, as
 * it always has (#1151). Returns false when the row is not the user's.
 */
export async function refundUndeliveredMessage(
  messageId: number,
  userId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    return removeUndelivered(tx, messageId, userId);
  });
}

async function removeUndelivered(
  tx: ChatTx,
  messageId: number,
  userId: string,
): Promise<boolean> {
  // The claim first, while it still points at the row: deleting the row
  // sets message_id to null. Scoped to the user and to message claims.
  await tx
    .delete(recipeFinderClaims)
    .where(
      and(
        eq(recipeFinderClaims.userId, userId),
        eq(recipeFinderClaims.messageId, messageId),
        inArray(recipeFinderClaims.kind, MESSAGE_CLAIM_KINDS),
      ),
    );
  const deleted = await tx
    .delete(chatMessages)
    .where(
      and(
        eq(chatMessages.id, messageId),
        inArray(
          chatMessages.conversationId,
          tx
            .select({ id: chatConversations.id })
            .from(chatConversations)
            .where(eq(chatConversations.userId, userId)),
        ),
      ),
    )
    .returning({ id: chatMessages.id });
  return deleted.length > 0;
}

/**
 * Ends a Regenerate. Until here the chat holds the old exchange and the new
 * question. With an answer saved the old exchange goes; its claims stay
 * (`message_id` goes null), so no slot is handed back. Without one the new
 * question goes instead, so a failed redo costs the user nothing they had.
 * Safe to run again, and for a chat that is not the user's.
 */
export async function settleRegenerate(
  userId: string,
  conversationId: number,
  { from, before }: ReplacedExchange,
  /** Every reply this turn saved carries it; other rows can come between. */
  turnKey: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const owned = inArray(
      chatMessages.conversationId,
      tx
        .select({ id: chatConversations.id })
        .from(chatConversations)
        .where(eq(chatConversations.userId, userId)),
    );
    const inChat = and(eq(chatMessages.conversationId, conversationId), owned);
    const [answer] = await tx
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(
        and(
          inChat,
          eq(chatMessages.role, "assistant"),
          eq(chatMessages.turnKey, turnKey),
        ),
      )
      .limit(1);
    if (!answer) {
      await removeUndelivered(tx, before, userId);
      return;
    }
    await tx
      .delete(chatMessages)
      .where(
        and(inChat, gte(chatMessages.id, from), lt(chatMessages.id, before)),
      );
  });
}
