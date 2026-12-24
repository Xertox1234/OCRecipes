/**
 * A person's thumbs on a Coach reply, saved as `metadata.feedback`. Moved from
 * `./chat`, which re-exports both functions.
 */
import { chatConversations, chatMessages } from "@shared/schema";
import { isSafetyReplyText } from "@shared/constants/coach-safety-messages";
import type {
  ChatMessageFeedback,
  ChatMessageFeedbackReason,
} from "@shared/constants/chat-message-feedback";
import { db } from "../db";
import { eq, and, sql, inArray } from "drizzle-orm";

/** An assistant message in one of this person's own conversations (IDOR). */
function ownAssistantMessage(messageId: number, userId: string) {
  return and(
    eq(chatMessages.id, messageId),
    eq(chatMessages.role, "assistant"),
    inArray(
      chatMessages.conversationId,
      db
        .select({ id: chatConversations.id })
        .from(chatConversations)
        .where(eq(chatConversations.userId, userId)),
    ),
  );
}

/**
 * Save a person's thumbs on a Coach reply (Coach v2 step 1) as
 * `metadata.feedback`, replacing any earlier rating and keeping every other
 * metadata key. The ownership check is part of the UPDATE. Null when the
 * reply is not an assistant message in one of this person's Coach chats, or
 * is a fixed safety reply: the app offers no thumbs on either. Clearing is
 * not restricted, so an older rating can always be taken back.
 */
export async function setChatMessageFeedback(
  messageId: number,
  userId: string,
  input:
    | { rating: "up" }
    | { rating: "down"; reason?: ChatMessageFeedbackReason },
): Promise<ChatMessageFeedback | null> {
  const [reply] = await db
    .select({ content: chatMessages.content, type: chatConversations.type })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatConversations.id, chatMessages.conversationId),
    )
    .where(ownAssistantMessage(messageId, userId));
  if (!reply || reply.type !== "coach" || isSafetyReplyText(reply.content))
    return null;

  const feedback: ChatMessageFeedback = {
    rating: input.rating,
    ...(input.rating === "down" && input.reason && { reason: input.reason }),
    at: new Date().toISOString(),
  };
  const [row] = await db
    .update(chatMessages)
    .set({
      // coalesce: older rows hold null metadata, and jsonb_set on null is null.
      metadata: sql`jsonb_set(coalesce(${chatMessages.metadata}, '{}'::jsonb), '{feedback}', ${JSON.stringify(feedback)}::jsonb)`,
    })
    .where(ownAssistantMessage(messageId, userId))
    .returning({ id: chatMessages.id });
  return row ? feedback : null;
}

/**
 * Remove a person's thumbs from a Coach reply, keeping every other metadata
 * key; metadata that held only the rating goes back to null. True when the
 * reply is theirs, rated or not.
 */
export async function clearChatMessageFeedback(
  messageId: number,
  userId: string,
): Promise<boolean> {
  const result = await db
    .update(chatMessages)
    .set({
      metadata: sql`case when ${chatMessages.metadata} -> 'feedback' is null then ${chatMessages.metadata} else nullif(${chatMessages.metadata} - 'feedback', '{}'::jsonb) end`,
    })
    .where(ownAssistantMessage(messageId, userId))
    .returning({ id: chatMessages.id });
  return result.length > 0;
}
