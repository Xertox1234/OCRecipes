// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { COACH_TIMELINE_KEY } from "../useCoachTimeline";
import { useWriteCard } from "../useWriteCard";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

describe("useWriteCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("a save refreshes the queries for the card's kind", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ receipt: "✓ saved" }),
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useWriteCard("card-1", "pantry"), {
      wrapper,
    });

    await act(async () => {
      await result.current.save({});
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["/api/pantry"] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/pantry/expiring"],
    });
    // Also when the chat's newest messages stay as they are.
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/days"],
    });
    // The new Coach home's timeline shows the card's new state too.
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/timeline"],
    });
  });

  it("an undo refreshes them too", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ status: "live" }),
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useWriteCard("card-1", "grocery"), {
      wrapper,
    });

    await act(async () => {
      await result.current.undo();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/days"],
    });
  });

  it("knows the chat was read again, also when it says the same as before", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const read = vi.fn((_page: number) => Promise.resolve({ same: true }));
    const { result } = renderHook(
      () => {
        const chat = useInfiniteQuery({
          queryKey: COACH_TIMELINE_KEY,
          queryFn: ({ pageParam }) => read(pageParam),
          initialPageParam: 0,
          getNextPageParam: (_last, pages) => pages.length,
          retry: false,
        });
        return { chat, card: useWriteCard("card-1", "food") };
      },
      { wrapper },
    );
    await vi.waitFor(() => expect(result.current.chat.isSuccess).toBe(true));

    // The read right after the lost save fails.
    read.mockRejectedValueOnce(new TypeError("Network request failed"));
    const reread = vi.fn();
    await act(async () => {
      void result.current.card.reread().then(reread);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(reread).not.toHaveBeenCalled();

    // Older messages, or a change written by hand, are not that read.
    await act(async () => void (await result.current.chat.fetchNextPage()));
    act(() => {
      queryClient.setQueryData(COACH_TIMELINE_KEY, (old: unknown) => old);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    // Nor is a look at the past.
    await act(
      async () =>
        void (await queryClient.fetchQuery({
          queryKey: [...COACH_TIMELINE_KEY, "past", 1],
          queryFn: () => Promise.resolve({ past: true }),
        })),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(reread).not.toHaveBeenCalled();

    await act(async () => void (await result.current.chat.refetch()));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(1));
  });

  it("knows at once when the chat could be read", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(COACH_TIMELINE_KEY, { pages: [], pageParams: [] });
    vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const { result } = renderHook(() => useWriteCard("card-1", "food"), {
      wrapper,
    });
    await expect(result.current.reread()).resolves.toBeUndefined();
  });
});

// L1: a save must not refetch every page of history when the card is recent.
describe("useWriteCard: which timeline pages a save refetches", () => {
  const cardMessage = (id: number, cardId: string) => ({
    id,
    conversationId: 1,
    role: "assistant",
    content: "",
    createdAt: "2026-12-22T12:00:00Z",
    metadata: { blocks: [{ type: "write_card", cardId }] },
  });
  const pages = (cardOnNewest: boolean) => ({
    pages: [
      {
        messages: [cardMessage(20, cardOnNewest ? "card-1" : "other")],
        hasMore: true,
      },
      {
        messages: [cardMessage(10, cardOnNewest ? "other" : "card-1")],
        hasMore: false,
      },
    ],
    pageParams: [undefined, 20],
  });

  function setup(cardOnNewest: boolean, newestRead: () => Promise<unknown>) {
    mockApiRequest.mockReset();
    mockApiRequest.mockImplementation((method: string) =>
      method === "GET"
        ? newestRead()
        : Promise.resolve({
            json: () => Promise.resolve({ receipt: "saved" }),
          }),
    );
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(COACH_TIMELINE_KEY, pages(cardOnNewest));
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const hook = renderHook(() => useWriteCard("card-1", "food"), { wrapper });
    return { ...hook, invalidate, queryClient };
  }
  const read = () =>
    Promise.resolve({
      json: () =>
        Promise.resolve({
          messages: [cardMessage(20, "card-1")],
          hasMore: true,
        }),
    });
  const reads = () => mockApiRequest.mock.calls.filter((c) => c[0] === "GET");
  const wholeTimeline = { queryKey: ["/api/chat/timeline"] };

  it("reads only the newest page for a card on a recent reply", async () => {
    const { result, invalidate } = setup(true, read);
    await act(async () => void (await result.current.save({})));
    await vi.waitFor(() => expect(reads()).toHaveLength(1));
    expect(reads()[0][1]).toBe("/api/chat/timeline?limit=50");
    expect(invalidate).not.toHaveBeenCalledWith(wholeTimeline);
    // A stretch of the past is marked stale all the same.
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/chat/timeline", "past"],
    });
  });

  it("refetches every page for a card on an older one", async () => {
    const { result, invalidate } = setup(false, read);
    await act(async () => void (await result.current.save({})));
    expect(invalidate).toHaveBeenCalledWith(wholeTimeline);
  });

  it("falls back to the whole timeline when the newest page can't be read", async () => {
    const { result, invalidate } = setup(true, () =>
      Promise.reject(new TypeError("Network request failed")),
    );
    await act(async () => void (await result.current.save({})));
    await vi.waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith(wholeTimeline),
    );
  });
});

describe("useWriteCard: a card far down the newest page", () => {
  it("refetches every page", async () => {
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ receipt: "saved" }),
    });
    const { wrapper, queryClient } = createQueryWrapper();
    const messages = Array.from({ length: 30 }, (_, i) => ({
      id: 100 - i,
      metadata: {
        blocks: [{ type: "write_card", cardId: i === 25 ? "card-1" : "x" }],
      },
    }));
    queryClient.setQueryData(COACH_TIMELINE_KEY, {
      pages: [{ messages, hasMore: false }],
      pageParams: [undefined],
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useWriteCard("card-1", "food"), {
      wrapper,
    });
    await act(async () => void (await result.current.save({})));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/chat/timeline"],
    });
    expect(mockApiRequest.mock.calls.some((c) => c[0] === "GET")).toBe(false);
  });
});
