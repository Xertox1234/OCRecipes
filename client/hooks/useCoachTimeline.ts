/**
 * Coach v2 one continuous chat (Phase 2, PR 4): the main conversation new
 * messages go to, and the timeline of every coach message, paged backwards.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import {
  type TimelinePage,
  olderPageCursor,
} from "@/components/coach/timeline-utils";

export const MAIN_COACH_KEY = ["/api/chat/main"] as const;
export const COACH_TIMELINE_KEY = ["/api/chat/timeline"] as const;
const PAGE_SIZE = 50;

/** The id of the user's main coach conversation (found or made once). */
export function useMainCoachConversation() {
  return useQuery<{ id: number }>({
    queryKey: MAIN_COACH_KEY,
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/chat/main");
      return res.json();
    },
    staleTime: Infinity,
    meta: { silentError: true },
  });
}

/** Coach messages, newest page first; `fetchNextPage` loads older ones. */
export function useCoachTimeline() {
  return useInfiniteQuery({
    queryKey: COACH_TIMELINE_KEY,
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam, signal }): Promise<TimelinePage> => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (pageParam !== undefined) params.set("before", String(pageParam));
      const res = await apiRequest(
        "GET",
        `/api/chat/timeline?${params}`,
        undefined,
        { signal },
      );
      return res.json();
    },
    getNextPageParam: (lastPage) => olderPageCursor(lastPage),
    meta: { silentError: true },
  });
}
