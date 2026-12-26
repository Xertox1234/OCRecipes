/**
 * Coach v2 one continuous chat (Phase 2, PR 4): the main conversation new
 * messages go to, and the timeline of every coach message, paged backwards.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import { useEffect, useRef } from "react";
import { useIsFocused } from "@react-navigation/native";
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";

import { useLocalToday } from "@/hooks/useLocalToday";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import {
  type PastAnchor,
  type TimelinePage,
  mergeNewestPage,
  olderPageCursor,
} from "@/components/coach/timeline-utils";

export const MAIN_COACH_KEY = ["/api/chat/main"] as const;
export const COACH_TIMELINE_KEY = ["/api/chat/timeline"] as const;
export const TIMELINE_PAGE_SIZE = 50;

/**
 * The id of the user's main coach conversation (found or made once). Asked for
 * again at the first opening on a new day, also when the app was never closed:
 * with the phone's time zone the server then writes its notes about the days
 * before. The Coach stays mounted behind other screens; that is not an opening.
 */
export function useMainCoachConversation() {
  const today = useLocalToday();
  const isCoachShown = useIsFocused();
  const query = useQuery<{ id: number }>({
    queryKey: MAIN_COACH_KEY,
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/chat/main", undefined, {
        headers: { "X-Timezone": getDeviceTimezone() },
      });
      return res.json();
    },
    staleTime: Infinity,
    meta: { silentError: true },
  });
  const { refetch } = query;
  const askedOn = useRef(today);
  useEffect(() => {
    if (!isCoachShown || askedOn.current === today) return;
    askedOn.current = today;
    void refetch();
  }, [isCoachShown, today, refetch]);
  return query;
}

/** Where a page is read from; the newest messages without one. */
export type TimelinePlace = { before: number } | { after: number } | PastAnchor;

export async function fetchTimelinePage(
  place?: TimelinePlace,
  signal?: AbortSignal,
): Promise<TimelinePage> {
  const params = new URLSearchParams({ limit: String(TIMELINE_PAGE_SIZE) });
  for (const [key, value] of Object.entries(place ?? {})) {
    params.set(key, String(value));
  }
  const res = await apiRequest(
    "GET",
    `/api/chat/timeline?${params}`,
    undefined,
    // A day starts at midnight where the phone is, and a used button's
    // receipt names days ("planned for tomorrow").
    { signal, headers: { "X-Timezone": getDeviceTimezone() } },
  );
  return res.json();
}

/** Coach messages, newest page first; `fetchNextPage` loads older ones. */
export function useCoachTimeline() {
  return useInfiniteQuery({
    queryKey: COACH_TIMELINE_KEY,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchTimelinePage(
        pageParam === undefined ? undefined : { before: pageParam },
        signal,
      ),
    getNextPageParam: (lastPage) => olderPageCursor(lastPage),
    meta: { silentError: true },
  });
}

/**
 * Brings the timeline up to date after a turn or a card change. An
 * invalidate would refetch every page the user has scrolled back through,
 * one request after another; this fetches the newest page only and folds it
 * in (audit 2026-12-19, M9). Never rejects; false when the chat could not be
 * read, so what is on screen may be out of date.
 */
export async function refreshCoachTimeline(
  queryClient: QueryClient,
): Promise<boolean> {
  type Cached = InfiniteData<TimelinePage, number | undefined>;
  const cached = queryClient.getQueryData<Cached>(COACH_TIMELINE_KEY);
  // Nothing or one page loaded: the plain refetch is the same one request.
  // A fetch already under way (an older page loading) was started from the
  // pages as they were and would write over a merge: the refetch cancels it.
  if (
    !cached ||
    cached.pages.length <= 1 ||
    // Exact, here and below: a stretch of the past (useCoachPast) is keyed
    // under this one.
    queryClient.isFetching({ queryKey: COACH_TIMELINE_KEY, exact: true }) > 0
  ) {
    await queryClient
      .invalidateQueries({ queryKey: COACH_TIMELINE_KEY, exact: true })
      .catch(() => undefined);
    // Only a read that worked clears the mark; a failed or offline one
    // resolves too.
    return (
      queryClient.getQueryState(COACH_TIMELINE_KEY)?.isInvalidated === false
    );
  }
  const fresh = await fetchTimelinePage().catch(() => null);
  if (!fresh) {
    // Only marked: a refetch now would fail too. Back online, it is read.
    void queryClient.invalidateQueries({
      queryKey: COACH_TIMELINE_KEY,
      exact: true,
      refetchType: "none",
    });
    return false;
  }
  queryClient.setQueryData<Cached>(COACH_TIMELINE_KEY, (old) => {
    if (!old) return old;
    const pages = mergeNewestPage(old.pages, fresh);
    return { pages, pageParams: old.pageParams.slice(0, pages.length) };
  });
  return true;
}
