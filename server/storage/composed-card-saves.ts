import { and, eq, inArray, sql } from "drizzle-orm";
import {
  chatConversations,
  chatMessages,
  coachWriteCards,
  dailyLogs,
  mealPlanRecipes,
  scannedItems,
  type ChatMessage,
  type CoachWriteCard,
  type CoachWriteCardSavedRefs,
} from "@shared/schema";
import { db } from "../db";
import type { WriteCardTx } from "./coach-write-cards";
import { holdUser } from "./helpers";
import { createScannedItemWithLog } from "./nutrition";

/**
 * What the buttons on a card the Coach put together save (Coach v2 Phase 5).
 * Each save is a `coach_write_cards` row that starts as saved, pointing at its
 * button in `savedRefs.composed`. It is never live: it is not a card of its
 * own in the chat.
 */
export type ComposedSaveKey = NonNullable<CoachWriteCardSavedRefs["composed"]>;

/** A reply in one of the user's own chats. */
export async function getOwnReply(
  messageId: number,
  userId: string,
): Promise<ChatMessage | undefined> {
  const [row] = await db
    .select({ message: chatMessages })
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
    );
  return row?.message;
}

const isComposedSave = (userId: string, conversationIds: number[]) =>
  and(
    eq(coachWriteCards.userId, userId),
    // There is an index on the conversation, none on the pointer.
    inArray(coachWriteCards.conversationId, conversationIds),
    eq(coachWriteCards.status, "saved"),
    sql`${coachWriteCards.savedRefs} ? 'composed'`,
  );

export async function getComposedSave(
  userId: string,
  conversationId: number,
  key: ComposedSaveKey,
  executor: Pick<typeof db, "select"> = db,
): Promise<CoachWriteCard | undefined> {
  const [card] = await executor
    .select()
    .from(coachWriteCards)
    .where(
      and(
        isComposedSave(userId, [conversationId]),
        sql`${coachWriteCards.savedRefs} -> 'composed' = ${JSON.stringify(key)}::jsonb`,
      ),
    );
  return card;
}

/** Every use of a button in these chats that still stands. */
export async function getComposedSaves(
  userId: string,
  conversationIds: number[],
): Promise<CoachWriteCard[]> {
  if (conversationIds.length === 0) return [];
  return db
    .select()
    .from(coachWriteCards)
    .where(isComposedSave(userId, conversationIds));
}

/**
 * Runs a button's save once. The lock on the message makes a second tap wait
 * and then find the first one's row. Undefined when the message went in the
 * meantime. A throw from `perform` leaves nothing behind.
 */
export async function saveFromComposedCard(
  input: {
    userId: string;
    conversationId: number;
    kind: "food" | "grocery" | "plan";
    payload: Record<string, unknown>;
    key: ComposedSaveKey;
  },
  perform: (
    tx: WriteCardTx,
    card: CoachWriteCard,
  ) => Promise<CoachWriteCardSavedRefs>,
): Promise<
  { status: "saved" | "already_saved"; card: CoachWriteCard } | undefined
> {
  const { key, ...row } = input;
  return db.transaction(async (tx) => {
    await holdUser(tx, input.userId);
    const [message] = await tx
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .innerJoin(
        chatConversations,
        eq(chatMessages.conversationId, chatConversations.id),
      )
      .where(
        and(
          eq(chatMessages.id, key.messageId),
          eq(chatMessages.conversationId, input.conversationId),
          eq(chatConversations.userId, input.userId),
        ),
      )
      .for("update", { of: chatMessages });
    if (!message) return undefined;
    const earlier = await getComposedSave(
      input.userId,
      input.conversationId,
      key,
      tx,
    );
    if (earlier) return { status: "already_saved", card: earlier };

    const [inserted] = await tx
      .insert(coachWriteCards)
      .values({ ...row, status: "saved", edits: {} })
      .returning();
    const refs = await perform(tx, inserted);
    const [card] = await tx
      .update(coachWriteCards)
      .set({
        savedRefs: { ...refs, composed: key },
        // JS time, not now(): see saveWriteCard.
        savedAt: new Date(),
      })
      .where(eq(coachWriteCards.id, inserted.id))
      .returning();
    return { status: "saved", card };
  });
}

type LoggedEntry = {
  item: Parameters<typeof createScannedItemWithLog>[0];
  servings: string | null;
  mealType: string | null;
};

/**
 * Logged entries as they were eaten, to log again. Those deleted since, or not
 * this user's, are missing. A recipe's figures are the ones copied when it was
 * logged. Its picture and a photo are left out: those files go with the recipe
 * and the first entry.
 */
export async function getEntriesToLogAgain(
  userId: string,
  logIds: number[],
): Promise<LoggedEntry[]> {
  if (logIds.length === 0) return [];
  const rows = await db
    .select({ log: dailyLogs, item: scannedItems, recipe: mealPlanRecipes })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .leftJoin(mealPlanRecipes, eq(dailyLogs.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        inArray(dailyLogs.id, logIds),
        sql`(${scannedItems.discardedAt} IS NULL OR ${dailyLogs.scannedItemId} IS NULL)`,
      ),
    )
    .orderBy(dailyLogs.loggedAt, dailyLogs.id);
  return rows.flatMap<LoggedEntry>(({ log, item, recipe }) => {
    const { servings, mealType } = log;
    if (item) {
      const {
        id: _id,
        scannedAt: _scannedAt,
        discardedAt: _discardedAt,
        idempotencyKey: _key,
        photoUrl: _photoUrl,
        ...copy
      } = item;
      return [{ item: { ...copy, sourceType: "coach" }, servings, mealType }];
    }
    if (!recipe) return [];
    return [
      {
        item: {
          userId,
          productName: recipe.title,
          servingSize: "1 serving",
          calories: log.calories ?? recipe.caloriesPerServing,
          protein: log.protein ?? recipe.proteinPerServing,
          carbs: log.carbs ?? recipe.carbsPerServing,
          fat: log.fat ?? recipe.fatPerServing,
          sourceType: "coach",
        },
        servings,
        mealType,
      },
    ];
  });
}

export async function logEntriesAgain(
  tx: WriteCardTx,
  entries: LoggedEntry[],
): Promise<CoachWriteCardSavedRefs> {
  const scannedItemIds: number[] = [];
  // One after the other: a transaction has one connection.
  for (const { item, servings, mealType } of entries) {
    const made = await createScannedItemWithLog(
      item,
      { servings: servings ?? "1", mealType, source: "coach" },
      tx,
    );
    scannedItemIds.push(made.id);
  }
  return { scannedItemIds };
}
