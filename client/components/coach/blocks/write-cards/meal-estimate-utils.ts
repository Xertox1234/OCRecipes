/**
 * Coach v2 meal estimate card (Phase 3, PR 4): the words and edits behind a
 * meal photo's food card shown as an estimate.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import type { ReceiptParts } from "@/components/kit/receipt-utils";
import { bigNumber, foodCounts } from "@shared/lib/coach-write-card-math";
import type {
  FoodCardEdits,
  FoodCardPayload,
  WriteCardBlock,
} from "@shared/schemas/coach-write-cards";

/** A food card read from a meal photo: drawn as an estimate in the new home. */
export function isMealEstimateCard(block: WriteCardBlock): boolean {
  return (
    block.kind === "food" &&
    (block.payload as FoodCardPayload).fromPhoto === true
  );
}

/** "680 to 930 cal" on screen, "680 to 930 calories" aloud. */
export function rangeText(r: { low: number; high: number }): {
  text: string;
  spoken: string;
} {
  const range = `${bigNumber(r.low)} to ${bigNumber(r.high)}`;
  return { text: `${range} cal`, spoken: `${range} calories` };
}

/** Tapping a food's chip: out of the meal, or back in at its own count. */
export function toggleFood(
  p: FoodCardPayload,
  e: FoodCardEdits,
  index: number,
): number[] {
  const counts = foodCounts(p, e);
  return counts.map((c, i) =>
    i !== index ? c : c > 0 ? 0 : Math.max(1, p.items[i].count),
  );
}

const PORTION_WORDS: Record<number, string> = {
  0.5: "Half",
  1: "As shown",
  2: "Double",
};

/** The word under a portion's dot, where it has one. */
export function portionWord(portion: number): string | undefined {
  return PORTION_WORDS[portion];
}

/** The portion slider's reading. */
export function portionText(portion: number): string {
  return portionWord(portion) ?? `${portion}×`;
}

const PORTION_SPOKEN: Record<number, string> = {
  0.5: "Half a serving",
  0.75: "Three quarters of a serving",
  1: "One serving",
  1.25: "One and a quarter servings",
  1.5: "One and a half servings",
  1.75: "One and three quarter servings",
  2: "Two servings",
};

/** The same in words, for a screen reader. */
export function portionSpoken(portion: number): string {
  return PORTION_SPOKEN[portion] ?? `${portion} servings`;
}

/** The line a "Just curious" card folds into. */
export function curiousReceipt(r: { low: number; high: number }): ReceiptParts {
  const { text, spoken } = rangeText(r);
  return {
    action: "Estimated, not logged",
    detail: text,
    spokenDetail: spoken,
  };
}
