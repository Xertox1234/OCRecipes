import type { NutritionData } from "./NutritionCard";
import { toCheckableDiets } from "@shared/constants/recipe-attributes";

/**
 * The diet tags to show as plain text chips on recipe detail. Tags the
 * attribute icons check (vegetarian, vegan, gluten-free, dairy-free) appear
 * ONLY as checked icons (owner ruling 2026-10-17) — an unchecked "vegan" text
 * chip beside a hidden Vegan icon would make the claim the icon withholds.
 */
export function toDisplayedDietTags(tags: readonly string[]): string[] {
  return tags.filter((tag) => toCheckableDiets([tag]).size === 0);
}

/**
 * Formats prep and cook times into a display string.
 * Returns null if both are zero/undefined.
 */
export function formatTimeDisplay(
  prepTimeMinutes?: number | null,
  cookTimeMinutes?: number | null,
): string | null {
  const prep = prepTimeMinutes || 0;
  const cook = cookTimeMinutes || 0;
  const total = prep + cook;
  if (total === 0) return null;

  const parts = [];
  if (prep) parts.push(`${prep} min prep`);
  if (cook) parts.push(`${cook} min cook`);
  return parts.join(" · ");
}

/**
 * Parses decimal-string nutrition fields into a NutritionData object.
 * Returns null if no calories data exists.
 */
export function parseNutritionData(fields: {
  caloriesPerServing?: string | null;
  proteinPerServing?: string | null;
  carbsPerServing?: string | null;
  fatPerServing?: string | null;
}): NutritionData | null {
  if (!fields.caloriesPerServing) return null;
  return {
    calories: parseFloat(fields.caloriesPerServing),
    protein: fields.proteinPerServing
      ? parseFloat(fields.proteinPerServing)
      : undefined,
    carbs: fields.carbsPerServing
      ? parseFloat(fields.carbsPerServing)
      : undefined,
    fat: fields.fatPerServing ? parseFloat(fields.fatPerServing) : undefined,
  };
}

/**
 * Line height for recipe step text. 20.001, not 20, on purpose (QA #30).
 *
 * iOS draws a Text into a container exactly the size of its frame, and with
 * no numberOfLines the last line that fits is clipped instead of wrapped.
 * Far down a long scroll, float rounding can return a frame a hair short of
 * its measured height (43.99988 instead of 44 for a 2-line step). With a
 * whole-number line height the measured height has no slack, so the last
 * line is dropped and the one above it is cut mid-word. The extra 0.001pt
 * per line makes every step measure up to the next pixel, which absorbs the
 * rounding. Do not "clean" it back to 20.
 */
export const STEP_TEXT_LINE_HEIGHT = 20.001;

/**
 * Diet tags with repeats that differ only by case (or blanks) removed —
 * "Mediterranean" and "mediterranean" are one chip (visual QA sweep #34). The
 * first spelling the recipe used is the one kept, so the display matches the
 * source where it can.
 */
export function uniqueTagsIgnoringCase(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tag of tags) {
    const key = tag.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(tag);
  }
  return unique;
}

/**
 * About two lines of description text at phone width. A longer description
 * is clamped to two lines with a "more" toggle; a shorter one fits and gets
 * no toggle. A character budget, not a measured layout: measuring needs a
 * render pass and makes the toggle flicker in.
 */
export const DESCRIPTION_CLAMP_CHARS = 90;
/** The content width DESCRIPTION_CLAMP_CHARS was sized for. */
const DESCRIPTION_CLAMP_WIDTH = 390;

/**
 * `contentWidth` scales the budget: on a tablet the same text fits in two
 * lines, and a toggle there would change nothing.
 */
export function isLongDescription(
  description?: string | null,
  contentWidth: number = DESCRIPTION_CLAMP_WIDTH,
): boolean {
  const budget =
    (DESCRIPTION_CLAMP_CHARS * contentWidth) / DESCRIPTION_CLAMP_WIDTH;
  return (description?.length ?? 0) > budget;
}

/** A stored 0 or an unreadable value is "no calories", not a fact to show. */
export function hasCaloriesFact(
  caloriesPerServing?: number | null,
): caloriesPerServing is number {
  return (
    caloriesPerServing != null &&
    Number.isFinite(caloriesPerServing) &&
    caloriesPerServing > 0
  );
}

/** Height of the pinned Start Cooking bar above the safe area. */
export const COOK_BAR_HEIGHT = 64;

/**
 * Scroll padding that clears the pinned bar. The bar's measured height
 * includes the safe-area inset, which the screen already pads; before the
 * bar is measured, and never below it, the default height is used. The bar
 * grows with large text, so a fixed number would let it cover the last lines.
 */
export function cookBarScrollPadding(
  measuredHeight: number | null,
  bottomInset: number,
): number {
  if (measuredHeight == null) return COOK_BAR_HEIGHT;
  return Math.max(COOK_BAR_HEIGHT, measuredHeight - bottomInset);
}
