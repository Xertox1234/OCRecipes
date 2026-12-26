// server/storage/chat-quota.ts
// Daily recipe-generation quota and recipe-finder claims (spec 2026-09-28 §6).
// Split from chat.ts (over the 500-line storage threshold); chat.ts imports
// lockUser + countRecipeGenerationsToday from here, never the reverse.
import {
  type ChatMessage,
  chatConversations,
  chatMessages,
  recipeFinderClaims,
} from "@shared/schema";
import { db } from "../db";
import { eq, and, asc, gt, gte, lt, sql, inArray, desc } from "drizzle-orm";
import { quotaDayBounds } from "./quota-day";
import { RegenerateTargetError } from "./chat-errors";
import { insertChatMessage } from "./chat-search-lines";

export type ChatTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Per-user advisory lock serializing every quota-checked chat write.
 * hashtextextended returns a 64-bit bigint, eliminating the ~65k-user
 * birthday-collision risk of the 32-bit hashtext() form (L31).
 */
export const lockUser = (tx: ChatTx, userId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);

/**
 * Today's recipe generations — the ONE count the legacy recipe/remix path and
 * the recipe finder's Generate step both enforce (spec §6):
 *   A: user rows in recipe conversations that are not finder-step rows
 *   B: finder Generate claims today (recipe or coach) — recipe_finder_claims,
 *      so deleting the row or its conversation never hands the slot back
 *   C: distinct remix conversations with a user row, created today
 * Legs A and C count rows, and are never below the message claims recorded
 * today (`recordMessageClaim`), so a delete does not lower them. Day bounds
 * are the user's stored-timezone day (`quotaDayBounds`) — the paths share one bucket.
 */
export async function countRecipeGenerationsToday(
  tx: ChatTx,
  userId: string,
): Promise<number> {
  const { startOfDay, endOfDay } = await quotaDayBounds(tx, userId);
  const today = and(
    eq(chatConversations.userId, userId),
    eq(chatMessages.role, "user"),
    gte(chatMessages.createdAt, startOfDay),
    lt(chatMessages.createdAt, endOfDay),
  );
  // One query at a time: a transaction has one connection, and pg@9 removes
  // the queue that today lets Promise.all'd queries share it.
  const legacyRecipeRows = await tx
    .select({ count: sql<number>`count(*)` })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        today,
        eq(chatConversations.type, "recipe"),
        sql`coalesce(${chatMessages.metadata}->>'finderInput', 'false') <> 'true'`,
      ),
    );
  const claimedGenerations = await countClaimsToday(
    tx,
    userId,
    "recipe_generation",
  );
  const remixConvCount = await tx
    .select({ count: sql<number>`count(DISTINCT ${chatConversations.id})` })
    .from(chatConversations)
    .innerJoin(
      chatMessages,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatConversations.userId, userId),
        eq(chatConversations.type, "remix"),
        eq(chatMessages.role, "user"),
        gte(chatConversations.createdAt, startOfDay),
        lt(chatConversations.createdAt, endOfDay),
      ),
    );
  // Each of the two row-based legs is also never below the claims its
  // messages recorded today, so deleting a message or its conversation does
  // not hand the slot back (audit 2026-11-24, H4). The remix claim is dated
  // by its first message, so a conversation created on an earlier day counts
  // on the day it is used (M48).
  const recipeMessages = Math.max(
    Number(legacyRecipeRows[0]?.count ?? 0),
    await countClaimsToday(tx, userId, "recipe_message"),
  );
  const remixGenerations = Math.max(
    Number(remixConvCount[0]?.count ?? 0),
    await countClaimsToday(tx, userId, "remix_generation"),
  );
  return recipeMessages + claimedGenerations + remixGenerations;
}

export type FinderUserMessageResult =
  | { status: "created"; message: ChatMessage }
  | { status: "duplicate" }
  | { status: "limit_reached" };

/**
 * A recipe-finder user row (typed request or button tap). Never counted as a
 * recipe generation (`finderInput`). A button tap's flowId is recorded so a
 * repeated tap on the same flow is a duplicate — checked under the same
 * per-user advisory lock every chat write takes, so concurrent double taps
 * serialize. Coach taps also enforce the Coach Pro message limit.
 */
export async function createFinderUserMessage(
  conversationId: number,
  userId: string,
  content: string,
  opts: {
    action?: { flowId: string; type: string };
    coachDailyLimit?: number;
  } = {},
): Promise<FinderUserMessageResult> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const owned = await tx
      .select({ id: chatConversations.id })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.id, conversationId),
          eq(chatConversations.userId, userId),
        ),
      )
      .limit(1);
    if (owned.length === 0) throw new Error("Conversation not found");

    if (opts.action) {
      const dup = await tx
        .select({ id: chatMessages.id })
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.conversationId, conversationId),
            eq(chatMessages.role, "user"),
            sql`${chatMessages.metadata}->'finderAction'->>'flowId' = ${opts.action.flowId}`,
          ),
        )
        .limit(1);
      if (dup.length > 0) return { status: "duplicate" as const };
    }

    if (opts.coachDailyLimit !== undefined) {
      // A tap always counts against itself, whatever the offer flag.
      const used = await countCoachMessagesToday(tx, userId, {
        excludeFinderTaps: false,
      });
      if (used >= opts.coachDailyLimit) {
        return { status: "limit_reached" as const };
      }
    }

    const message = await insertChatMessage(tx, {
      conversationId,
      role: "user",
      content,
      metadata: {
        finderInput: true,
        ...(opts.action ? { finderAction: opts.action } : {}),
      },
    });
    // A tap that was checked against the Coach limit records its own claim,
    // so deleting it does not hand the slot back.
    if (opts.coachDailyLimit !== undefined) {
      await recordMessageClaim(tx, userId, message.id, "coach_tap");
    }
    await tx
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(eq(chatConversations.id, conversationId));
    return { status: "created" as const, message };
  });
}

/**
 * A claim recorded for a quota-checked user message itself (audit
 * 2026-11-24, H4): the daily limits used to count live rows, so deleting a
 * message or its conversation handed the slot back. `message_id` goes null
 * when the row is deleted and the claim stays.
 */
export type MessageClaimKind =
  | "coach_message"
  /** A Coach finder button tap, counted only when taps count (see below). */
  | "coach_tap"
  /**
   * A free Regenerate's resent question (`checkRegenerateTarget`). Never
   * counted: the replaced question's `coach_message` claim stays and keeps
   * the slot. It only records that the row was a free redo.
   */
  | "coach_regenerate"
  | "recipe_message"
  | "remix_generation"
  | "remix_refinement";

const MESSAGE_CLAIM_KINDS: MessageClaimKind[] = [
  "coach_message",
  "coach_tap",
  "coach_regenerate",
  "recipe_message",
  "remix_generation",
  "remix_refinement",
];

/**
 * A Coach Regenerate's target, inside the caller's locked transaction
 * (owner decision 2026-11-30: Regenerate is free). The target must be the
 * user's own latest question in this conversation, typed (not a finder
 * row), with the same text as the resend — otherwise it throws
 * `RegenerateTargetError` and nothing is changed: a different text would
 * make the free redo a free new question.
 *
 * Returns true when the redo is free: `allowFree` (the caller's tier rule)
 * and the target holds a `coach_message` claim from today. That claim stays
 * (its row goes, `message_id` goes null) and keeps counting, and the resent
 * row gets only the uncounted `coach_regenerate` marker — so a redo of a
 * redo is not free, and refunding or deleting the redo hands nothing back.
 */
export async function checkRegenerateTarget(
  tx: ChatTx,
  userId: string,
  conversationId: number,
  messageId: number,
  content: string,
  allowFree: boolean,
): Promise<boolean> {
  const [latest] = await tx
    .select({
      id: chatMessages.id,
      content: chatMessages.content,
      metadata: chatMessages.metadata,
    })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        eq(chatConversations.userId, userId),
        eq(chatConversations.type, "coach"),
        eq(chatMessages.role, "user"),
      ),
    )
    .orderBy(desc(chatMessages.id))
    .limit(1);
  const finderRow =
    (latest?.metadata as { finderInput?: unknown } | null)?.finderInput ===
    true;
  if (
    !latest ||
    latest.id !== messageId ||
    latest.content !== content ||
    finderRow
  ) {
    throw new RegenerateTargetError();
  }
  if (!allowFree) return false;
  const { startOfDay, endOfDay } = await quotaDayBounds(tx, userId);
  const [claim] = await tx
    .select({ id: recipeFinderClaims.id })
    .from(recipeFinderClaims)
    .where(
      and(
        eq(recipeFinderClaims.userId, userId),
        eq(recipeFinderClaims.messageId, messageId),
        eq(recipeFinderClaims.kind, "coach_message"),
        gte(recipeFinderClaims.createdAt, startOfDay),
        lt(recipeFinderClaims.createdAt, endOfDay),
      ),
    )
    .limit(1);
  return claim !== undefined;
}

/** The exchange a Regenerate replaces: from its question up to the new one. */
export interface ReplacedExchange {
  from: number;
  /** The question asked again; not part of it. */
  before: number;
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
    const [next] = await tx
      .select({ role: chatMessages.role })
      .from(chatMessages)
      .where(and(inChat, gt(chatMessages.id, before)))
      .orderBy(asc(chatMessages.id))
      .limit(1);
    if (next?.role !== "assistant") {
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

/**
 * Today's Coach claims: typed messages, plus button taps unless the caller
 * leaves taps out of the limit (`excludeFinderTaps`, the offer flag). The
 * floor under both Coach row counts, so the two always agree on what counts.
 */
export async function countCoachClaimsToday(
  tx: ChatTx,
  userId: string,
  opts: { includeTaps: boolean },
): Promise<number> {
  const typedCount = await countClaimsToday(tx, userId, "coach_message");
  if (!opts.includeTaps) return typedCount;
  return typedCount + (await countClaimsToday(tx, userId, "coach_tap"));
}

/**
 * Today's Coach messages for the daily limit: the user's rows in Coach chats
 * within their quota day, never below today's claims (a deleted row keeps
 * its slot, audit 2026-11-24 H4). `excludeFinderTaps` leaves finder taps out
 * (the offer flag: only typed messages count). The one count for the typed
 * and the tap paths, so they always agree on the limit (L137).
 */
export async function countCoachMessagesToday(
  tx: ChatTx,
  userId: string,
  opts: { excludeFinderTaps: boolean },
): Promise<number> {
  const { startOfDay, endOfDay } = await quotaDayBounds(tx, userId);
  const [row] = await tx
    .select({ count: sql<number>`count(*)` })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatConversations.userId, userId),
        eq(chatConversations.type, "coach"),
        eq(chatMessages.role, "user"),
        gte(chatMessages.createdAt, startOfDay),
        lt(chatMessages.createdAt, endOfDay),
        opts.excludeFinderTaps
          ? sql`coalesce(${chatMessages.metadata}->>'finderInput', 'false') <> 'true'`
          : undefined,
      ),
    );
  return Math.max(
    Number(row?.count ?? 0),
    await countCoachClaimsToday(tx, userId, {
      includeTaps: !opts.excludeFinderTaps,
    }),
  );
}

type ClaimKind = "recipe_generation" | "spoonacular_search" | MessageClaimKind;

/**
 * Free refinements per counted remix generation, as a daily bound across
 * conversations: with a limit of 20 generations, 100 refinements a day.
 * Each refinement runs a full generation and a picture, so "free" cannot
 * mean unbounded (M48). The per-conversation-quota design expects 3-5.
 */
export const REMIX_REFINEMENTS_PER_GENERATION = 5;

/** Today's claims of one message kind, inside the caller's locked transaction. */
export const countMessageClaimsToday = (
  tx: ChatTx,
  userId: string,
  kind: MessageClaimKind,
): Promise<number> => countClaimsToday(tx, userId, kind);

/**
 * Records the claim for a user message the caller has just inserted in this
 * transaction (so ownership is already established).
 */
export async function recordMessageClaim(
  tx: ChatTx,
  userId: string,
  messageId: number,
  kind: MessageClaimKind,
): Promise<void> {
  await tx
    .insert(recipeFinderClaims)
    .values({ userId, kind, messageId })
    .onConflictDoNothing({
      target: [recipeFinderClaims.messageId, recipeFinderClaims.kind],
    });
}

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

async function countClaimsToday(
  tx: ChatTx,
  userId: string,
  kind: ClaimKind,
): Promise<number> {
  const { startOfDay, endOfDay } = await quotaDayBounds(tx, userId);
  const [row] = await tx
    .select({ count: sql<number>`count(*)` })
    .from(recipeFinderClaims)
    .where(
      and(
        eq(recipeFinderClaims.userId, userId),
        eq(recipeFinderClaims.kind, kind),
        gte(recipeFinderClaims.createdAt, startOfDay),
        lt(recipeFinderClaims.createdAt, endOfDay),
      ),
    );
  return Number(row?.count ?? 0);
}

/**
 * Records a claim on the user's own user row, inside the caller's locked
 * transaction. Returns false if no such row. A repeated claim on the same
 * row and kind is recorded once, as the old metadata marker was.
 */
async function recordClaim(
  tx: ChatTx,
  userId: string,
  messageId: number,
  kind: ClaimKind,
): Promise<boolean> {
  const own = await tx
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatMessages.id, messageId),
        eq(chatMessages.role, "user"),
        eq(chatConversations.userId, userId),
      ),
    )
    .limit(1);
  if (own.length === 0) return false;
  await tx
    .insert(recipeFinderClaims)
    .values({ userId, kind, messageId })
    .onConflictDoNothing({
      target: [recipeFinderClaims.messageId, recipeFinderClaims.kind],
    });
  return true;
}

/**
 * Atomically check the 20/day recipe generation limit and record this
 * Generate against it (lock → count → record, one transaction — the
 * createChatMessageWithLimitCheck precedent). Both chats call this.
 */
export async function claimRecipeGeneration(
  userId: string,
  messageId: number,
  dailyLimit: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    if ((await countRecipeGenerationsToday(tx, userId)) >= dailyLimit) {
      return false;
    }
    return recordClaim(tx, userId, messageId, "recipe_generation");
  });
}

/** D9: DB-backed per-user Spoonacular list-search cap (never in-memory). */
export async function claimSpoonacularSearch(
  userId: string,
  messageId: number,
  dailyCap: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    if (
      (await countClaimsToday(tx, userId, "spoonacular_search")) >= dailyCap
    ) {
      return false;
    }
    return recordClaim(tx, userId, messageId, "spoonacular_search");
  });
}
