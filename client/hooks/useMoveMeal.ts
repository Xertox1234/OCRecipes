import { useMutation, useQueryClient } from "@tanstack/react-query";
import { throwIfOffline, invalidateMealPlanItems } from "@/hooks/useMealPlan";
import { WEEK_PLAN_KEY } from "@/hooks/useWeekPlan";
import { apiRequest } from "@/lib/query-client";
import type { WeekPlanMeal, WeekPlanResponse } from "@shared/schemas/week-plan";

export interface MealMove {
  id: number;
  name: string;
  /** `YYYY-MM-DD` */
  from: string;
  to: string;
  /** An Undo: the meal goes back to the day it came from. */
  back: boolean;
}

// As the server lists them (server/storage/meal-plan-order.ts).
const DAY_ORDER = ["breakfast", "lunch", "dinner", "snack"];

/**
 * The week with one meal on another day, last among that day's meals of its
 * kind: where the server puts it, so nothing jumps when the plan is read again.
 */
export function movedMeals(
  meals: WeekPlanMeal[],
  id: number,
  to: string,
): WeekPlanMeal[] {
  const meal = meals.find((m) => m.id === id);
  if (!meal) return meals;
  const others = meals.filter((m) => m.id !== id);
  const rank = DAY_ORDER.indexOf(meal.mealType);
  const next = others.findIndex(
    (m) =>
      m.plannedDate > to ||
      (m.plannedDate === to && DAY_ORDER.indexOf(m.mealType) > rank),
  );
  others.splice(next === -1 ? others.length : next, 0, {
    ...meal,
    plannedDate: to,
  });
  return others;
}

/**
 * Moves a planned meal to another day (Coach v2 Phase 4). The week shows it
 * there at once and puts it back if the server refuses: the meal was logged
 * meanwhile (409) or is gone. Offline it fails at once, before anything
 * moves: a move that waited for a connection could undo a later change.
 */
export function useMoveMeal(options: {
  onMoved: (move: MealMove) => void;
  onFailed: (move: MealMove) => void;
}) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    onMutate: async ({ id, to }: MealMove) => {
      throwIfOffline();
      const weeks = { queryKey: WEEK_PLAN_KEY };
      await queryClient.cancelQueries(weeks);
      const before = queryClient.getQueriesData<WeekPlanResponse>(weeks);
      queryClient.setQueriesData<WeekPlanResponse>(
        weeks,
        (week) => week && { ...week, meals: movedMeals(week.meals, id, to) },
      );
      return { before };
    },
    mutationFn: ({ id, to }: MealMove) =>
      apiRequest("PATCH", `/api/meal-plan/items/${id}/date`, {
        plannedDate: to,
      }),
    onSuccess: (_res, move) => options.onMoved(move),
    onError: (_err, move, context) => {
      context?.before.forEach(([key, week]) =>
        queryClient.setQueryData(key, week),
      );
      options.onFailed(move);
    },
    onSettled: () => invalidateMealPlanItems(queryClient),
    // The week says so itself (`onFailed`).
    meta: { silentError: true },
  });
}
