/**
 * Coach v2: what was done on the days of a month, for the calendar and the
 * line under each day in the chat (Phase 5, step 3). No AI, so every plan
 * has it.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { useEffect, useMemo, useRef } from "react";
import {
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";

import { dayLine, monthOf } from "@/components/coach/calendar-utils";
import { apiRequest } from "@/lib/query-client";
import type { CoachDay, CoachDaysResponse } from "@shared/schemas/coach-days";

// Not under the timeline's key: a card saved there reads every page again.
const COACH_DAYS_KEY = ["/api/chat/days"] as const;

const monthQuery = (month: string, tz: string) =>
  queryOptions({
    queryKey: [...COACH_DAYS_KEY, month, tz],
    queryFn: async (): Promise<CoachDay[]> => {
      const res = await apiRequest(
        "GET",
        `/api/chat/days?month=${month}`,
        undefined,
        // The zone the chat's own days are counted in.
        { headers: { "X-Timezone": tz } },
      );
      return ((await res.json()) as CoachDaysResponse).days;
    },
    // The calendar says so itself; a line in the chat is just not there.
    meta: { silentError: true },
  });

export interface CoachMonth {
  /** By date; null while there is nothing to show. */
  days: ReadonlyMap<string, CoachDay> | null;
  status: "ready" | "loading" | "failed";
  retry: () => void;
}

/** A month for the calendar, read again each time it opens. */
export function useCoachMonth(month: string, tz: string): CoachMonth {
  const { data, isError, fetchStatus, refetch } = useQuery({
    ...monthQuery(month, tz),
    staleTime: 0,
  });
  const days = useMemo(
    () => (data ? new Map(data.map((d) => [d.date, d])) : null),
    [data],
  );
  // Offline with nothing saved, the first read waits: not a load to watch.
  const failed = isError || fetchStatus === "paused";
  return {
    days,
    status: days ? "ready" : failed ? "failed" : "loading",
    retry: () => void refetch(),
  };
}

/** Kept out of the hook, so the lines stay the same object between draws. */
const linesByDay = (
  months: UseQueryResult<CoachDay[]>[],
): Record<string, string> => {
  const lines: Record<string, string> = {};
  for (const { data } of months) {
    for (const day of data ?? []) {
      const line = dayLine(day);
      if (line) lines[day.date] = line;
    }
  }
  return lines;
};

/**
 * The counted line of each day in the months on screen, by date. What is done
 * in the chat counts for today, so only this month is read again after it. On
 * another screen a day of the past can change too: all are read on the way
 * back.
 */
export function useDayLines({
  months,
  tz,
  today,
  newest,
  away,
}: {
  months: readonly string[];
  tz: string;
  today: string;
  /** The newest messages as read, or undefined before the first answer. */
  newest: object | undefined;
  /** Another screen or a sheet is in front. */
  away: boolean;
}): Record<string, string> {
  const queryClient = useQueryClient();
  const lines = useQueries({
    queries: months.map((month) => monthQuery(month, tz)),
    combine: linesByDay,
  });

  const month = monthOf(today);
  const seen = useRef({ newest, away });
  useEffect(() => {
    const last = seen.current;
    if (last.newest === newest && last.away === away) return;
    // What changed meanwhile is read on the way back.
    seen.current = { newest: away ? last.newest : newest, away };
    // The first answer brings the months, which are read then anyway.
    if (away || !last.newest) return;
    void queryClient.invalidateQueries({
      queryKey: last.away ? COACH_DAYS_KEY : [...COACH_DAYS_KEY, month],
    });
  }, [queryClient, month, newest, away]);

  return lines;
}
