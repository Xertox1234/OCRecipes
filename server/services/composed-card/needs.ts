/**
 * A recipe's ingredients against the pantry, for a number of people. The card,
 * its re-read when the counter moves, and the button that buys them all count
 * here, so the button adds what its words say.
 */
import {
  COMPOSED_LIST_MAX_ROWS,
  type ComposedLeaf,
  type ComposedNamedRecipe,
  type ComposedRecipeRef,
} from "@shared/schemas/composed-card";
import { cutText } from "../../lib/cut-text";
import { roundQuantity } from "../grocery-generation";
import { matchKey, pantryVerdict } from "../pantry-deduction";
import { cardName, type ComposedSources, type RecipeSource } from "./sources";

export const refOf = ({ recipe }: RecipeSource): ComposedRecipeRef => ({
  source: recipe.source,
  id: recipe.id,
});

/** For a part that shows the recipe's numbers: they need its name beside them. */
export const namedOf = (source: RecipeSource): ComposedNamedRecipe => ({
  ...refOf(source),
  title: source.recipe.title,
});

const STATE = { covered: "have", unsure: "check", buy: "need" } as const;

export interface NeedRow {
  name: string;
  /** As the recipe has it. */
  quantity: number | null;
  unit: string | null;
  state: (typeof STATE)[keyof typeof STATE];
  /** For the people asked about. */
  amount: number | null;
}

export function needsFor(
  source: RecipeSource,
  people: number | null,
  pantry: ComposedSources["pantry"],
): NeedRow[] {
  const scale = people && source.servings ? people / source.servings : 1;
  return (source.ingredients ?? []).map((item) => {
    const amount =
      item.quantity === null ? null : roundQuantity(item.quantity * scale);
    const verdict = pantryVerdict(
      { quantity: amount === null ? null : String(amount), unit: item.unit },
      pantry.get(matchKey(item.name)) ?? [],
    );
    return {
      name: cardName(item.name),
      quantity: item.quantity,
      unit: item.unit && cutText(item.unit, 50),
      state: STATE[verdict],
      amount,
    };
  });
}

export const needsPart = (
  source: RecipeSource,
  people: number | null,
  rows: NeedRow[],
): Extract<ComposedLeaf, { part: "needs" }> => ({
  part: "needs",
  recipe: namedOf(source),
  servings: source.servings,
  people,
  rows: rows
    .slice(0, COMPOSED_LIST_MAX_ROWS)
    .map(({ name, quantity, unit, state }) => ({
      name,
      quantity,
      unit,
      state,
    })),
});

/**
 * As on the plan card, an item the pantry can't be judged on is bought:
 * leaving out one that is needed costs more.
 */
export const toBuy = (rows: NeedRow[]) =>
  rows.filter((r) => r.state !== "have");

/** As many as a grocery card holds. */
export const GROCERY_MAX_ITEMS = 40;

/** The words of a button that buys them. */
export function groceryWords(rows: NeedRow[]): { label: string; off?: true } {
  const { length } = toBuy(rows);
  if (length === 0) return { label: "Nothing to buy", off: true };
  if (length > GROCERY_MAX_ITEMS) {
    return { label: "Too many items to add at once", off: true };
  }
  return {
    label: `Add ${length} ${length === 1 ? "item" : "items"} to groceries`,
  };
}
