import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  InfiniteQueryObserver,
  QueryClient,
  onlineManager,
} from "@tanstack/react-query";

import { getDeviceTimezone } from "@/lib/timezone";
import {
  COACH_TIMELINE_KEY,
  fetchTimelinePage,
  refreshCoachTimeline,
} from "../useCoachTimeline";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ apiRequest }));

const page = (ids: number[], hasMore: boolean) => ({
  messages: ids.map((id) => ({
    id,
    role: "user" as const,
    content: `m${id}`,
    createdAt: "2026-12-16T19:00:00.000Z",
  })),
  hasMore,
});
const answer = (body: unknown) =>
  apiRequest.mockResolvedValueOnce({ json: async () => body });

describe("refreshCoachTimeline", () => {
  let client: QueryClient;
  beforeEach(() => {
    apiRequest.mockReset();
    client = new QueryClient();
  });

  it("fetches only the newest page when older pages are loaded", async () => {
    client.setQueryData(COACH_TIMELINE_KEY, {
      pages: [page([4, 3], true), page([2, 1], false)],
      pageParams: [undefined, 3],
    });
    answer(page([5, 4], true));

    await refreshCoachTimeline(client);

    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(apiRequest.mock.calls[0][1]).toBe("/api/chat/timeline?limit=50");
    const data = client.getQueryData<{
      pages: ReturnType<typeof page>[];
      pageParams: unknown[];
    }>(COACH_TIMELINE_KEY);
    expect(data?.pages.map((p) => p.messages.map((m) => m.id))).toEqual([
      [5, 4, 3],
      [2, 1],
    ]);
    expect(data?.pageParams).toEqual([undefined, 3]);
  });

  // A used button's receipt says "tomorrow" or "Saturday": the phone's days.
  it("says where the phone is on every read, not only for a day", async () => {
    for (const place of [undefined, { before: 9 }, { from: "2026-12-24" }]) {
      answer(page([4, 3], false));
      await fetchTimelinePage(place);
      expect(apiRequest).toHaveBeenLastCalledWith(
        "GET",
        expect.any(String),
        undefined,
        expect.objectContaining({
          headers: { "X-Timezone": getDeviceTimezone() },
        }),
      );
    }
  });

  it("drops the older pages' cursors when the list starts over", async () => {
    client.setQueryData(COACH_TIMELINE_KEY, {
      pages: [page([4, 3], true), page([2, 1], false)],
      pageParams: [undefined, 3],
    });
    answer(page([9, 8], true));

    await refreshCoachTimeline(client);

    const data = client.getQueryData<{
      pages: unknown[];
      pageParams: unknown[];
    }>(COACH_TIMELINE_KEY);
    expect(data?.pages).toHaveLength(1);
    expect(data?.pageParams).toEqual([undefined]);
  });

  it("leaves the loaded pages alone when the request fails", async () => {
    const before = {
      pages: [page([4, 3], true), page([2, 1], false)],
      pageParams: [undefined, 3],
    };
    client.setQueryData(COACH_TIMELINE_KEY, before);
    // On screen, where marking it out of date could also read it again now.
    const observer = new InfiniteQueryObserver(client, {
      queryKey: COACH_TIMELINE_KEY,
      initialPageParam: undefined,
      queryFn: async () => (await apiRequest()).json(),
      getNextPageParam: () => undefined,
      staleTime: Infinity,
      retry: false,
    });
    const stop = observer.subscribe(() => {});
    apiRequest.mockRejectedValueOnce(new Error("offline"));

    await expect(refreshCoachTimeline(client)).resolves.toBe(false);
    expect(client.getQueryData(COACH_TIMELINE_KEY)).toEqual(before);
    // Out of date, so it is read again once the phone is back online.
    expect(client.getQueryState(COACH_TIMELINE_KEY)?.isInvalidated).toBe(true);
    expect(apiRequest).toHaveBeenCalledTimes(1);
    stop();
  });

  // Whether the chat was read: a failed refetch keeps the old rows, which
  // would otherwise look like "the server has nothing new".
  describe("with one page on screen, says whether it was read", () => {
    const watch = () => {
      client.setQueryData(COACH_TIMELINE_KEY, {
        pages: [page([4, 3], false)],
        pageParams: [undefined],
      });
      const observer = new InfiniteQueryObserver(client, {
        queryKey: COACH_TIMELINE_KEY,
        initialPageParam: undefined,
        queryFn: async () => (await apiRequest()).json(),
        getNextPageParam: () => undefined,
        staleTime: Infinity,
        retry: false,
      });
      return observer.subscribe(() => {});
    };

    it("true when it was", async () => {
      const stop = watch();
      answer(page([5, 4], false));
      await expect(refreshCoachTimeline(client)).resolves.toBe(true);
      stop();
    });

    it("false when the request failed", async () => {
      const stop = watch();
      apiRequest.mockRejectedValueOnce(new Error("boom"));
      await expect(refreshCoachTimeline(client)).resolves.toBe(false);
      stop();
    });

    it("false offline, without waiting for the connection", async () => {
      const stop = watch();
      onlineManager.setOnline(false);
      await expect(refreshCoachTimeline(client)).resolves.toBe(false);
      expect(apiRequest).not.toHaveBeenCalled();
      stop();
      onlineManager.setOnline(true);
    });
  });

  it("marks the query stale when one page or none is loaded", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await refreshCoachTimeline(client);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: COACH_TIMELINE_KEY,
      exact: true,
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("refetches everything when an older page is on its way", async () => {
    // A fetch in flight was started from the pages as they were: it would
    // write over a merge made meanwhile.
    client.setQueryData(COACH_TIMELINE_KEY, {
      pages: [page([4, 3], true), page([2, 1], false)],
      pageParams: [undefined, 3],
    });
    vi.spyOn(client, "isFetching").mockReturnValue(1);
    const invalidate = vi
      .spyOn(client, "invalidateQueries")
      .mockResolvedValue(undefined);

    await refreshCoachTimeline(client);

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: COACH_TIMELINE_KEY,
      exact: true,
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
