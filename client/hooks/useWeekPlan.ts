import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import type { WeekPlanResponse } from "@shared/schemas/week-plan";

/** Every week read, whatever its first day. */
export const WEEK_PLAN_KEY = ["/api/meal-plan", "week"] as const;

/**
 * The meals planned for the seven days from `startDate` (`YYYY-MM-DD`): the
 * Coach's week plan (Coach v2 Phase 4). The key starts with the plan's own,
 * so every plan change and "Log it" refreshes it (`isPlannedMealsQuery`).
 */
export function useWeekPlan(startDate: string) {
  return useQuery<WeekPlanResponse>({
    queryKey: [...WEEK_PLAN_KEY, startDate],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/meal-plan/week?start=${startDate}`,
      );
      return res.json() as Promise<WeekPlanResponse>;
    },
    // The card shows its own state when the read fails.
    meta: { silentError: true },
  });
}
