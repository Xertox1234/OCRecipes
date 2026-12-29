/**
 * Coach v2 meal estimate (Phase 3): a meal photo's food card shown as a
 * calorie range, with a whole-meal portion and a cooking-oil question.
 * Shared so the card and the save agree on every number.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import type {
  FoodCardEdits,
  FoodCardPayload,
} from "../schemas/coach-write-cards";

/** The portion slider's stops: half the meal to double, in quarters. */
export const PORTION_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * Cooking oil, from a fixed value rather than a guess: one teaspoon of
 * vegetable or olive oil (USDA FoodData Central: 1 tbsp = 119 kcal, 13.5 g
 * fat). "A little" is a teaspoon, "a lot" a tablespoon.
 */
export const COOKING_OIL = {
  perTeaspoon: { calories: 40, protein: 0, carbs: 0, fat: 4.5 },
  little: { servings: 1, label: "A little" },
  lot: { servings: 3, label: "A lot" },
} as const;

export type CookingOil = NonNullable<FoodCardEdits["cookingOil"]>;

/** Teaspoons of oil for an answer (none: 0). */
export function oilTeaspoons(oil: CookingOil | undefined): number {
  return oil === "little" || oil === "lot" ? COOKING_OIL[oil].servings : 0;
}

/**
 * How far either side of an item's calories its range runs, as a share:
 * 10% when the photo model was sure, up to 40% when it was not. An item
 * with no confidence gets the middle.
 */
export function itemSpread(confidence: number | undefined): number {
  const c =
    confidence === undefined ? 0.5 : Math.min(1, Math.max(0, confidence));
  return 0.1 + 0.3 * (1 - c);
}

const toTen = (n: number) => Math.round(n / 10) * 10;

/** The meal's calories as a range, rounded to tens, with the user's edits. */
export function mealEstimateRange(
  payload: FoodCardPayload,
  edits: FoodCardEdits,
): { low: number; high: number } {
  const portion = edits.portion ?? 1;
  const counts = payload.items.map(
    (item, i) => edits.counts?.[i] ?? item.count,
  );
  // Oil alone is nothing to log, as in foodTotal (the save refuses it).
  if (counts.every((c) => c === 0)) return { low: 0, high: 0 };
  let low = 0;
  let high = 0;
  payload.items.forEach((item, i) => {
    const count = counts[i];
    const kcal = item.perUnit.calories * count * portion;
    const spread = itemSpread(item.confidence);
    low += kcal * (1 - spread);
    high += kcal * (1 + spread);
  });
  const oil = oilTeaspoons(edits.cookingOil) * COOKING_OIL.perTeaspoon.calories;
  return { low: toTen(low + oil), high: toTen(high + oil) };
}
