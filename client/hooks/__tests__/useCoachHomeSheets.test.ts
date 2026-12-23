// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useCoachHomeSheets } from "../useCoachHomeSheets";

// The way to the recipes and back: useCoachHomeSheets.trip.test.tsx.
vi.mock("@react-navigation/native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-navigation/native")>()),
  useNavigation: () => ({
    addListener: () => () => {},
    getParent: () => undefined,
  }),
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
});
