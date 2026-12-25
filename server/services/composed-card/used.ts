/**
 * What a composed card's saving buttons did, in words, and which were used
 * when a saved card is read back.
 */
import { z } from "zod";
import type { ChatMessage, CoachWriteCard } from "@shared/schema";
import type { ComposedUsed } from "@shared/schemas/composed-card";
import { civilDateString } from "../../lib/civil-date";
import { storage } from "../../storage";
import { undoWindowOpen } from "../../storage/coach-write-cards";
import { groceryReceipt } from "../write-cards/grocery";
import { readCardPayload } from "../write-cards/payload";
import { dayWords } from "./day-words";

/** The row behind "Log again": the names, for its receipt. */
export const logAgainPayloadSchema = z.object({
  names: z.array(z.string()).min(1),
});

/**
 * The receipt for the Coach, which reads it on any later day: with the date
 * of the meal, or of the save, where a person reads "tomorrow".
 */
function datedReceiptFor(card: CoachWriteCard, tz: string): string {
  const row =
    card.kind === "plan" ? readCardPayload(card, "plan")?.rows[0] : undefined;
  if (row) {
    return `${row.recipe.title} is planned for ${row.plannedDate} ${row.mealType}`;
  }
  const saved = civilDateString(card.savedAt ?? card.createdAt, tz);
  return `${receiptFor(card, saved)}, on ${saved}`;
}

function receiptFor(card: CoachWriteCard, today: string): string {
  if (card.kind === "plan") {
    const row = readCardPayload(card, "plan")?.rows[0];
    if (row) {
      return `${row.recipe.title} is planned for ${dayWords(row.plannedDate, today)}`;
    }
  }
  if (card.kind === "grocery") return groceryReceipt(card).replace(/^✓ /, "");
  if (card.kind === "food") {
    const { data } = logAgainPayloadSchema.safeParse(card.payload);
    if (data) {
      const [name, ...more] = data.names;
      return more.length === 0
        ? `Logged ${name} again`
        : `Logged ${data.names.length} items again`;
    }
  }
  return "Saved";
}

/** Null for a row no composed card's button made. */
export function usedOf(
  card: CoachWriteCard,
  tz: string,
  now: Date,
  exactDates = false,
): ComposedUsed | null {
  const from = card.savedRefs?.composed;
  if (!from) return null;
  return {
    buttonId: from.buttonId,
    choice: from.choice,
    cardId: card.id,
    receipt: exactDates
      ? datedReceiptFor(card, tz)
      : receiptFor(card, civilDateString(now, tz)),
    canUndo: undoWindowOpen(card, now),
  };
}

const blocksOf = (m: ChatMessage): unknown[] => {
  const { blocks } = (m.metadata ?? {}) as { blocks?: unknown };
  return Array.isArray(blocks) ? blocks : [];
};
const isComposed = (b: unknown): b is Record<string, unknown> =>
  typeof b === "object" &&
  b !== null &&
  "type" in b &&
  b.type === "composed_card";

/**
 * Marks each composed card's used buttons, so a reopened chat shows the
 * receipt and not the button. One read, and none with no such card.
 */
export async function withUsedButtons(
  messages: ChatMessage[],
  userId: string,
  tz: string,
  {
    now = new Date(),
    exactDates,
  }: {
    now?: Date;
    /** Receipts for the Coach, with dates where a person reads "tomorrow". */
    exactDates?: boolean;
  } = {},
): Promise<ChatMessage[]> {
  const holding = messages.filter((m) => blocksOf(m).some(isComposed));
  if (holding.length === 0) return messages;
  const saves = await storage.getComposedSaves(userId, [
    ...new Set(holding.map((m) => m.conversationId)),
  ]);
  if (saves.length === 0) return messages;
  const used = Map.groupBy(
    saves,
    ({ savedRefs }) =>
      `${savedRefs?.composed?.messageId}:${savedRefs?.composed?.blockIndex}`,
  );
  return messages.map((m) => {
    const blocks = blocksOf(m);
    if (!blocks.some((b, i) => isComposed(b) && used.has(`${m.id}:${i}`))) {
      return m;
    }
    return {
      ...m,
      metadata: {
        ...(m.metadata as Record<string, unknown>),
        blocks: blocks.map((b, i) => {
          const cards = used.get(`${m.id}:${i}`);
          return isComposed(b) && cards
            ? {
                ...b,
                used: cards.flatMap(
                  (c) => usedOf(c, tz, now, exactDates) ?? [],
                ),
              }
            : b;
        }),
      },
    };
  });
}
