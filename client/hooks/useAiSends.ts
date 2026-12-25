import { useCallback, useMemo } from "react";
import { onlineManager, useInfiniteQuery } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import {
  type AiSendEntry,
  type AiSendsPage,
  aiSendsPageSchema,
} from "@shared/schemas/ai-sends";

/** Not a QUERY_KEYS entry: App.tsx writes those to the phone's disk. */
const AI_SENDS_KEY = ["/api/user/ai-sends"] as const;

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
  const status: "loading" | "ready" | "failed" = data
    ? "ready"
    : // Offline, a first read waits: not one to watch.
      fetchStatus === "paused" || (isError && !isFetching)
      ? "failed"
      : "loading";
  const more: "idle" | "loading" | "failed" = isFetchingNextPage
    ? "loading"
    : isFetchNextPageError && !isFetching
      ? "failed"
      : "idle";

  const loadMore = useCallback(() => {
    // Offline it would wait for a connection, and the tap seem lost.
    if (!hasNextPage || isFetching || !onlineManager.isOnline()) return;
    void fetchNextPage();
  }, [hasNextPage, isFetching, fetchNextPage]);

  return {
    status,
    sends,
    hasMore: hasNextPage,
    more,
    loadMore,
    retry: () => void refetch(),
  };
}
