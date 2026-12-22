import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { DAY_LOG_KEY } from "@/lib/query-keys";
import { getDeviceTimezone } from "@/lib/timezone";
import type { DayLogResponse } from "@shared/schemas/day-log";

/**
 * The meals logged on `date` (local `YYYY-MM-DD`) and those planned for it but
 * not eaten: the Coach's day log card (Coach v2 Phase 4). Every food log and
 * every plan change refreshes it (see DAY_LOG_KEY).
 */
export function useDayLog(date: string) {
  return useQuery<DayLogResponse>({
    queryKey: [...DAY_LOG_KEY, date],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/daily-log?date=${date}`,
        undefined,
        { headers: { "X-Timezone": getDeviceTimezone() } },
      );
      return res.json() as Promise<DayLogResponse>;
    },
    // The card shows its own state when the read fails.
    meta: { silentError: true },
  });
}
