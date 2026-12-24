/**
 * The limit-checked user send: the daily-limit count and the insert in one
 * transaction. Moved from `./chat`, which re-exports it.
 */
import {
  type ChatMessage,
  chatConversations,
  chatMessages,
  pendingReminders,
} from "@shared/schema";
import { db } from "../db";
import { eq, and, sql, isNull } from "drizzle-orm";
import { RegenerateTargetError } from "./chat-errors";
import {
  checkRegenerateTarget,
  countCoachMessagesToday,
  removeRegeneratedTurn,
  countMessageClaimsToday,
  countRecipeGenerationsToday,
  lockUser,
  recordMessageClaim,
  REMIX_REFINEMENTS_PER_GENERATION,
  type MessageClaimKind,
} from "./chat-quota";
import { insertChatMessage } from "./chat-search-lines";

/**
 * Atomically check the daily message limit and create a chat message.
 * Wraps count-check + insert in a single transaction to prevent TOCTOU races
 * where concurrent requests could bypass the daily limit.
 *
 * Counting strategy varies by conversation type:
 * - coach: counts user messages in coach conversations today
 * - recipe/remix: countRecipeGenerationsToday (chat-quota.ts) — recipe user
 *   messages that are not recipe-finder steps, finder Generates claimed in any
 *   conversation, and remix conversations today (each remix counts as 1
 *   generation regardless of message count)
 *
 * Returns the created message, or null if the daily limit has been reached.
 */
export async function createChatMessageWithLimitCheck(
  conversationId: number,
  userId: string,
  content: string,
  dailyLimit: number,
  conversationType?: "coach" | "recipe" | "remix",
  /**
   * Coach only: leave recipe-finder tap rows (`metadata.finderInput`) out of
   * the count — only typed messages count. The caller decides (offer flag).
   */
  opts?: {
    excludeFinderTaps?: boolean;
    /**
     * Coach: the opening brief the user is answering. Saved here, first, only
     * when the limit passes and the conversation is still empty, and the
     * user's reminders are cleared with it. Outside this transaction a 429
     * left the brief saved and the reminders gone, and two first sends could
     * both add one (audit 2026-11-24, L98).
     */
    openingBrief?: { content: string; metadata: Record<string, unknown> };
    /**
     * Coach: this send is a Regenerate of `messageId`, which it replaces in
     * this transaction (`checkRegenerateTarget`). `free`: the caller's tier
     * rule — the redo then skips the limit when the target holds today's
     * claim. Throws `RegenerateTargetError` for a target it may not replace.
     */
    regenerate?: { messageId: number; free: boolean };
    /**
     * Saved as the user's message's metadata. Coach: `cardTaps`, what the
     * user tapped before this message (Coach roadmap C2).
     */
    userMetadata?: Record<string, unknown>;
  },
): Promise<ChatMessage | null> {
  if (opts?.regenerate && conversationType !== "coach") {
    throw new RegenerateTargetError();
  }
  return db.transaction(async (tx) => {
    // Advisory lock per user to serialize concurrent generation attempts.
    await lockUser(tx, userId);

    // Enforce conversation ownership inside the tx so storage is safe to
    // call from any route, not just the ones that pre-check via
    // `getChatConversation(id, userId)`. Without this, a malicious caller
    // who forged `userId` would lock their own advisory slot while writing
    // into another user's conversation. (H11 — 2026-04-18.)
    const ownership = await tx
      .select({ id: chatConversations.id })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.id, conversationId),
          eq(chatConversations.userId, userId),
        ),
      )
      .limit(1);
    if (ownership.length === 0) {
      return null;
    }

    // The claim this message records once it is inserted.
    let claimKind: MessageClaimKind;

    // For remix conversations, only the first user message counts against the
    // shared recipe generation quota. Subsequent messages are free refinements.
    if (conversationType === "remix") {
      // Check if this conversation already has a user message (i.e., not the first)
      const existingMsgResult = await tx
        .select({ count: sql<number>`count(*)` })
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.conversationId, conversationId),
            eq(chatMessages.role, "user"),
          ),
        );
      const hasExistingMessage = Number(existingMsgResult[0]?.count ?? 0) > 0;

      if (!hasExistingMessage) {
        // First message — check the shared recipe generation quota
        // (recipe + finder Generate + remix; chat-quota.ts).
        const totalGenerations = await countRecipeGenerationsToday(tx, userId);

        if (totalGenerations >= dailyLimit) {
          return null;
        }
      }
      // Refinements are free, up to a daily bound: each one is a full
      // generation with a picture (audit 2026-11-24, M48).
      if (
        hasExistingMessage &&
        (await countMessageClaimsToday(tx, userId, "remix_refinement")) >=
          dailyLimit * REMIX_REFINEMENTS_PER_GENERATION
      ) {
        return null;
      }
      claimKind = hasExistingMessage ? "remix_refinement" : "remix_generation";
    } else if (conversationType === "recipe") {
      // Recipe messages share one quota with finder Generates and remix
      // conversations (chat-quota.ts).
      const totalGenerations = await countRecipeGenerationsToday(tx, userId);

      if (totalGenerations >= dailyLimit) {
        return null;
      }
      claimKind = "recipe_message";
    } else {
      // A Regenerate's target is checked first, before any write.
      const freeRedo = opts?.regenerate
        ? await checkRegenerateTarget(
            tx,
            userId,
            conversationId,
            opts.regenerate.messageId,
            content,
            opts.regenerate.free,
          )
        : false;
      if (!freeRedo) {
        // Coach: the same count as a finder tap (chat-quota.ts).
        const currentCount = await countCoachMessagesToday(tx, userId, {
          excludeFinderTaps: opts?.excludeFinderTaps === true,
        });
        if (currentCount >= dailyLimit) {
          return null;
        }
      }
      claimKind = freeRedo ? "coach_regenerate" : "coach_message";
    }

    if (opts?.regenerate) {
      await removeRegeneratedTurn(
        tx,
        userId,
        conversationId,
        opts.regenerate.messageId,
      );
    }

    if (opts?.openingBrief) {
      // lockUser above serializes this user's sends, so the empty check holds.
      const [existing] = await tx
        .select({ id: chatMessages.id })
        .from(chatMessages)
        .where(eq(chatMessages.conversationId, conversationId))
        .limit(1);
      if (!existing) {
        await insertChatMessage(tx, {
          conversationId,
          role: "assistant",
          content: opts.openingBrief.content,
          metadata: opts.openingBrief.metadata,
          // Both rows would get the transaction's start time; a sort on
          // createdAt alone (the data export) must still put the brief first.
          createdAt: sql`CURRENT_TIMESTAMP - interval '1 millisecond'`,
        });
        await tx
          .update(pendingReminders)
          .set({ acknowledgedAt: new Date() })
          .where(
            and(
              eq(pendingReminders.userId, userId),
              isNull(pendingReminders.acknowledgedAt),
            ),
          );
      }
    }

    const message = await insertChatMessage(tx, {
      conversationId,
      role: "user",
      content,
      metadata: opts?.userMetadata ?? null,
    });

    await recordMessageClaim(tx, userId, message.id, claimKind);

    // Update conversation timestamp atomically
    await tx
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(eq(chatConversations.id, conversationId));

    return message;
  });
}
