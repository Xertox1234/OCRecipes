/**
 * Pure helpers for the Coach v2 recipe hero card (Phase 3, PR 6): the
 * preview's one-line facts, the yield chips and the scaled ingredient lines.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import { z } from "zod";

import { ownAmount, scaleIngredientQuantity } from "@/lib/serving-scale";

/** An amount or unit; older rows hold a number or nothing. */
const amountSchema = z
  .union([z.string(), z.number().transform(String)])
  .nullish()
  .transform((v) => v ?? null);

/** What the card draws from the recipe page's answer. */
const fullRecipeSchema = z.object({
  servings: z
    .number()
    .nullish()
    .transform((v) => v ?? null),
  ingredients: z.array(
    z.object({ name: z.string(), quantity: amountSchema, unit: amountSchema }),
  ),
  instructions: z.array(z.string()),
});

export type FullRecipe = z.infer<typeof fullRecipeSchema>;

/**
 * Checked at render, not in a `queryFn`: the query's cache is shared with the
 * recipe page and cook mode, which read more of it. Null: not a recipe.
 */
export function readFullRecipe(data: unknown): FullRecipe | null {
  const parsed = fullRecipeSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** The facts the recipe states; one it doesn't (null) is left out. */
export function heroMeta(r: {
  prepTime: string | null;
  calories: number | null;
  protein: number | null;
}): { text: string; spoken: string } {
  const line = (parts: (string | false | null)[], between: string) =>
    parts.filter(Boolean).join(between);
  return {
    text: line(
      [
        r.prepTime,
        r.calories !== null && `${r.calories} kcal`,
        r.protein !== null && `${r.protein} g protein`,
      ],
      " · ",
    ),
    spoken: line(
      [
        r.prepTime,
        r.calories !== null && `${r.calories} calories`,
        r.protein !== null && `${r.protein} grams of protein`,
      ],
      ", ",
    ),
  };
}

/** Half, the recipe's own yield and double; at least one serving, no repeats. */
export function yieldChoices(servings: number | null | undefined): number[] {
  const base = servings && servings > 0 ? Math.round(servings) : 1;
  const half = Math.max(1, Math.round(base / 2));
  return [...new Set([half, base, base * 2])].sort((a, b) => a - b);
}

export function scaledIngredientLines(
  ingredients: readonly {
    name: string;
    quantity: string | null;
    unit: string | null;
  }[],
  baseServings: number,
  servings: number,
): string[] {
  const ratio = baseServings > 0 ? servings / baseServings : 1;
  return ingredients.map((i) => {
    const { scaled } = scaleIngredientQuantity(i.quantity, ratio);
    const amount =
      scaled === null || i.quantity === null
        ? i.quantity
        : ratio === 1
          ? ownAmount(i.quantity, scaled)
          : scaled;
    // As in cook mode: "2-3" stays as it is, and says so; "a pinch" needs no word.
    const unscaled =
      scaled === null && ratio !== 1 && /\p{N}/u.test(i.quantity ?? "");
    return [amount, i.unit, i.name, unscaled ? "(not adjusted)" : null]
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

/** The longest ask: a chat message may hold 2,000 characters. */
const ASK_MAX = 1900;

/**
 * `servings` null: the recipe states no yield, so the ask names none. The ask
 * carries the ingredients as the card shows them: the Coach can't look them
 * up, and would make up a list from the title.
 */
export function askAddToGroceries(
  title: string,
  servings: number | null,
  ingredients: readonly string[],
): string {
  const yieldText =
    servings == null
      ? ""
      : ` (${servings} ${servings === 1 ? "serving" : "servings"})`;
  let ask = `Add the ingredients for "${title}"${yieldText} to my grocery list:`;
  for (const [i, line] of ingredients.entries()) {
    const next = `${ask}\n- ${line}`;
    if (next.length > ASK_MAX) {
      return `${ask}\nand ${ingredients.length - i} more`;
    }
    ask = next;
  }
  return ask;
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
