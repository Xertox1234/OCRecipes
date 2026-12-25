// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { GestureResponderEvent } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { pressTilt, usePressFeel } from "../usePressFeel";

// Shared values that last across renders, so a press shows in the next style.
vi.mock("react-native-reanimated", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const { useRef } = await import("react");
  return {
    ...real,
    useSharedValue: (init: unknown) => {
      const box = useRef(init);
      return {
        get: () => box.current,
        set: (next: unknown) => {
          box.current = next;
        },
      };
    },
  };
});

/** A press on the page at (pageX, pageY), on a 90 by 48 button at (100, 200). */
const pressAt = (pageX: number, pageY: number) =>
  ({
    // The label's own corner, which must not count.
    nativeEvent: { pageX, pageY, locationX: 1, locationY: 1 },
    currentTarget: {
      getBoundingClientRect: () => ({ x: 100, y: 200, width: 90, height: 48 }),
    },
  }) as unknown as GestureResponderEvent;

const REST = {
  transform: [
    { perspective: 500 },
    { rotateX: "0deg" },
    { rotateY: "0deg" },
    { scale: 1 },
  ],
};

describe("pressTilt", () => {
  it("tips toward the thumb, and less on a wide button", () => {
    expect(pressTilt(45, 24, 90, 48)).toEqual({ rotateX: 0, rotateY: 0 });
    expect(pressTilt(90, 48, 90, 48)).toEqual({ rotateX: -9, rotateY: 9 });
    expect(pressTilt(0, 0, 90, 48)).toEqual({ rotateX: 9, rotateY: -9 });
    expect(pressTilt(360, 24, 360, 48).rotateY).toBeCloseTo(2.25);
  });

  it("never tips further than its edge, and not at all without a size", () => {
    expect(pressTilt(200, -90, 90, 48)).toEqual({ rotateX: 9, rotateY: 9 });
    expect(pressTilt(5, 5, 0, 0)).toEqual({ rotateX: 0, rotateY: 0 });
  });
});

describe("usePressFeel", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sinks toward the thumb, measured from the button itself, then returns", () => {
    const { result, rerender } = renderHook(() => usePressFeel());
    expect(result.current.animatedStyle).toEqual(REST);

    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender();
    expect(result.current.animatedStyle).toEqual({
      transform: [
        { perspective: 500 },
        { rotateX: "-9deg" },
        { rotateY: "9deg" },
        { scale: 0.94 },
      ],
    });

    act(() => result.current.onPressOut());
    rerender();
    expect(result.current.animatedStyle).toEqual(REST);
  });

  it("only dims under Reduce Motion", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const { result, rerender } = renderHook(() => usePressFeel());
    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender();
    expect(result.current.animatedStyle).toEqual({ ...REST, opacity: 0.7 });
  });

  it("does nothing when it is not enabled", () => {
    const { result, rerender } = renderHook(() =>
      usePressFeel({ enabled: false }),
    );
    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender();
    expect(result.current.animatedStyle).toEqual(REST);
  });

  it("comes back up when it is switched off under the thumb", () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => usePressFeel({ enabled }),
      { initialProps: { enabled: true } },
    );
    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender({ enabled: false });
    rerender({ enabled: false });
    expect(result.current.animatedStyle).toEqual(REST);
  });
});
