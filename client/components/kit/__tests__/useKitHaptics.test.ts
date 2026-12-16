// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import * as Haptics from "expo-haptics";

import { useKitHaptics } from "../useKitHaptics";

const impact = vi.fn();
const notification = vi.fn();
const selection = vi.fn();

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ impact, notification, selection, disabled: false }),
}));

describe("useKitHaptics", () => {
  beforeEach(() => {
    impact.mockReset();
    notification.mockReset();
    selection.mockReset();
  });

  it("maps each named haptic onto the app's haptics hook", () => {
    const { result } = renderHook(() => useKitHaptics());
    act(() => {
      result.current("tap");
      result.current("confirm");
      result.current("success");
      result.current("warning");
      result.current("error");
    });
    expect(impact.mock.calls).toEqual([
      [Haptics.ImpactFeedbackStyle.Light],
      [Haptics.ImpactFeedbackStyle.Medium],
    ]);
    expect(notification.mock.calls).toEqual([
      [Haptics.NotificationFeedbackType.Success],
      [Haptics.NotificationFeedbackType.Warning],
      [Haptics.NotificationFeedbackType.Error],
    ]);
  });

  it("thins out fast detents so a ruler drag ticks instead of buzzing", () => {
    const now = vi.spyOn(Date, "now");
    const { result } = renderHook(() => useKitHaptics());
    act(() => {
      now.mockReturnValue(1000);
      result.current("detent");
      now.mockReturnValue(1010);
      result.current("detent");
      now.mockReturnValue(1100);
      result.current("detent");
    });
    expect(selection).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});
