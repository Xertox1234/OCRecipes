// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";

import {
  useGroceryLists,
  useGroceryListDetail,
  useCreateGroceryList,
  useToggleGroceryItem,
  useAddManualGroceryItem,
  useDeleteGroceryList,
  useAddGroceryItemToPantry,
  useRemoveGroceryItem,
  useClearGroceryItems,
  useRestoreGroceryItems,
} from "../useGroceryList";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { ApiError } from "@/lib/api-error";
import { createMockGroceryListItem } from "../../../server/__tests__/factories";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

const makeListData = (
  items: { id: number; name: string; isChecked: boolean }[],
) => ({
  id: 1,
  userId: "user1",
  title: "Test List",
  startDate: "2024-01-01",
  endDate: "2024-01-07",
  createdAt: "2024-01-01",
  items,
});

describe("useGroceryLists", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns cached grocery lists", () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const lists = [
      { id: 1, title: "Week 1" },
      { id: 2, title: "Week 2" },
    ];
    queryClient.setQueryData(["/api/meal-plan/grocery-lists"], lists);

    const { result } = renderHook(() => useGroceryLists(), { wrapper });
    expect(result.current.data).toEqual(lists);
  });

  it("returns undefined when not cached", () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useGroceryLists(), { wrapper });
    expect(result.current.data).toBeUndefined();
  });
});

describe("useGroceryListDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns cached list detail", () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const detail = makeListData([{ id: 10, name: "Milk", isChecked: false }]);
    queryClient.setQueryData(["/api/meal-plan/grocery-lists", 1], detail);

    const { result } = renderHook(() => useGroceryListDetail(1), { wrapper });
    expect(result.current.data).toEqual(detail);
  });

  it("is disabled when listId is 0", () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useGroceryListDetail(0), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("throws an ApiError with code NOT_FOUND on a 404", async () => {
    const { wrapper } = createQueryWrapper();

    // apiRequest throws a code-carrying ApiError on non-ok before returning,
    // so the mock rejects (matching production) rather than resolving non-ok.
    mockApiRequest.mockRejectedValue(
      new ApiError("404: Not found", "NOT_FOUND"),
    );

    const { result } = renderHook(() => useGroceryListDetail(1), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    const err = result.current.error;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("NOT_FOUND");
  });

  it("throws an ApiError without NOT_FOUND on a transient 5xx", async () => {
    const { wrapper } = createQueryWrapper();

    // apiRequest throws a code-carrying ApiError on non-ok before returning,
    // so the mock rejects (matching production) rather than resolving non-ok.
    mockApiRequest.mockRejectedValue(
      new ApiError("500: Request failed", "INTERNAL_ERROR"),
    );

    const { result } = renderHook(() => useGroceryListDetail(1), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    const err = result.current.error;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).not.toBe("NOT_FOUND");
  });
});

describe("useCreateGroceryList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls POST and invalidates lists on success", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          id: 1,
          title: "Week 1",
          items: [],
        }),
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useCreateGroceryList(), { wrapper });

    await act(async () => {
      result.current.mutate({
        startDate: "2024-01-01",
        endDate: "2024-01-07",
        title: "Week 1",
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists",
      { startDate: "2024-01-01", endDate: "2024-01-07", title: "Week 1" },
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists"],
    });
  });

  it("throws on non-ok response", async () => {
    const { wrapper } = createQueryWrapper();

    // apiRequest throws on non-ok before returning, so the mock rejects
    // (matching production) rather than resolving a non-ok response.
    mockApiRequest.mockRejectedValue(new Error("422: Invalid dates"));

    const { result } = renderHook(() => useCreateGroceryList(), { wrapper });

    await act(async () => {
      result.current.mutate({ startDate: "bad", endDate: "bad" });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(result.current.error?.message).toBe("422: Invalid dates");
  });
});

describe("useDeleteGroceryList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls DELETE and invalidates lists on success", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({ ok: true, status: 204 });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useDeleteGroceryList(), { wrapper });

    await act(async () => {
      result.current.mutate(5);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "DELETE",
      "/api/meal-plan/grocery-lists/5",
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists"],
    });
  });
});

describe("useAddManualGroceryItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls POST with item data and invalidates list", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 1, name: "Butter" }),
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useAddManualGroceryItem(), { wrapper });

    await act(async () => {
      result.current.mutate({
        listId: 3,
        name: "Butter",
        quantity: "1",
        unit: "stick",
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists/3/items",
      { name: "Butter", quantity: "1", unit: "stick", category: undefined },
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists", 3],
    });
  });
});

describe("useAddGroceryItemToPantry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls POST and invalidates list + pantry queries", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 1 }),
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useAddGroceryItemToPantry(), {
      wrapper,
    });

    await act(async () => {
      result.current.mutate({ listId: 2, itemId: 10 });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists/2/items/10/add-to-pantry",
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists", 2],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/pantry"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/pantry/expiring"],
    });
  });

  // The server answers 409 for an item a double tap already added — refetch
  // the list so it stops offering the add.
  it("refetches the list when the item was already added (409)", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    mockApiRequest.mockRejectedValue(
      new ApiError("409: Already added to pantry", "CONFLICT"),
    );

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useAddGroceryItemToPantry(), {
      wrapper,
    });

    await act(async () => {
      result.current.mutate({ listId: 2, itemId: 10 });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists", 2],
    });
  });
});

describe("useToggleGroceryItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("optimistically toggles item checked state", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [
      { id: 10, name: "Milk", isChecked: false },
      { id: 20, name: "Eggs", isChecked: false },
    ];
    queryClient.setQueryData(
      ["/api/meal-plan/grocery-lists", 1],
      makeListData(items),
    );

    // Keep API pending to inspect optimistic state
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useToggleGroceryItem(), { wrapper });

    act(() => {
      result.current.mutate({ listId: 1, itemId: 10, isChecked: true });
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<ReturnType<typeof makeListData>>([
        "/api/meal-plan/grocery-lists",
        1,
      ]);
      const milk = data?.items.find((i) => i.id === 10);
      expect(milk?.isChecked).toBe(true);
      // Other item unchanged
      const eggs = data?.items.find((i) => i.id === 20);
      expect(eggs?.isChecked).toBe(false);
    });
  });

  it("rolls back on API error", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    const items = [{ id: 10, name: "Milk", isChecked: false }];
    queryClient.setQueryData(
      ["/api/meal-plan/grocery-lists", 1],
      makeListData(items),
    );

    mockApiRequest.mockRejectedValue(new Error("Server error"));

    const { result } = renderHook(() => useToggleGroceryItem(), { wrapper });

    await act(async () => {
      result.current.mutate({ listId: 1, itemId: 10, isChecked: true });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // Should be rolled back
    const data = queryClient.getQueryData<ReturnType<typeof makeListData>>([
      "/api/meal-plan/grocery-lists",
      1,
    ]);
    expect(data?.items[0].isChecked).toBe(false);
  });

  it("calls the correct API endpoint", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(
      ["/api/meal-plan/grocery-lists", 5],
      makeListData([{ id: 30, name: "Bread", isChecked: false }]),
    );

    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 30, name: "Bread", isChecked: true }),
    });

    const { result } = renderHook(() => useToggleGroceryItem(), { wrapper });

    await act(async () => {
      result.current.mutate({ listId: 5, itemId: 30, isChecked: true });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "PUT",
      "/api/meal-plan/grocery-lists/5/items/30",
      { isChecked: true },
    );
  });

  it("invalidates list query on settled", async () => {
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(
      ["/api/meal-plan/grocery-lists", 1],
      makeListData([{ id: 10, name: "Milk", isChecked: false }]),
    );

    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 10, name: "Milk", isChecked: true }),
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useToggleGroceryItem(), { wrapper });

    await act(async () => {
      result.current.mutate({ listId: 1, itemId: 10, isChecked: true });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists", 1],
    });
  });
});

describe("useRemoveGroceryItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const listKey = ["/api/meal-plan/grocery-lists", 1];
  const listItems = () => [
    { id: 10, name: "Milk", isChecked: false },
    { id: 20, name: "Eggs", isChecked: true },
  ];
  const itemsInCache = (
    queryClient: ReturnType<typeof createQueryWrapper>["queryClient"],
  ) =>
    queryClient
      .getQueryData<ReturnType<typeof makeListData>>(listKey)
      ?.items.map((i) => i.id);

  it("takes the item off the list at once and calls DELETE", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(listKey, makeListData(listItems()));
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useRemoveGroceryItem(), { wrapper });
    act(() => {
      result.current.mutate({ listId: 1, itemId: 10 });
    });

    await waitFor(() => expect(itemsInCache(queryClient)).toEqual([20]));
    expect(mockApiRequest).toHaveBeenCalledWith(
      "DELETE",
      "/api/meal-plan/grocery-lists/1/items/10",
    );
  });

  it("puts the item back when the server refuses", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(listKey, makeListData(listItems()));
    mockApiRequest.mockRejectedValue(new Error("Server error"));

    const { result } = renderHook(() => useRemoveGroceryItem(), { wrapper });
    await act(async () => {
      result.current.mutate({ listId: 1, itemId: 10 });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(itemsInCache(queryClient)).toEqual([10, 20]);
  });
});

describe("useClearGroceryItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const listKey = ["/api/meal-plan/grocery-lists", 1];

  it("takes the ticked items off at once and posts which", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(
      listKey,
      makeListData([
        { id: 10, name: "Milk", isChecked: false },
        { id: 20, name: "Eggs", isChecked: true },
      ]),
    );
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useClearGroceryItems(), { wrapper });
    act(() => {
      result.current.mutate({ listId: 1, which: "checked" });
    });

    await waitFor(() =>
      expect(
        queryClient
          .getQueryData<ReturnType<typeof makeListData>>(listKey)
          ?.items.map((i) => i.id),
      ).toEqual([10]),
    );
    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists/1/items/clear",
      { which: "checked" },
    );
  });

  it("rolls back on failure", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const before = makeListData([{ id: 20, name: "Eggs", isChecked: true }]);
    queryClient.setQueryData(listKey, before);
    mockApiRequest.mockRejectedValue(new Error("Server error"));

    const { result } = renderHook(() => useClearGroceryItems(), { wrapper });
    await act(async () => {
      result.current.mutate({ listId: 1, which: "all" });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(queryClient.getQueryData(listKey)).toEqual(before);
  });
});

describe("useRestoreGroceryItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("posts the removed rows and their receipt back and refetches the list", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const row = createMockGroceryListItem({
      id: 10,
      groceryListId: 1,
      name: "Milk",
    });
    mockApiRequest.mockResolvedValue({
      json: () => Promise.resolve({ items: [row], skipped: 0 }),
    });

    const { result } = renderHook(() => useRestoreGroceryItems(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        listId: 1,
        items: [row],
        receipt: "r".repeat(64),
      });
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists/1/items/restore",
      { items: [row], receipt: "r".repeat(64) },
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/meal-plan/grocery-lists", 1],
    });
  });
});
