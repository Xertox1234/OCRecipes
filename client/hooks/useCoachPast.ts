/**
 * Coach v2: reading the past (Phase 5, step 2). A stretch of the chat around
 * a message or from a day on, kept apart from the newest messages so a jump
 * can't leave a hidden gap, and read both ways from there.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { useCallback, useMemo, useRef, useState } from "react";
import {
  infiniteQueryOptions,
  onlineManager,
  skipToken,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  type PastAnchor,
  type TimelineMessage,
  newerPageCursor,
  olderPageCursor,
} from "@/components/coach/timeline-utils";
import {
  COACH_TIMELINE_KEY,
  type TimelinePlace,
  fetchTimelinePage,
} from "@/hooks/useCoachTimeline";

export type { PastAnchor };

export interface CoachPast {
  /** Another one for each visit. */
  key: string;
  anchor: PastAnchor;
  /** Newest page and newest message first, as the newest messages come. */
  pages: readonly (readonly TimelineMessage[])[];
  hasOlder: boolean;
  hasNewer: boolean;
  loadOlder: () => void;
  loadNewer: () => void;
}

/** "left": closed, or another jump made, before this one loaded. */
export type PastOutcome = "opened" | "nothing" | "failed" | "left";

interface Visit {
  n: number;
  anchor: PastAnchor;
}

// Counted for the whole app: the pages read outlive the screen, and a count
// begun again would find an earlier visit's.
let visitCount = 0;
const nextVisit = () => ++visitCount;

/** Under the timeline's own key, so a card saved there is read again too. */
const pastQuery = (visit: Visit | null) =>
  infiniteQueryOptions({
    queryKey: [...COACH_TIMELINE_KEY, "past", visit?.n ?? 0],
    initialPageParam: (visit?.anchor ?? { around: 0 }) as TimelinePlace,
    // No signal: with one, apiRequest drops its time limit, and a read that
    // hangs would lose the tap or stop the paging.
    queryFn: visit
      ? ({ pageParam }) => fetchTimelinePage(pageParam)
      : skipToken,
    getNextPageParam: (lastPage): TimelinePlace | undefined => {
      const before = olderPageCursor(lastPage);
      return before === undefined ? undefined : { before };
    },
    getPreviousPageParam: (firstPage): TimelinePlace | undefined => {
      const after = newerPageCursor(firstPage);
      return after === undefined ? undefined : { after };
    },
    // Read when opened. A change to a card asks again by itself.
    staleTime: Infinity,
    meta: { silentError: true },
  });

export function useCoachPast() {
  const queryClient = useQueryClient();
  const [visit, setVisit] = useState<Visit | null>(null);
  // The visit asked for last; closing counts as one too.
  const latest = useRef(0);

  const open = useCallback(
    async (anchor: PastAnchor): Promise<PastOutcome> => {
      const next = { n: nextVisit(), anchor };
      latest.current = next.n;
      // The read would wait for a connection, and the tap seem lost.
      if (!onlineManager.isOnline()) return "failed";
      const read = await queryClient
        .fetchInfiniteQuery(pastQuery(next))
        .catch(() => null);
      if (latest.current !== next.n) return "left";
      if (!read) return "failed";
      if (read.pages[0].messages.length === 0) return "nothing";
      setVisit(next);
      return "opened";
    },
    [queryClient],
  );
  const close = useCallback(() => {
    latest.current = nextVisit();
    setVisit(null);
  }, []);

  const {
    data,
    hasNextPage,
    hasPreviousPage,
    fetchNextPage,
    fetchPreviousPage,
    isFetching,
  } = useInfiniteQuery(pastQuery(visit));
  // One read at a time: starting one stops the other. A page that failed is
  // asked for again when the user scrolls away from that end and back.
  const canLoad = !isFetching;
  const loadOlder = useCallback(() => {
    if (canLoad && hasNextPage) void fetchNextPage();
  }, [canLoad, hasNextPage, fetchNextPage]);
  const loadNewer = useCallback(() => {
    if (canLoad && hasPreviousPage) void fetchPreviousPage();
  }, [canLoad, hasPreviousPage, fetchPreviousPage]);

  const past = useMemo((): CoachPast | null => {
    if (!visit || !data) return null;
    const pages = data.pages.map((p) => p.messages);
    // Every message there is gone since.
    if (pages.every((p) => p.length === 0)) return null;
    return {
      key: `past-${visit.n}`,
      anchor: visit.anchor,
      pages,
      hasOlder: hasNextPage,
      hasNewer: hasPreviousPage,
      loadOlder,
      loadNewer,
    };
  }, [visit, data, hasNextPage, hasPreviousPage, loadOlder, loadNewer]);

  return { past, open, close };
}
