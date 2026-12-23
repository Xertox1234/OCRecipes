// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo, type ViewInstance } from "react-native";
import { useCoachHomeSheets } from "../useCoachHomeSheets";

const { nav } = vi.hoisted(() => {
  const heard: Record<string, () => void> = {};
  const listen = (whose: string) => (event: string, run: () => void) => {
    heard[`${whose} ${event}`] = run;
    return () => delete heard[`${whose} ${event}`];
  };
  return {
    nav: {
      heard,
      navigate: vi.fn(),
      addListener: listen("screen"),
      getParent: () => ({ addListener: listen("tab") }),
    },
  };
});
vi.mock("@react-navigation/native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-navigation/native")>()),
  useNavigation: () => nav,
}));

const opener = { current: null };

describe("useCoachHomeSheets", () => {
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

  describe("adding a meal from the week", () => {
    const focus = vi.fn();
    const button = { current: {} as ViewInstance };
    beforeEach(() => {
      vi.clearAllMocks();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = focus;
    });
    const leave = () => {
      const { result } = renderHook(() => useCoachHomeSheets());
      act(() => result.current.openWeek(button));
      act(() => {
        result.current.addMeal("2026-12-25");
        result.current.addMeal("2026-12-26");
      });
      return result;
    };

    it("closes the week and opens the recipes for that day's dinner, once", () => {
      const result = leave();
      expect(result.current.weekOpen).toBe(false);
      expect(nav.navigate.mock.calls).toEqual([
        ["RecipeBrowser", { plannedDate: "2026-12-25", mealType: "dinner" }],
      ]);
      act(() => result.current.onWeekClosed());
      // On its way to another screen, not back to the chat.
      expect(focus).not.toHaveBeenCalled();
    });

    it("comes back to the week, at that day, one time", () => {
      const result = leave();
      act(() => result.current.onWeekClosed());
      act(() => nav.heard["screen focus"]());
      expect(result.current).toMatchObject({
        weekOpen: true,
        weekDay: "2026-12-25",
      });
      expect(focus).not.toHaveBeenCalled();

      act(() => result.current.onWeekClosed());
      expect(result.current.weekDay).toBeNull();
      expect(focus).toHaveBeenCalledExactlyOnceWith(button.current, "focus");
      act(() => nav.heard["screen focus"]());
      expect(result.current.weekOpen).toBe(false);
    });

    it("leaves the week closed after a visit to another tab", () => {
      const result = leave();
      act(() => result.current.onWeekClosed());
      act(() => nav.heard["tab blur"]());
      act(() => nav.heard["screen focus"]());
      expect(result.current.weekOpen).toBe(false);
    });

    it("does nothing once the week is on its way out", () => {
      const { result } = renderHook(() => useCoachHomeSheets());
      act(() => result.current.addMeal("2026-12-25"));
      expect(nav.navigate).not.toHaveBeenCalled();
    });
  });
});
