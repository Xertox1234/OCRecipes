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

/** How the messages past one end stand. */
export type PastEnd = "idle" | "loading" | "failed";

export interface CoachPast {
  /** Another one for each visit. */
  key: string;
  anchor: PastAnchor;
  /** Newest page and newest message first, as the newest messages come. */
  pages: readonly (readonly TimelineMessage[])[];
  hasOlder: boolean;
  hasNewer: boolean;
  older: PastEnd;
  newer: PastEnd;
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

/** The page asked for, until it is here or failed. */
interface Asked {
  way: "older" | "newer";
  visit: Visit | null;
}
/** Clears an ask that is over, but not one made since. */
const unless = (over: Asked) => (now: Asked | null) =>
  now === over ? null : now;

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
      const [{ messages }] = read.pages;
      // For a message that is gone the server sends the ones around it.
      const there =
        "around" in anchor
          ? messages.some((m) => m.id === anchor.around)
          : messages.length > 0;
      if (!there) return "nothing";
      setVisit(next);
      return "opened";
    },
    [queryClient],
  );
  const close = useCallback(() => {
    latest.current = nextVisit();
    setVisit(null);
  }, []);
  /** Drops a jump still loading, and stays where the chat is. */
  const cancel = useCallback(() => {
    latest.current = nextVisit();
  }, []);

  const {
    data,
    hasNextPage,
    hasPreviousPage,
    fetchNextPage,
    fetchPreviousPage,
    isFetching,
    isPaused,
    isFetchingNextPage,
    isFetchingPreviousPage,
    isFetchNextPageError,
    isFetchPreviousPageError,
  } = useInfiniteQuery(pastQuery(visit));
  // One read at a time: starting one stops the other. A page that failed is
  // asked for again when the user scrolls away from that end and back.
  const canLoad = !isFetching;
  const [asked, setAsked] = useState<Asked | null>(null);
  const loadOlder = useCallback(() => {
    if (!canLoad || !hasNextPage) return;
    const ask: Asked = { way: "older", visit };
    setAsked(ask);
    void fetchNextPage().finally(() => setAsked(unless(ask)));
  }, [canLoad, hasNextPage, fetchNextPage, visit]);
  const loadNewer = useCallback(() => {
    if (!canLoad || !hasPreviousPage) return;
    const ask: Asked = { way: "newer", visit };
    setAsked(ask);
    void fetchPreviousPage().finally(() => setAsked(unless(ask)));
  }, [canLoad, hasPreviousPage, fetchPreviousPage, visit]);

  // Offline, a page waits for the connection, and the query doesn't say which.
  const waiting = isPaused && asked?.visit === visit ? asked?.way : null;
  // An error stays on the query until a read succeeds, also while one runs.
  const end = (way: Asked["way"], loading: boolean, error: boolean): PastEnd =>
    loading
      ? "loading"
      : waiting === way || (error && !isFetching && !isPaused)
        ? "failed"
        : "idle";
  const older = end("older", isFetchingNextPage, isFetchNextPageError);
  const newer = end("newer", isFetchingPreviousPage, isFetchPreviousPageError);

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
      older,
      newer,
      loadOlder,
      loadNewer,
    };
  }, [
    visit,
    data,
    hasNextPage,
    hasPreviousPage,
    older,
    newer,
    loadOlder,
    loadNewer,
  ]);

  return { past, open, close, cancel };
}
