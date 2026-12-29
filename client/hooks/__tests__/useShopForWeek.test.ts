// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { AccessibilityInfo } from "react-native";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { ApiError } from "@/lib/api-error";
import { COACH_DAYS_KEY } from "@/lib/query-keys";
import { ErrorCode } from "@shared/constants/error-codes";
import { useShopForWeek } from "../useShopForWeek";

const { api, toast } = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toast }));

const LISTS = "/api/meal-plan/grocery-lists";
const START = "2026-12-28";
const row = (id: number) => ({
  id,
  quantity: "1.00",
  unit: "cup",
  count: 1,
  isChecked: false,
  addedToPantry: false,
});
const list = (items: number) => ({
  json: async () => ({
    id: 9,
    items: Array.from({ length: items }, (_, i) => row(i + 1)),
  }),
});
/** The lists the server has, as Groceries reads them. */
let lists: { id: number }[];
/** The new list's items as they are now. */
let now: ReturnType<typeof row>[];
const respond = (items: number) => async (method: string, url?: string) => {
  if (method === "POST") return list(items);
  if (method === "DELETE") return { ok: true, status: 204 };
  return {
    json: async () => (url === LISTS ? lists : { id: 9, items: now }),
  };
};
const posts = () => api.mock.calls.filter(([method]) => method === "POST");
const deletes = () => api.mock.calls.filter(([method]) => method === "DELETE");

let say: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  say = vi
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockImplementation(() => {});
  lists = [{ id: 9 }];
  now = Array.from({ length: 12 }, (_, i) => row(i + 1));
  api.mockImplementation(respond(12));
});
afterEach(() => onlineManager.setOnline(true));

const start = () => {
  const open = vi.fn();
  const { wrapper, queryClient } = createQueryWrapper();
  return {
    open,
    queryClient,
    ...renderHook(() => useShopForWeek(open), { wrapper }),
  };
};
const made = async () => {
  const hook = start();
  act(() => void hook.result.current.shop(START, "1,2"));
  await waitFor(() => expect(hook.result.current.list).not.toBeNull());
  return hook;
};

/** Whether the calendar's counts were asked for again. */
const recounted = (queryClient: QueryClient) =>
  queryClient.getQueryState(COACH_DAYS_KEY)?.isInvalidated;

describe("useShopForWeek", () => {
  it("has the calendar count the list, and count again once undone", async () => {
    const hook = start();
    hook.queryClient.setQueryData(COACH_DAYS_KEY, []);
    act(() => void hook.result.current.shop(START, "1,2"));
    await waitFor(() => expect(hook.result.current.list).not.toBeNull());
    expect(recounted(hook.queryClient)).toBe(true);
    hook.queryClient.setQueryData(COACH_DAYS_KEY, []);
    expect(recounted(hook.queryClient)).toBe(false);
    act(() => {
      hook.result.current.undo();
    });
    await waitFor(() => expect(hook.result.current.list?.undone).toBe(true));
    expect(recounted(hook.queryClient)).toBe(true);
  });

  it("makes one list for the seven days, however often it is tapped", async () => {
    const { result } = start();
    act(() => {
      expect(result.current.shop(START, "1,2")).toBe(true);
      // Did not begin: the first is still running.
      expect(result.current.shop(START, "1,2")).toBe(false);
    });
    expect(result.current.making).toBe(true);
    await waitFor(() => expect(result.current.making).toBe(false));
    expect(posts()).toHaveLength(1);
    // Over the month's end: still the seventh day.
    expect(api).toHaveBeenCalledWith("POST", LISTS, {
      startDate: START,
      endDate: "2027-01-03",
      skipEaten: true,
    });
    expect(result.current.list).toEqual({
      id: 9,
      count: 12,
      meals: "1,2",
      undone: false,
      opened: false,
    });
    expect(say.mock.calls).toEqual([
      ["Making your grocery list"],
      ["Grocery list made, 12 items"],
    ]);
  });

  it("opens the list it made", async () => {
    const { result, open } = await made();
    const button = { current: null };
    act(() => result.current.open(button));
    expect(open).toHaveBeenCalledWith(9, button);
  });

  it("undoes only that list, and says so", async () => {
    const { result } = await made();
    act(() => {
      result.current.undo();
      result.current.undo();
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    expect(deletes()).toEqual([["DELETE", `${LISTS}/9`]]);
    expect(say).toHaveBeenCalledWith("Undoing the grocery list");
  });

  it("keeps saying it was undone once the list is gone", async () => {
    const { result, queryClient } = await made();
    lists = [];
    act(() => {
      result.current.undo();
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    await act(() => queryClient.invalidateQueries({ queryKey: [LISTS] }));
    expect(result.current.list?.undone).toBe(true);
  });

  it("forgets a list deleted in Groceries", async () => {
    const { result, queryClient } = await made();
    await act(() => queryClient.invalidateQueries({ queryKey: [LISTS] }));
    expect(result.current.list?.id).toBe(9);
    lists = [];
    await act(() => queryClient.invalidateQueries({ queryKey: [LISTS] }));
    await waitFor(() => expect(result.current.list).toBeNull());
  });

  it("doesn't take lists read before it was made for its deletion", async () => {
    const hook = start();
    hook.queryClient.setQueryData([LISTS], [{ id: 1 }], { updatedAt: 1 });
    api.mockImplementation(async (method: string) =>
      method === "POST" ? list(12) : new Promise(() => {}),
    );
    act(() => void hook.result.current.shop(START, "1,2"));
    await waitFor(() => expect(hook.result.current.list?.id).toBe(9));
  });

  // It may have been changed since: Undo would delete that too.
  it("knows when the list has been seen, by any way in", async () => {
    const { result, queryClient } = await made();
    expect(result.current.list?.opened).toBe(false);
    act(() => {
      queryClient.setQueryData([LISTS, 9], { id: 9, items: [] });
    });
    await waitFor(() => expect(result.current.list?.opened).toBe(true));
  });

  // The Coach's grocery card adds to the newest list without opening it.
  it.each([
    ["an item added", () => now.push(row(13))],
    ["an item ticked", () => (now[0]!.isChecked = true)],
    ["an amount raised", () => (now[0]!.quantity = "2.00")],
    ["a unit changed", () => (now[0]!.unit = "kg")],
    ["an item put in the pantry", () => (now[0]!.addedToPantry = true)],
  ])(
    "keeps a list with %s since, and stops offering Undo",
    async (_, change) => {
      const { result } = await made();
      change();
      act(() => {
        result.current.undo();
      });
      await waitFor(() =>
        expect(toast.info).toHaveBeenCalledWith(
          "This list has changed since, so it was kept. You can delete it in Groceries.",
        ),
      );
      expect(deletes()).toHaveLength(0);
      expect(result.current.list).toMatchObject({
        undone: false,
        opened: true,
      });
    },
  );

  it("says whether an undo began", async () => {
    const { result } = await made();
    onlineManager.setOnline(false);
    act(() => {
      expect(result.current.undo()).toBe(false);
    });
    onlineManager.setOnline(true);
    act(() => {
      expect(result.current.undo()).toBe(true);
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
  });

  it("never makes and undoes at once", async () => {
    const { result } = await made();
    let finish = (_: unknown) => {};
    const wait = () => new Promise((resolve) => (finish = resolve));
    api.mockImplementation((method: string, url: string) =>
      method === "GET" ? respond(12)(method, url) : wait(),
    );
    act(() => {
      result.current.shop(START, "1,2,3");
      result.current.undo();
    });
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(deletes()).toHaveLength(0);
    await act(async () => finish(list(12)));
    await waitFor(() => expect(result.current.making).toBe(false));
    act(() => {
      result.current.undo();
      result.current.shop(START, "1");
    });
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(posts()).toHaveLength(2);
    await act(async () => finish({ ok: true, status: 204 }));
  });

  it("counts a list already deleted elsewhere as undone", async () => {
    const { result, queryClient } = await made();
    queryClient.setQueryData(COACH_DAYS_KEY, []);
    api.mockRejectedValue(new ApiError("404: gone", "NOT_FOUND", 404));
    act(() => {
      result.current.undo();
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    expect(recounted(queryClient)).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps the list, and Undo, when the undo fails", async () => {
    const { result } = await made();
    api.mockRejectedValue(new ApiError("500: down", undefined, 500));
    act(() => {
      result.current.undo();
    });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't undo the grocery list. Try again.",
      ),
    );
    expect(result.current.list?.undone).toBe(false);
    expect(result.current.undoing).toBe(false);
  });

  // The two above stop at the read before it.
  const deleteFails = (error: ApiError) =>
    api.mockImplementation((method: string, url: string) =>
      method === "DELETE" ? Promise.reject(error) : respond(12)(method, url),
    );

  it("counts a list deleted just before its own delete as undone", async () => {
    const { result } = await made();
    deleteFails(new ApiError("404: gone", "NOT_FOUND", 404));
    act(() => {
      result.current.undo();
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    expect(deletes()).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps the list, and Undo, when only the delete fails", async () => {
    const { result } = await made();
    deleteFails(new ApiError("500: down", undefined, 500));
    act(() => {
      result.current.undo();
    });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't undo the grocery list. Try again.",
      ),
    );
    expect(deletes()).toHaveLength(1);
    expect(result.current.list).toMatchObject({ undone: false, opened: false });
  });

  it("leaves no empty list behind when the meals need nothing", async () => {
    api.mockImplementation(respond(0));
    const { result } = start();
    act(() => void result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "Nothing to shop for: these meals have no ingredients saved.",
      ),
    );
    expect(deletes()).toEqual([["DELETE", `${LISTS}/9`]]);
    expect(result.current.list).toBeNull();
    expect(result.current.making).toBe(false);
  });

  it("says why when the server refuses, and can be tapped again", async () => {
    api.mockRejectedValueOnce(
      new ApiError("400: many", ErrorCode.LIMIT_REACHED, 400),
    );
    const { result } = start();
    act(() => void result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This week needs too many items for one list. Choose fewer days in Groceries.",
      ),
    );
    api.mockRejectedValueOnce(new ApiError("500: down", undefined, 500));
    act(() => void result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenLastCalledWith(
        "Couldn't make the grocery list. Try again.",
      ),
    );
    act(() => void result.current.shop(START, "1"));
    await waitFor(() => expect(result.current.list?.id).toBe(9));
  });

  it("says to delete a list when there are as many as there can be", async () => {
    api.mockRejectedValueOnce(
      new ApiError("400: full", ErrorCode.GROCERY_LISTS_FULL, 400),
    );
    const { result } = start();
    act(() => void result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "You have 50 grocery lists, the most you can keep. Delete one in Groceries first.",
      ),
    );
  });

  it("makes nothing offline, now or once back online", async () => {
    onlineManager.setOnline(false);
    const { result } = start();
    act(() => void result.current.shop(START, "1"));
    expect(toast.error).toHaveBeenCalledWith(
      "You're offline. Connect to make a grocery list.",
    );
    act(() => onlineManager.setOnline(true));
    await Promise.resolve();
    expect(api).not.toHaveBeenCalled();
  });
});
