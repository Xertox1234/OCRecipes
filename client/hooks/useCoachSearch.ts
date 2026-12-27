/**
 * Coach v2: a search of the chat (Phase 5, step 4): what is looked for, what
 * was found, and the result the chat is at. No AI, so every plan has it. The
 * results and the bar that steps through them read the same list here.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  onlineManager,
  skipToken,
  useInfiniteQuery,
} from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import type { ChatSearchKind } from "@shared/constants/chat-search";
import { searchWords } from "@shared/lib/chat-search";
import {
  type ChatSearchResponse,
  type ChatSearchResult,
  chatSearchResponseSchema,
} from "@shared/schemas/chat-search";

/** Not a QUERY_KEYS entry: App.tsx writes those to the phone's disk. */
export const SEARCH_KEY = "/api/chat/search";
const TYPING_STOPPED_MS = 350;

async function fetchSearch(
  q: string,
  kind: ChatSearchKind | null,
  before: number | undefined,
): Promise<ChatSearchResponse> {
  const params = new URLSearchParams({ q });
  if (kind) params.set("kinds", kind);
  if (before !== undefined) params.set("before", String(before));
  // No signal: with one, apiRequest drops its time limit.
  const res = await apiRequest("GET", `/api/chat/search?${params}`);
  return chatSearchResponseSchema.parse(await res.json());
}

const lastId = ({ results, hasMore }: ChatSearchResponse) =>
  hasMore ? results.at(-1)?.messageId : undefined;

/** Each message once: one saved meanwhile moves the pages along. */
function joined(pages: readonly ChatSearchResponse[]): ChatSearchResult[] {
  const byId = new Map(
    pages.flatMap((p) => p.results).map((r) => [r.messageId, r]),
  );
  return [...byId.values()];
}

const NONE: ChatSearchResult[] = [];

export function useCoachSearch() {
  const [typed, setTyped] = useState("");
  const [kind, setKind] = useState<ChatSearchKind | null>(null);
  /** The message of the result the chat is at. */
  const [at, setAt] = useState<number | null>(null);

  const wanted = useMemo(() => searchWords(typed).join(" "), [typed]);
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(wanted), TYPING_STOPPED_MS);
    return () => clearTimeout(timer);
  }, [wanted]);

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
    queryKey: [SEARCH_KEY, asked, kind],
    queryFn: asked
      ? ({ pageParam }) => fetchSearch(asked, kind, pageParam)
      : skipToken,
    initialPageParam: undefined as number | undefined,
    getNextPageParam: lastId,
    // The chat grows meanwhile: looked for again, it is read again.
    staleTime: 30_000,
    meta: { silentError: true },
  });

  const current = wanted !== "" && wanted === asked;
  const results = useMemo(
    () => (current && data ? joined(data.pages) : NONE),
    [current, data],
  );
  const status: "idle" | "loading" | "ready" | "failed" =
    wanted === ""
      ? "idle"
      : !current
        ? "loading"
        : data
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
    // It would wait for a connection, and the step or scroll seem lost.
    if (!hasNextPage || isFetching || !onlineManager.isOnline()) return;
    void fetchNextPage();
  }, [hasNextPage, isFetching, fetchNextPage]);

  const index = results.findIndex((r) => r.messageId === at);
  const place =
    at === null || index < 0
      ? null
      : {
          index,
          newer: index > 0,
          older: index < results.length - 1 || hasNextPage,
        };

  /** The message of the next result that way, or null past the last. */
  const neighbour = async (
    way: "older" | "newer",
  ): Promise<number | null | "failed"> => {
    if (index < 0) return null;
    const next = results.at(index + 1);
    if (way === "newer") return index > 0 ? results[index - 1].messageId : null;
    if (next) return next.messageId;
    if (!hasNextPage) return null;
    if (!onlineManager.isOnline()) return "failed";
    const read = await fetchNextPage();
    if (read.isError || !read.data) return "failed";
    const all = joined(read.data.pages);
    const here = all.findIndex((r) => r.messageId === at);
    return here < 0 ? null : (all.at(here + 1)?.messageId ?? null);
  };

  const end = useCallback(() => {
    setTyped("");
    setAsked("");
    setKind(null);
    setAt(null);
  }, []);

  return {
    typed,
    setTyped,
    kind,
    setKind,
    status,
    results,
    hasMore: hasNextPage,
    more,
    loadMore,
    retry: () => void refetch(),
    at,
    setAt,
    place,
    neighbour,
    end,
  };
}
export type CoachSearchState = ReturnType<typeof useCoachSearch>;
