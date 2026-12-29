import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { QUERY_KEYS } from "@/lib/query-keys";
import { getDeviceTimezone } from "@/lib/timezone";

export interface WeekCaloriesResponse {
  endDate: string;
  /** Seven days, oldest first. */
  calories: number[];
}

export interface TwoWeeksResponse {
  endDate: string;
  /** Fourteen days, oldest first. */
  calories: number[];
  /** Grams, for the same days. */
  protein: number[];
}

/**
 * The calories of `endDate` and the six days before it, in one request (the
 * Coach's week card, roadmap T3). Keyed under `QUERY_KEYS.dailySummary`, so
 * every log's `invalidateQueries({ queryKey: QUERY_KEYS.dailySummary })`
 * (prefix match) refreshes it with that one request too.
 */
export function useWeekCalories(endDate: string) {
  return useQuery<WeekCaloriesResponse>({
    queryKey: [...QUERY_KEYS.dailySummary, "week", endDate],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/daily-summary/week?end=${endDate}`,
        undefined,
        { headers: { "X-Timezone": getDeviceTimezone() } },
      );
      return res.json() as Promise<WeekCaloriesResponse>;
    },
  });
}

/**
 * The calories and protein of `endDate` and the thirteen days before it, for
 * the week card's "Two weeks": read only once `wanted`, then refreshed by
 * every log as the week is.
 */
export function useTwoWeeks(endDate: string, wanted: boolean) {
  return useQuery<TwoWeeksResponse>({
    queryKey: [...QUERY_KEYS.dailySummary, "week", endDate, 14],
    enabled: wanted,
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/daily-summary/week?end=${endDate}&days=14`,
        undefined,
        { headers: { "X-Timezone": getDeviceTimezone() } },
      );
      return res.json() as Promise<TwoWeeksResponse>;
    },
    // The card says so itself, with another try.
    meta: { silentError: true },
  });
}
