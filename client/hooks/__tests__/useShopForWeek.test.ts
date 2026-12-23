// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import { AccessibilityInfo } from "react-native";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { ApiError } from "@/lib/api-error";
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
const list = (items: number) => ({
  json: async () => ({ id: 9, items: Array.from({ length: items }) }),
});
const deletes = () => api.mock.calls.filter(([method]) => method === "DELETE");

let say: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  say = vi
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockImplementation(() => {});
  api.mockImplementation(async (method: string) =>
    method === "POST" ? list(12) : { ok: true, status: 204 },
  );
});
afterEach(() => onlineManager.setOnline(true));

const start = () => {
  const open = vi.fn();
  const { wrapper } = createQueryWrapper();
  return { open, ...renderHook(() => useShopForWeek(open), { wrapper }) };
};
const made = async () => {
  const hook = start();
  act(() => hook.result.current.shop(START, "1,2"));
  await waitFor(() => expect(hook.result.current.list).not.toBeNull());
  return hook;
};

describe("useShopForWeek", () => {
  it("makes one list for the seven days, however often it is tapped", async () => {
    const { result } = start();
    act(() => {
      result.current.shop(START, "1,2");
      result.current.shop(START, "1,2");
    });
    expect(result.current.making).toBe(true);
    await waitFor(() => expect(result.current.making).toBe(false));
    expect(api).toHaveBeenCalledTimes(1);
    // Over the month's end: still the seventh day.
    expect(api).toHaveBeenCalledWith("POST", LISTS, {
      startDate: START,
      endDate: "2027-01-03",
    });
    expect(result.current.list).toEqual({
      id: 9,
      count: 12,
      meals: "1,2",
      undone: false,
    });
    expect(say).toHaveBeenCalledWith("Grocery list made, 12 items");
  });

  it("opens the list it made", async () => {
    const { result, open } = await made();
    act(() => result.current.open());
    expect(open).toHaveBeenCalledWith(9);
  });

  it("undoes only that list, and says so", async () => {
    const { result } = await made();
    act(() => {
      result.current.undo();
      result.current.undo();
    });
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    expect(deletes()).toEqual([["DELETE", `${LISTS}/9`]]);
  });

  it("counts a list already deleted elsewhere as undone", async () => {
    const { result } = await made();
    api.mockRejectedValue(new ApiError("404: gone", "NOT_FOUND", 404));
    act(() => result.current.undo());
    await waitFor(() => expect(result.current.list?.undone).toBe(true));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps the list, and Undo, when the undo fails", async () => {
    const { result } = await made();
    api.mockRejectedValue(new ApiError("500: down", undefined, 500));
    act(() => result.current.undo());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't undo the grocery list. Try again.",
      ),
    );
    expect(result.current.list?.undone).toBe(false);
    expect(result.current.undoing).toBe(false);
  });

  it("leaves no empty list behind when the meals need nothing", async () => {
    api.mockImplementation(async (method: string) =>
      method === "POST" ? list(0) : { ok: true, status: 204 },
    );
    const { result } = start();
    act(() => result.current.shop(START, "1"));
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
    act(() => result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This week needs too many items for one list. Choose fewer days in Groceries.",
      ),
    );
    api.mockRejectedValueOnce(new ApiError("500: down", undefined, 500));
    act(() => result.current.shop(START, "1"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenLastCalledWith(
        "Couldn't make the grocery list. Try again.",
      ),
    );
    act(() => result.current.shop(START, "1"));
    await waitFor(() => expect(result.current.list?.id).toBe(9));
  });

  it("makes nothing offline, now or once back online", async () => {
    onlineManager.setOnline(false);
    const { result } = start();
    act(() => result.current.shop(START, "1"));
    expect(toast.error).toHaveBeenCalledWith(
      "You're offline. Connect to make a grocery list.",
    );
    act(() => onlineManager.setOnline(true));
    await Promise.resolve();
    expect(api).not.toHaveBeenCalled();
  });
});
