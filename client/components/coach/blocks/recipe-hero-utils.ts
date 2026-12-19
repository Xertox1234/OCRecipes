/**
 * Pure helpers for the Coach v2 recipe hero card (Phase 3, PR 6): the
 * preview's one-line facts, the yield chips and the scaled ingredient lines.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import { scaleIngredientQuantity } from "@/lib/serving-scale";

export function heroMeta(r: {
  prepTime: string;
  calories: number;
  protein: number;
}): { text: string; spoken: string } {
  return {
    text: `${r.prepTime} · ${r.calories} kcal · ${r.protein} g protein`,
    spoken: `${r.prepTime}, ${r.calories} calories, ${r.protein} grams of protein`,
  };
}

/** Half, the recipe's own yield and double; at least one serving, no repeats. */
export function yieldChoices(servings: number | null | undefined): number[] {
  const base = servings && servings > 0 ? Math.round(servings) : 1;
  const half = Math.max(1, Math.round(base / 2));
  return [...new Set([half, base, base * 2])].sort((a, b) => a - b);
}

export function scaledIngredientLines(
  ingredients: readonly { name: string; quantity: string; unit: string }[],
  baseServings: number,
  servings: number,
): string[] {
  const ratio = baseServings > 0 ? servings / baseServings : 1;
  return ingredients.map((i) => {
    const amount =
      ratio === 1
        ? i.quantity
        : (scaleIngredientQuantity(i.quantity, ratio).scaled ?? i.quantity);
    return [amount, i.unit, i.name]
      .map((p) => p?.trim())
      .filter(Boolean)
      .join(" ");
  });
}

/**
 * Plan and grocery adds are writes, so they go through the Coach, which
 * answers with its plan or grocery card for the user to confirm.
 */
export function askAddToPlan(title: string): string {
  return `Add "${title}" to my meal plan`;
}

/** `servings` null: the recipe states no yield, so the ask names none. */
export function askAddToGroceries(
  title: string,
  servings: number | null,
): string {
  const yieldText =
    servings == null
      ? ""
      : ` (${servings} ${servings === 1 ? "serving" : "servings"})`;
  return `Add the ingredients for "${title}"${yieldText} to my grocery list`;
}

/** The two things the recipe card can ask the Coach to do. */
export type RecipeAsk = "plan" | "groceries";
const RECIPE_ASKS: readonly RecipeAsk[] = ["plan", "groceries"];

/** The screen's "used" key for one ask of one card. */
export function recipeAskKey(blockKey: string, which: RecipeAsk): string {
  return `${blockKey}:${which}`;
}

/** Which asks of this card the screen has recorded as sent. */
export function sentRecipeAsks(
  usedKeys: ReadonlySet<string> | undefined,
  blockKey: string,
): ReadonlySet<RecipeAsk> {
  return new Set(
    RECIPE_ASKS.filter((which) => usedKeys?.has(recipeAskKey(blockKey, which))),
  );
}
