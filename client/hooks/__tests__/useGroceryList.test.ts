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
  useUpdateGroceryItemAmount,
  useAddTickedToPantry,
} from "../useGroceryList";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { ApiError } from "@/lib/api-error";
import { shouldSurfaceQueryError } from "@/lib/query-client";
import { createMockGroceryListItem } from "../../../server/__tests__/factories";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/query-client")>()),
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

  it("fails without the app-wide message: the chat's home reads them unasked", () => {
    const { wrapper, queryClient } = createQueryWrapper();
    renderHook(() => useGroceryLists(), { wrapper });
    const [read] = queryClient.getQueryCache().getAll();
    expect(shouldSurfaceQueryError(new Error("500: x"), read.meta)).toBe(false);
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

  it("sends a typed add's pack count and asks the server to bump", async () => {
    const { wrapper } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 1, name: "Milk", bumped: true }),
    });
    const { result } = renderHook(() => useAddManualGroceryItem(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        listId: 3,
        name: "Milk",
        quantity: "2",
        unit: "L",
        count: 2,
        bump: true,
      });
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/grocery-lists/3/items",
      {
        name: "Milk",
        quantity: "2",
        unit: "L",
        count: 2,
        bump: true,
        category: undefined,
      },
    );
  });
});

describe("useUpdateGroceryItemAmount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const listKey = ["/api/meal-plan/grocery-lists", 1];
  const seed = (
    queryClient: ReturnType<typeof createQueryWrapper>["queryClient"],
  ) =>
    queryClient.setQueryData(listKey, {
      ...makeListData([]),
      items: [
        {
          id: 10,
          name: "Milk",
          isChecked: false,
          quantity: "2.00",
          unit: "L",
          count: 1,
        },
        {
          id: 20,
          name: "Eggs",
          isChecked: false,
          quantity: "12.00",
          unit: null,
          count: 1,
        },
      ],
    });
  const milk = (
    queryClient: ReturnType<typeof createQueryWrapper>["queryClient"],
  ) =>
    queryClient
      .getQueryData<{
        items: {
          id: number;
          quantity: string | null;
          unit: string | null;
          count: number;
        }[];
      }>(listKey)
      ?.items.find((i) => i.id === 10);

  it("shows the new amount at once and PUTs the absolute value", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    seed(queryClient);
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useUpdateGroceryItemAmount(), {
      wrapper,
    });
    act(() => {
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 2,
        unit: "L",
        count: 3,
      });
    });

    await waitFor(() =>
      expect(milk(queryClient)).toMatchObject({
        quantity: "2",
        unit: "L",
        count: 3,
      }),
    );
    expect(mockApiRequest).toHaveBeenCalledWith(
      "PUT",
      "/api/meal-plan/grocery-lists/1/items/10",
      { quantity: 2, unit: "L", count: 3 },
    );
  });

  it("sends remember only for an Amount picker choice", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    seed(queryClient);
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useUpdateGroceryItemAmount(), {
      wrapper,
    });
    act(() => {
      result.current.mutate({
        listId: 1,
        itemId: 20,
        quantity: 1,
        unit: "box",
        count: 1,
        remember: true,
      });
    });

    await waitFor(() =>
      expect(mockApiRequest).toHaveBeenCalledWith(
        "PUT",
        "/api/meal-plan/grocery-lists/1/items/20",
        { quantity: 1, unit: "box", count: 1, remember: true },
      ),
    );
  });

  it("puts the old amount back and says so when the server refuses", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    seed(queryClient);
    mockApiRequest.mockRejectedValue(new Error("Server error"));
    const onFailed = vi.fn();

    const { result } = renderHook(
      () => useUpdateGroceryItemAmount({ onFailed }),
      { wrapper },
    );
    await act(async () => {
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 2,
        unit: "L",
        count: 3,
      });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(milk(queryClient)).toMatchObject({
      quantity: "2.00",
      unit: "L",
      count: 1,
    });
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("unticks a ticked row at once when its amount grows, as the server does", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(listKey, {
      ...makeListData([]),
      items: [
        {
          id: 10,
          name: "Eggs",
          isChecked: true,
          addedToPantry: true,
          quantity: "6.00",
          unit: null,
          count: 1,
        },
        {
          id: 20,
          name: "Milk",
          isChecked: true,
          addedToPantry: true,
          quantity: "2.00",
          unit: "L",
          count: 2,
        },
      ],
    });
    mockApiRequest.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useUpdateGroceryItemAmount(), {
      wrapper,
    });

    act(() => {
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 7,
        unit: null,
        count: 1,
      });
      // Smaller: stays ticked.
      result.current.mutate({
        listId: 1,
        itemId: 20,
        quantity: 2,
        unit: "L",
        count: 1,
      });
    });

    await waitFor(() => {
      const items = queryClient.getQueryData<{
        items: {
          id: number;
          isChecked: boolean;
          addedToPantry: boolean;
          count: number;
        }[];
      }>(listKey)?.items;
      expect(items?.find((i) => i.id === 10)).toMatchObject({
        isChecked: false,
        addedToPantry: false,
      });
      expect(items?.find((i) => i.id === 20)).toMatchObject({
        isChecked: true,
        addedToPantry: true,
        count: 1,
      });
    });
  });

  it("a failure puts back only its own row, not changes made since", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    seed(queryClient);
    let fail: (e: Error) => void = () => {};
    mockApiRequest.mockReturnValue(
      new Promise((_r, reject) => (fail = reject)),
    );
    const { result } = renderHook(() => useUpdateGroceryItemAmount(), {
      wrapper,
    });

    act(() => {
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 2,
        unit: "L",
        count: 3,
      });
    });
    await waitFor(() => expect(milk(queryClient)?.count).toBe(3));
    // Something else changes on the list while the request is out.
    queryClient.setQueryData(
      listKey,
      (old: { items: { id: number; isChecked: boolean }[] }) => ({
        ...old,
        items: old.items.map((i) =>
          i.id === 20 ? { ...i, isChecked: true } : i,
        ),
      }),
    );

    await act(async () => {
      fail(new Error("offline"));
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    const items = queryClient.getQueryData<{
      items: { id: number; isChecked: boolean; count: number }[];
    }>(listKey)?.items;
    expect(items?.find((i) => i.id === 10)?.count).toBe(1);
    expect(items?.find((i) => i.id === 20)?.isChecked).toBe(true);
  });

  it("refetches the list only once the last of several taps settles", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    seed(queryClient);
    const pending: ((v: unknown) => void)[] = [];
    mockApiRequest.mockImplementation(
      () =>
        new Promise((resolve) =>
          pending.push(() =>
            resolve({ ok: true, json: () => Promise.resolve({}) }),
          ),
        ),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useUpdateGroceryItemAmount(), {
      wrapper,
    });
    act(() => {
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 2,
        unit: "L",
        count: 2,
      });
      result.current.mutate({
        listId: 1,
        itemId: 10,
        quantity: 2,
        unit: "L",
        count: 3,
      });
    });
    await waitFor(() => expect(pending).toHaveLength(2));

    await act(async () => {
      pending[0]!(undefined);
    });
    // A refetch now would bring back count 2 under the second tap's 3.
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(milk(queryClient)?.count).toBe(3);

    await act(async () => {
      pending[1]!(undefined);
    });
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: listKey }),
    );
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

  it("keeps a later tick when an earlier one fails, then refetches once", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const key = ["/api/meal-plan/grocery-lists", 1];
    queryClient.setQueryData(
      key,
      makeListData([
        { id: 10, name: "Milk", isChecked: false },
        { id: 20, name: "Eggs", isChecked: false },
      ]),
    );
    const refetch = vi.spyOn(queryClient, "invalidateQueries");
    const answers: { ok: () => void; fail: () => void }[] = [];
    mockApiRequest.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          answers.push({
            ok: () => resolve({ json: async () => ({}) }),
            fail: () => reject(new Error("Server error")),
          }),
        ),
    );
    const { result } = renderHook(() => useToggleGroceryItem(), { wrapper });
    act(() => {
      result.current.mutate({ listId: 1, itemId: 10, isChecked: true });
      result.current.mutate({ listId: 1, itemId: 20, isChecked: true });
    });
    await waitFor(() => expect(answers).toHaveLength(2));
    const ticks = () =>
      queryClient
        .getQueryData<ReturnType<typeof makeListData>>(key)
        ?.items.map((i) => i.isChecked);

    answers[0].fail();
    await waitFor(() => expect(ticks()).toEqual([false, true]));
    // A read now would come back before the second tick is saved.
    expect(refetch).not.toHaveBeenCalled();
    answers[1].ok();
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    expect(ticks()).toEqual([false, true]);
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

describe("ticks and amounts still being saved together", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const key = (listId: number) => ["/api/meal-plan/grocery-lists", listId];
  const milk = { id: 10, name: "Milk", quantity: "2.00", unit: "L", count: 1 };
  const three = { listId: 1, itemId: 10, quantity: 2, unit: "L", count: 3 };

  /** Both hooks over lists 1 and 2, with every request held open. */
  function open(isChecked = false) {
    const { wrapper, queryClient } = createQueryWrapper();
    for (const id of [1, 2]) {
      queryClient.setQueryData(key(id), {
        ...makeListData([]),
        items: [{ ...milk, isChecked }],
      });
    }
    const answers: { ok: () => void; fail: () => void }[] = [];
    mockApiRequest.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          answers.push({
            ok: () => resolve({ json: async () => ({}) }),
            fail: () => reject(new Error("Server error")),
          }),
        ),
    );
    const onFailed = vi.fn();
    const { result } = renderHook(
      () => ({
        tick: useToggleGroceryItem({ onFailed }),
        amount: useUpdateGroceryItemAmount(),
      }),
      { wrapper },
    );
    return {
      answers,
      onFailed,
      queryClient,
      hooks: result,
      refetch: vi.spyOn(queryClient, "invalidateQueries"),
      row: () =>
        queryClient.getQueryData<{
          items: { isChecked: boolean; count: number }[];
        }>(key(1))?.items[0],
    };
  }

  it("refetches each list once its own changes are saved", async () => {
    const { answers, hooks, refetch } = open();
    act(() => {
      hooks.current.tick.mutate({ listId: 1, itemId: 10, isChecked: true });
      hooks.current.tick.mutate({ listId: 2, itemId: 10, isChecked: true });
    });
    await waitFor(() => expect(answers).toHaveLength(2));
    answers[0].ok();
    await waitFor(() =>
      expect(refetch).toHaveBeenCalledWith({ queryKey: key(1) }),
    );
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a tick", 0],
    ["an amount", 1],
  ])("does not refetch over the other when %s is saved", async (_n, first) => {
    const { answers, hooks, refetch } = open();
    act(() => {
      hooks.current.tick.mutate({ listId: 1, itemId: 10, isChecked: true });
      hooks.current.amount.mutate({ ...three, count: 1 });
    });
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[first].ok());
    const saved = first === 0 ? "tick" : "amount";
    await waitFor(() => expect(hooks.current[saved].isSuccess).toBe(true));
    expect(refetch).not.toHaveBeenCalled();
    answers[1 - first].ok();
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
  });

  it("keeps a tick when an earlier amount fails", async () => {
    const { answers, hooks, row } = open();
    act(() => hooks.current.amount.mutate(three));
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() =>
      hooks.current.tick.mutate({ listId: 1, itemId: 10, isChecked: true }),
    );
    await waitFor(() => expect(answers).toHaveLength(2));
    answers[0].fail();
    await waitFor(() => expect(row()?.count).toBe(1));
    expect(row()?.isChecked).toBe(true);
  });

  it("keeps an amount when an earlier tick fails", async () => {
    const { answers, hooks, row } = open(true);
    act(() =>
      hooks.current.tick.mutate({ listId: 1, itemId: 10, isChecked: false }),
    );
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => hooks.current.amount.mutate(three));
    await waitFor(() => expect(answers).toHaveLength(2));
    answers[0].fail();
    await waitFor(() =>
      expect(row()).toMatchObject({ isChecked: true, count: 3 }),
    );
  });

  // A tick made offline is saved with its `meta` and goes out after a restart
  // without this hook, so the global toast must stay on for it.
  it.each([
    ["a refusal, which the global toast skips", "429: slow", 1],
    ["no server fault, which it shows", "500: down", 0],
  ])("tells its screen of %s", async (_name, message, times) => {
    const { hooks, onFailed, queryClient } = open();
    mockApiRequest.mockRejectedValue(new Error(message));
    act(() =>
      hooks.current.tick.mutate({ listId: 1, itemId: 10, isChecked: true }),
    );
    await waitFor(() => expect(hooks.current.tick.isError).toBe(true));
    expect(onFailed).toHaveBeenCalledTimes(times);
    const [sent] = queryClient.getMutationCache().getAll();
    expect(sent.options.meta?.silentError).toBeUndefined();
  });

  it("keeps the latest amount when an earlier one fails", async () => {
    const { answers, hooks, row } = open();
    act(() => hooks.current.amount.mutate({ ...three, count: 2 }));
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => hooks.current.amount.mutate(three));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[0].fail());
    expect(row()?.count).toBe(3);
  });

  it("ticks a row again when the bigger amount that unticked it fails", async () => {
    const { answers, hooks, row } = open(true);
    act(() => hooks.current.amount.mutate(three));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(row()?.isChecked).toBe(false);
    answers[0].fail();
    await waitFor(() =>
      expect(row()).toMatchObject({ isChecked: true, count: 1 }),
    );
  });
});

describe("useAddTickedToPantry beside other changes to the list", () => {
  const key = ["/api/meal-plan/grocery-lists", 1];
  const row = { quantity: "2.00", unit: "L", count: 1, isChecked: true };

  /** Every request is held open; `answer` lets the first match through. */
  function open() {
    vi.clearAllMocks();
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(key, {
      ...makeListData([]),
      items: [
        { ...row, id: 10, name: "Milk" },
        { ...row, id: 20, name: "Eggs" },
      ],
    });
    const held: { call: string; ok: () => void }[] = [];
    mockApiRequest.mockImplementation(
      (method: string, url: string) =>
        new Promise((resolve) =>
          held.push({
            call: `${method} ${url.replace("/api/meal-plan/grocery-lists", "")}`,
            ok: () => resolve({ json: async () => ({ added: 1, left: 0 }) }),
          }),
        ),
    );
    const onAdded = vi.fn();
    const { result } = renderHook(
      () => ({
        pantry: useAddTickedToPantry({ onAdded, onFailed: vi.fn() }),
        tick: useToggleGroceryItem(),
        amount: useUpdateGroceryItemAmount(),
        remove: useRemoveGroceryItem(),
      }),
      { wrapper },
    );
    const calls = () => held.map(({ call }) => call);
    const sent = (call: string) =>
      waitFor(() => expect(calls()).toContain(call));
    return {
      hooks: result,
      calls,
      sent,
      onAdded,
      refetch: vi.spyOn(queryClient, "invalidateQueries"),
      answer: (call: string) =>
        act(async () => held.find((h) => h.call === call)?.ok()),
    };
  }
  const POST = "POST /1/add-ticked-to-pantry";

  it.each([
    [
      "an amount",
      "PUT /1/items/10",
      (hooks: ReturnType<typeof open>["hooks"]) =>
        hooks.current.amount.mutate({
          listId: 1,
          itemId: 10,
          quantity: 2,
          unit: "L",
          count: 3,
        }),
    ],
    [
      "a removal",
      "DELETE /1/items/10",
      (hooks: ReturnType<typeof open>["hooks"]) =>
        hooks.current.remove.mutate({ listId: 1, itemId: 10 }),
    ],
  ])("waits for %s on its way", async (_name, call, change) => {
    const { hooks, calls, sent, answer } = open();
    act(() => change(hooks));
    await sent(call);
    act(() => hooks.current.pantry.mutate({ listId: 1 }));
    await act(async () => {});
    expect(calls()).not.toContain(POST);
    await answer(call);
    await sent(POST);
  });

  it("does not wait for another list", async () => {
    const { hooks, sent } = open();
    act(() => hooks.current.remove.mutate({ listId: 2, itemId: 10 }));
    await sent("DELETE /2/items/10");
    act(() => hooks.current.pantry.mutate({ listId: 1 }));
    await sent(POST);
  });

  it("says which list, and reads it again only once a later tick is saved", async () => {
    const { hooks, sent, answer, onAdded, refetch } = open();
    act(() => hooks.current.pantry.mutate({ listId: 1 }));
    await sent(POST);
    act(() =>
      hooks.current.tick.mutate({ listId: 1, itemId: 20, isChecked: false }),
    );
    await sent("PUT /1/items/20");
    await answer(POST);
    await waitFor(() =>
      expect(onAdded).toHaveBeenCalledWith({ added: 1, left: 0 }, 1),
    );
    expect(refetch).not.toHaveBeenCalledWith({ queryKey: key });
    await answer("PUT /1/items/20");
    await waitFor(() =>
      expect(refetch).toHaveBeenCalledWith({ queryKey: key }),
    );
    await waitFor(() => expect(hooks.current.pantry.isPending).toBe(false));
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
