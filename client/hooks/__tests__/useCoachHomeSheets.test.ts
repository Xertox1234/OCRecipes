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
    act(() => result.current.onDayClosed());
    expect(focusForScreenReader).toHaveBeenCalledExactlyOnceWith(menu);
  });

  it("closes whatever is open, for a step that takes the focus", () => {
    const menu = { current: {} as ViewInstance };
    const { result } = renderHook(() => useCoachHomeSheets());
    for (const open of ["openDay", "openWeek", "openSearch"] as const) {
      act(() => result.current[open](menu));
      expect(result.current.anyOpen).toBe(true);
      act(() => result.current.closeAny());
      expect(result.current.anyOpen).toBe(false);
    }
    expect(focusForScreenReader).not.toHaveBeenCalled();
  });

  it("gives the focus back after a search, unless the chat went to a result", () => {
    const search = { current: {} as ViewInstance };
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.openSearch(search));
    expect(result.current).toMatchObject({ searchOpen: true, anyOpen: true });
    act(() => result.current.closeSearch({ picked: true }));
    expect(result.current.anyOpen).toBe(false);
    expect(focusForScreenReader).not.toHaveBeenCalled();

    act(() => result.current.openSearch(search));
    act(() => result.current.closeSearch());
    expect(focusForScreenReader).toHaveBeenCalledExactlyOnceWith(search);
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
      result.current.openDay(opener);
    });
    expect(result.current).toMatchObject({ weekOpen: true, dayOpen: false });

    act(() => result.current.onWeekClosed());
    expect(result.current.anyOpen).toBe(false);
    act(() => {
      result.current.openDay(opener);
      result.current.openWeek(opener);
    });
    expect(result.current).toMatchObject({ weekOpen: false, dayOpen: true });
  });

  it("a sheet that closes late leaves the other one open", () => {
    const { result } = renderHook(() => useCoachHomeSheets());
    act(() => result.current.openDay(opener));
    act(() => result.current.onWeekClosed());
    expect(result.current.dayOpen).toBe(true);

    act(() => result.current.onDayClosed());
    act(() => result.current.openWeek(opener));
    act(() => result.current.onDayClosed());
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
