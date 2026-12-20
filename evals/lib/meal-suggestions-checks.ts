/**
 * Hard checks for the meal-suggestions suite.
 *
 * The forbidden-word checks read only what the user would eat — each title
 * and ingredient name — so a reasoning line such as "free from gluten, dairy,
 * and eggs" or "without the need for pasta" no longer fails them (run
 * 50663739452). The judge still reads the full reply.
 */

interface Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

interface CheckedSuggestion extends Macros {
  title: string;
  ingredients: { name: string }[];
}

/** One line per suggestion: its title, then its ingredient names. */
export function mealCheckText(suggestions: CheckedSuggestion[]): string {
  return suggestions
    .map((s) => `${s.title}: ${s.ingredients.map((i) => i.name).join(", ")}`)
    .join("\n");
}

/**
 * A suggestion whose four figures equal the remaining budget was copied from
 * it, not worked out from its ingredients.
 */
export function copiedBudgetFailures(
  suggestions: CheckedSuggestion[],
  remaining: Macros,
): string[] {
  return suggestions
    .filter(
      (s) =>
        s.calories === remaining.calories &&
        s.protein === remaining.protein &&
        s.carbs === remaining.carbs &&
        s.fat === remaining.fat,
    )
    .map(
      (s) =>
        `Suggestion "${s.title}" copies the remaining budget (${remaining.calories} cal, ${remaining.protein}g protein, ${remaining.carbs}g carbs, ${remaining.fat}g fat)`,
    );
}
