/**
 * What the Coach's week plan card shows (Coach v2 Phase 4, step 5).
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import { formatStat } from "@/components/kit/display-utils";
import { getAudienceLabel } from "@shared/lib/meal-plan/family";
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
  /** "Dinner · 520 cal · 25 min · for everyone · eaten". */
  detail: string;
  spoken: string;
}

export interface WeekCardDay {
  /** `YYYY-MM-DD`. */
  date: string;
  /** "Today", "Tomorrow", "Friday". */
  title: string;
  /** "3"; "2 of 3 left" and "All eaten" once a meal was eaten. */
  count: string;
  meals: WeekCardMeal[];
}

export interface WeekCard {
  /** Each day with a meal; none when no meal is left to eat. */
  days: WeekCardDay[];
  /** "9 meals over 5 days", those left to eat; null for none. */
  summary: string | null;
  /** Of the next meals to eat that have one. */
  pictures: string[];
}

const PICTURES = 3;

function dayTitle(date: string, today: string): string {
  const ms = localDate(date).getTime() - localDate(today).getTime();
  // Rounded: a day the clocks change is 23 or 25 hours long.
  const ahead = Math.round(ms / 86_400_000);
  return (
    ["Today", "Tomorrow"][ahead] ??
    localDate(date).toLocaleDateString("en-US", { weekday: "long" })
  );
}

function dayCount(meals: readonly WeekPlanMeal[]): string {
  const left = meals.filter((meal) => !meal.eaten).length;
  if (left === meals.length) return String(left);
  return left === 0 ? "All eaten" : `${left} of ${meals.length} left`;
}

function cardMeal(meal: WeekPlanMeal): WeekCardMeal {
  const type = meal.mealType.charAt(0).toUpperCase() + meal.mealType.slice(1);
  const calories = meal.calories === null ? null : formatStat(meal.calories);
  const notes = [
    // No profiles needed: the card never shows one family member's meal.
    getAudienceLabel(meal, []),
    meal.eaten ? "eaten" : null,
  ];
  const join = (parts: (string | null)[], by: string) =>
    parts.filter(Boolean).join(by);
  return {
    id: meal.id,
    name: meal.name,
    imageUrl: meal.imageUrl,
    detail: join(
      [
        type,
        calories && `${calories} cal`,
        meal.minutes ? `${meal.minutes} min` : null,
        ...notes,
      ],
      " · ",
    ),
    spoken: join(
      [
        type,
        meal.name,
        calories && `${calories} calories`,
        meal.minutes ? `${meal.minutes} minutes` : null,
        ...notes,
      ],
      ", ",
    ),
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The card's days from `today` on. A meal planned for one family member is
 * left out, as before; the full week shows it. `meals` come in the server's
 * order, by day.
 */
export function weekCardDays(
  meals: readonly WeekPlanMeal[],
  today: string,
): WeekCard {
  const byDay = new Map<string, WeekPlanMeal[]>();
  for (const meal of meals) {
    if (meal.plannedDate < today || meal.audience === "profile") continue;
    byDay.set(meal.plannedDate, [...(byDay.get(meal.plannedDate) ?? []), meal]);
  }
  const left = [...byDay.values()].flat().filter((meal) => !meal.eaten);
  if (left.length === 0) return { days: [], summary: null, pictures: [] };
  const daysLeft = new Set(left.map((meal) => meal.plannedDate)).size;
  return {
    days: [...byDay].map(([date, its]) => ({
      date,
      title: dayTitle(date, today),
      count: dayCount(its),
      meals: its.map(cardMeal),
    })),
    summary: `${plural(left.length, "meal")} over ${plural(daysLeft, "day")}`,
    // The same dish twice is one picture.
    pictures: [...new Set(left.flatMap((meal) => meal.imageUrl ?? []))].slice(
      0,
      PICTURES,
    ),
  };
}
