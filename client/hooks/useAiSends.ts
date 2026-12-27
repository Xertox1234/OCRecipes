import { useCallback, useMemo, useState } from "react";
import { onlineManager, useInfiniteQuery } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import {
  type AiSendEntry,
  type AiSendsPage,
  aiSendsPageSchema,
} from "@shared/schemas/ai-sends";

/** Not a QUERY_KEYS entry: App.tsx writes those to the phone's disk. */
export const AI_SENDS_KEY = ["/api/user/ai-sends"] as const;

async function fetchPage(before: number | undefined): Promise<AiSendsPage> {
  const query = before === undefined ? "" : `?before=${before}`;
  // No signal: with one, apiRequest drops its time limit.
  const res = await apiRequest("GET", `/api/user/ai-sends${query}`);
  return aiSendsPageSchema.parse(await res.json());
}

const NONE: AiSendEntry[] = [];

/**
 * What was sent to AI companies for this user, newest first. For every plan,
 * and also with AI features off: reading it sends nothing.
 */
export function useAiSends() {
  const {
    data,
    isError,
    fetchStatus,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: AI_SENDS_KEY,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // Opened again after a question to the Coach, it has to show that one.
    staleTime: 0,
    meta: { silentError: true },
  });

  // Each entry once: one saved meanwhile moves the pages along.
  const sends = useMemo(
    () =>
      data
        ? [
            ...new Map(
              data.pages.flatMap((p) => p.sends).map((s) => [s.id, s]),
            ).values(),
          ]
        : NONE,
    [data],
  );
  // Offline, a read waits: not one to watch.
  const isPaused = fetchStatus === "paused";
  const hasFailed = isPaused || (isError && !isFetching);
  // An old empty list proves nothing: the user may have asked the Coach since.
  const isKnown = sends.length > 0 || (data && !hasFailed && !isFetching);
  const status: "loading" | "ready" | "failed" = isKnown
    ? "ready"
    : hasFailed
      ? "failed"
      : "loading";

  // Kept for a read that waits for a connection: it no longer says which it is.
  const [lastRead, setLastRead] = useState<"newest" | "more" | "more-offline">(
    "newest",
  );
  const isOlder = isPaused
    ? lastRead !== "newest"
    : isFetchingNextPage || isFetchNextPageError;
  const more: "idle" | "loading" | "failed" =
    lastRead === "more-offline" || (isOlder && hasFailed)
      ? "failed"
      : isFetchingNextPage
        ? "loading"
        : "idle";

  const loadMore = useCallback(() => {
    if (!hasNextPage || isFetching) return;
    // Offline it would wait for a connection, and the tap seem lost.
    const isOnline = onlineManager.isOnline();
    setLastRead(isOnline ? "more" : "more-offline");
    if (!isOnline) return;
    void fetchNextPage().then((read) => {
      if (!read.isError) setLastRead("newest");
    });
  }, [hasNextPage, isFetching, fetchNextPage]);

  return {
    status,
    sends,
    /** The entries shown are from before: reading them again failed. */
    isOutdated: sends.length > 0 && !isOlder && hasFailed,
    hasMore: hasNextPage,
    more,
    loadMore,
    retry: () => {
      setLastRead("newest");
      void refetch();
    },
  };
}
