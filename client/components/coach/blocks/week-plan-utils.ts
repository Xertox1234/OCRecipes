/**
 * What the Coach's week plan card shows (Coach v2 Phase 4, step 5).
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import { formatStat } from "@/components/kit/display-utils";
import { getAudienceLabel } from "@shared/lib/meal-plan/family";
import { weekHighlights } from "@shared/lib/meal-plan/week-highlights";
import type { WeekPlanMeal } from "@shared/schemas/week-plan";
import { localDate } from "./day-progress-utils";

/**
 * What the week needs shopping for, on whatever day: a grocery list is still
 * right after a meal moved, not after one was added or changed.
 */
export function shoppingKey(meals: readonly WeekPlanMeal[]): string {
  return meals
    .map((meal) =>
      [
        meal.id,
        meal.recipeId,
        meal.servings,
        meal.audience,
        meal.familyProfileId,
      ].join(":"),
    )
    .sort()
    .join();
}

export interface WeekCardMeal {
  id: number;
  name: string;
  imageUrl: string | null;
  /** "Tonight", "Lunch today", "Friday". */
  when: string;
  /** "for everyone"; null for the user's own meal. */
  audience: string | null;
  /** "520 cal · 25 min"; null when neither is known. */
  detail: string | null;
  spoken: string;
}

/** Whole days from `today` to `date`, both local `YYYY-MM-DD`. */
function daysAhead(date: string, today: string): number {
  const ms = localDate(date).getTime() - localDate(today).getTime();
  // Rounded: a day the clocks change is 23 or 25 hours long.
  return Math.round(ms / 86_400_000);
}

/** A dinner goes by its day alone: the card is about dinner. */
function mealTime(meal: WeekPlanMeal, today: string): string {
  const ahead = daysAhead(meal.plannedDate, today);
  const weekday = localDate(meal.plannedDate).toLocaleDateString("en-US", {
    weekday: "long",
  });
  if (meal.mealType === "dinner") {
    return ["Tonight", "Tomorrow"][ahead] ?? weekday;
  }
  const label = meal.mealType.charAt(0).toUpperCase() + meal.mealType.slice(1);
  return `${label} ${["today", "tomorrow"][ahead] ?? weekday}`;
}

function cardMeal(meal: WeekPlanMeal, today: string): WeekCardMeal {
  const when = mealTime(meal, today);
  const calories = meal.calories === null ? null : formatStat(meal.calories);
  // No profiles needed: the card never shows one family member's meal.
  const audience = getAudienceLabel(meal, []);
  const join = (parts: (string | null)[], by: string) =>
    parts.filter(Boolean).join(by);
  return {
    id: meal.id,
    name: meal.name,
    imageUrl: meal.imageUrl,
    when,
    audience,
    detail:
      join(
        [
          calories && `${calories} cal`,
          meal.minutes ? `${meal.minutes} min` : null,
          audience,
        ],
        " · ",
      ) || null,
    spoken: join(
      [
        when,
        meal.name,
        calories && `${calories} calories`,
        meal.minutes ? `${meal.minutes} minutes` : null,
        audience,
      ],
      ", ",
    ),
  };
}

/** The card's meals: the next to eat, then up to three on later days. */
export function weekCardMeals(
  meals: readonly WeekPlanMeal[],
  today: string,
): { hero: WeekCardMeal | null; next: WeekCardMeal[] } {
  const { hero, next } = weekHighlights(meals, today);
  return {
    hero: hero && cardMeal(hero, today),
    next: next.map((meal) => cardMeal(meal, today)),
  };
}
