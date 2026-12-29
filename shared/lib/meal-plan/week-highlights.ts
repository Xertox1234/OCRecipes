import type { WeekPlanMeal } from "../../schemas/week-plan";

/** How many meals that card showed small, after the large one. */
const NEXT_MEALS = 3;

/** The one meal it showed for a day, if any is left to eat. */
function dayHighlight(meals: WeekPlanMeal[]): WeekPlanMeal | undefined {
  const dinners = meals.filter((m) => m.mealType === "dinner");
  // With dinner planned, the day is about dinner: once it is eaten, the card
  // moves on rather than fall back to a snack.
  return (dinners.length > 0 ? dinners : meals).find((m) => !m.eaten);
}

/**
 * The meals of the first week card (Coach v2 Phase 4), which no screen draws
 * now (`weekCardDays` is today's card): the next one to eat large, then
 * the following three days' small. One meal a day, from `today`
 * (`YYYY-MM-DD`) on. A meal planned for one family member is never one of
 * them; the full week shows it. `meals` come in the server's order, by day.
 */
export function weekHighlights(
  meals: readonly WeekPlanMeal[],
  today: string,
): { hero: WeekPlanMeal | null; next: WeekPlanMeal[] } {
  const byDay = new Map<string, WeekPlanMeal[]>();
  for (const meal of meals) {
    if (meal.plannedDate < today || meal.audience === "profile") continue;
    const day = byDay.get(meal.plannedDate);
    if (day) day.push(meal);
    else byDay.set(meal.plannedDate, [meal]);
  }
  const [hero = null, ...rest] = [...byDay.values()].flatMap(
    (day) => dayHighlight(day) ?? [],
  );
  return { hero, next: rest.slice(0, NEXT_MEALS) };
}
