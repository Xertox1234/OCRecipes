// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ViewInstance } from "react-native";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { useCoachHomeSheets } from "../useCoachHomeSheets";

// The way to the recipes and back: useCoachHomeSheets.trip.test.tsx.
const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("@react-navigation/native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-navigation/native")>()),
  useNavigation: () => ({
    navigate,
    addListener: () => () => {},
    getParent: () => undefined,
  }),
}));

vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: vi.fn() }));

const opener = { current: null };

describe("useCoachHomeSheets", () => {
  beforeEach(() => vi.clearAllMocks());

  it("gives the focus back to the menu after the day it opened", () => {
    const menu = { current: {} as ViewInstance };
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.openDay(menu));
    expect(result.current).toMatchObject({ dayOpen: true, anyOpen: true });
    expect(focusForScreenReader).not.toHaveBeenCalled();
    act(() => result.current.onDayOpenChange(false));
    expect(focusForScreenReader).toHaveBeenCalledExactlyOnceWith(menu);
    // Opened from its own line, that line takes it.
    act(() => result.current.onDayOpenChange(true));
    act(() => result.current.onDayOpenChange(false));
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);
  });

  it("closes the list for all the lists, once, and keeps the focus there", () => {
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.openGrocery(9, { current: {} as ViewInstance }));
    act(() => {
      result.current.openAllLists();
      result.current.openAllLists();
    });
    expect(result.current.groceryOpen).toBe(false);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("GroceryLists");
    expect(focusForScreenReader).not.toHaveBeenCalled();
  });

  it("opens one sheet at a time: a second quick tap does nothing", () => {
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => {
      result.current.openWeek(opener);
      result.current.onDayOpenChange(true);
    });
    expect(result.current).toMatchObject({ weekOpen: true, dayOpen: false });

    act(() => result.current.onWeekClosed());
    expect(result.current.anyOpen).toBe(false);
    act(() => {
      result.current.onDayOpenChange(true);
      result.current.openWeek(opener);
    });
    expect(result.current).toMatchObject({ weekOpen: false, dayOpen: true });
  });

  it("a sheet that closes late leaves the other one open", () => {
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.onDayOpenChange(true));
    act(() => result.current.onWeekClosed());
    expect(result.current.dayOpen).toBe(true);

    act(() => result.current.onDayOpenChange(false));
    act(() => result.current.openWeek(opener));
    act(() => result.current.onDayOpenChange(false));
    expect(result.current.weekOpen).toBe(true);
  });

  it("opens one grocery list, and gives the focus back to its button", () => {
    const button = { current: {} as ViewInstance };
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.openGrocery(9, button));
    expect(result.current).toMatchObject({
      anyOpen: true,
      groceryOpen: true,
      groceryListId: 9,
    });
    // Ignored, whole: neither the list nor the button to go back to changes.
    act(() => result.current.openWeek(opener));
    act(() => result.current.openGrocery(12, opener));
    expect(result.current).toMatchObject({ weekOpen: false, groceryListId: 9 });

    act(() => result.current.onGroceryClosed());
    expect(result.current.anyOpen).toBe(false);
    // Still drawn while it goes.
    expect(result.current.groceryListId).toBe(9);
    expect(focusForScreenReader).toHaveBeenCalledWith(button);
  });
});
