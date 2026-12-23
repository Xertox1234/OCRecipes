// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";

import { useDiscardItem } from "../useDiscardItem";
import { QUERY_KEYS, isPlannedMealsQuery } from "@/lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest, mockEnqueue } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockEnqueue: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

vi.mock("@/lib/offline-queue", () => ({
  enqueue: (...args: unknown[]) => mockEnqueue(...args),
}));

const makePaginatedData = (items: { id: number; productName: string }[]) => ({
  pages: [{ items, total: items.length }],
  pageParams: [undefined],
});

describe("useDiscardItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("optimistically removes item from cache on mutate", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [
      { id: 1, productName: "Apple" },
      { id: 2, productName: "Banana" },
      { id: 3, productName: "Cherry" },
    ];
    queryClient.setQueryData(QUERY_KEYS.scannedItems, makePaginatedData(items));

    // Make the API call hang so we can inspect optimistic state
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useDiscardItem(), { wrapper });

    act(() => {
      result.current.mutate(2);
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<
        ReturnType<typeof makePaginatedData>
      >(QUERY_KEYS.scannedItems);
      expect(data?.pages[0].items).toHaveLength(2);
      expect(data?.pages[0].items.map((i) => i.id)).toEqual([1, 3]);
      expect(data?.pages[0].total).toBe(2);
    });
  });

  it("also removes the item from the Favourites-only list", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(
      QUERY_KEYS.scannedItemsFavourites,
      makePaginatedData([
        { id: 2, productName: "Banana" },
        { id: 4, productName: "Date" },
      ]),
    );
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useDiscardItem(), { wrapper });
    act(() => {
      result.current.mutate(2);
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<
        ReturnType<typeof makePaginatedData>
      >(QUERY_KEYS.scannedItemsFavourites);
      expect(data?.pages[0].items.map((i) => i.id)).toEqual([4]);
      expect(data?.pages[0].total).toBe(1);
    });
  });

  it("rolls back cache on API error", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [
      { id: 1, productName: "Apple" },
      { id: 2, productName: "Banana" },
    ];
    queryClient.setQueryData(QUERY_KEYS.scannedItems, makePaginatedData(items));

    mockApiRequest.mockRejectedValue(new Error("Server error"));

    const { result } = renderHook(() => useDiscardItem(), { wrapper });

    await act(async () => {
      result.current.mutate(2);
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // Cache should be rolled back to original
    const data = queryClient.getQueryData<ReturnType<typeof makePaginatedData>>(
      QUERY_KEYS.scannedItems,
    );
    expect(data?.pages[0].items).toHaveLength(2);
    expect(data?.pages[0].items.map((i) => i.id)).toEqual([1, 2]);
  });

  it("invalidates related queries on settled", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(
      QUERY_KEYS.scannedItems,
      makePaginatedData([{ id: 1, productName: "Apple" }]),
    );

    mockApiRequest.mockResolvedValue({});
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useDiscardItem(), { wrapper });

    await act(async () => {
      result.current.mutate(1);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: QUERY_KEYS.scannedItems,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: QUERY_KEYS.dailySummary,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/daily-budget"],
    });
    // The server deletes the food's planned meals with it.
    expect(invalidateSpy).toHaveBeenCalledWith({
      predicate: isPlannedMealsQuery,
    });
  });

  it("enqueues the delete to the durable offline queue when offline (must not pause in-memory)", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(
      QUERY_KEYS.scannedItems,
      makePaginatedData([
        { id: 1, productName: "Apple" },
        { id: 2, productName: "Banana" },
      ]),
    );

    // Simulate the device being offline (production wires this via NetInfo).
    const isOnlineSpy = vi
      .spyOn(onlineManager, "isOnline")
      .mockReturnValue(false);
    try {
      const { result } = renderHook(() => useDiscardItem(), { wrapper });

      await act(async () => {
        result.current.mutate(2);
      });

      // The mutationFn must RUN while offline and enqueue the delete durably —
      // not pause in-memory. A paused mutation is lost on force-quit, the exact
      // failure the durable queue exists to prevent. This requires
      // networkMode: "always"; the default "online" pauses mutationFn offline.
      await waitFor(() => {
        expect(mockEnqueue).toHaveBeenCalledWith({
          endpoint: "/api/scanned-items/2",
          method: "DELETE",
          body: undefined,
        });
      });
      expect(mockApiRequest).not.toHaveBeenCalled();

      // Optimistic removal still happened (onMutate runs regardless).
      const data = queryClient.getQueryData<
        ReturnType<typeof makePaginatedData>
      >(QUERY_KEYS.scannedItems);
      expect(data?.pages[0].items.map((i) => i.id)).toEqual([1]);
    } finally {
      isOnlineSpy.mockRestore();
    }
  });

  it("does not invalidate on the offline-queued path (drain re-syncs on reconnect)", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(
      QUERY_KEYS.scannedItems,
      makePaginatedData([{ id: 1, productName: "Apple" }]),
    );

    const isOnlineSpy = vi
      .spyOn(onlineManager, "isOnline")
      .mockReturnValue(false);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    try {
      const { result } = renderHook(() => useDiscardItem(), { wrapper });

      await act(async () => {
        result.current.mutate(1);
      });

      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      // The delete was queued, not sent. Invalidating here would, on reconnect,
      // resume a paused refetch that races the drain — briefly un-deleting the
      // item — before the drain replays the DELETE and invalidates. Defer to the
      // drain's post-replay invalidation instead (S1). onMutate's optimistic
      // removal already keeps the UI correct meanwhile.
      expect(mockEnqueue).toHaveBeenCalled();
      expect(mockApiRequest).not.toHaveBeenCalled();
      expect(invalidateSpy).not.toHaveBeenCalled();
    } finally {
      isOnlineSpy.mockRestore();
    }
  });

  it("handles mutate when cache is empty", async () => {
    const { wrapper } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({});

    const { result } = renderHook(() => useDiscardItem(), { wrapper });

    await act(async () => {
      result.current.mutate(999);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "DELETE",
      "/api/scanned-items/999",
    );
  });
});
