// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";

import { useToggleFavourite } from "../useFavourites";
import { QUERY_KEYS } from "@/lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

const makePaginatedData = (
  items: { id: number; productName: string; isFavourited: boolean }[],
) => ({
  pages: [{ items, total: items.length }],
  pageParams: [undefined],
});

describe("useToggleFavourite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("optimistically toggles isFavourited in paginated cache", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [
      { id: 1, productName: "Apple", isFavourited: false },
      { id: 2, productName: "Banana", isFavourited: true },
    ];
    queryClient.setQueryData(QUERY_KEYS.scannedItems, makePaginatedData(items));

    // Keep API pending to inspect optimistic state
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });

    act(() => {
      result.current.mutate(1);
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<
        ReturnType<typeof makePaginatedData>
      >(QUERY_KEYS.scannedItems);
      const apple = data?.pages[0].items.find((i) => i.id === 1);
      expect(apple?.isFavourited).toBe(true);
      // Other item unchanged
      const banana = data?.pages[0].items.find((i) => i.id === 2);
      expect(banana?.isFavourited).toBe(true);
    });
  });

  it("also toggles the item in the Favourites-only list", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(
      QUERY_KEYS.scannedItemsFavourites,
      makePaginatedData([{ id: 2, productName: "Banana", isFavourited: true }]),
    );
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });
    act(() => {
      result.current.mutate(2);
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<
        ReturnType<typeof makePaginatedData>
      >(QUERY_KEYS.scannedItemsFavourites);
      expect(data?.pages[0].items[0].isFavourited).toBe(false);
    });
  });

  it("flips the item detail page's heart at tap and rolls it back on error", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const detailKey = ["/api/scanned-items", 3];
    queryClient.setQueryData(detailKey, {
      id: 3,
      productName: "Oats",
      isFavourited: false,
    });
    let reject: (e: Error) => void = () => {};
    mockApiRequest.mockReturnValue(
      new Promise((_, r) => {
        reject = r;
      }),
    );

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });
    act(() => {
      result.current.mutate(3);
    });

    await waitFor(() => {
      expect(
        queryClient.getQueryData<{ isFavourited: boolean }>(detailKey)
          ?.isFavourited,
      ).toBe(true);
    });

    await act(async () => {
      reject(new Error("Server error"));
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(
      queryClient.getQueryData<{ isFavourited: boolean }>(detailKey)
        ?.isFavourited,
    ).toBe(false);
  });

  it("rolls back on API error", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [{ id: 1, productName: "Apple", isFavourited: false }];
    queryClient.setQueryData(QUERY_KEYS.scannedItems, makePaginatedData(items));

    mockApiRequest.mockRejectedValue(new Error("Server error"));

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });

    await act(async () => {
      result.current.mutate(1);
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // Should be rolled back
    const data = queryClient.getQueryData<ReturnType<typeof makePaginatedData>>(
      QUERY_KEYS.scannedItems,
    );
    expect(data?.pages[0].items[0].isFavourited).toBe(false);
  });

  it("calls correct API endpoint", async () => {
    const { wrapper } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ isFavourited: true }),
    });

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });

    await act(async () => {
      result.current.mutate(42);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/scanned-items/42/favourite",
    );
  });

  it("invalidates scanned-items on settled", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(
      QUERY_KEYS.scannedItems,
      makePaginatedData([{ id: 1, productName: "Apple", isFavourited: false }]),
    );

    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ isFavourited: true }),
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useToggleFavourite(), { wrapper });

    await act(async () => {
      result.current.mutate(1);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: QUERY_KEYS.scannedItems,
    });
  });

  it("handles missing cache gracefully", async () => {
    const { wrapper } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ isFavourited: true }),
    });

    const { result } = renderHook(() => useToggleFavourite(), { wrapper });

    await act(async () => {
      result.current.mutate(999);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
  });
});
