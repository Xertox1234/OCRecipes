// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { Platform, type GestureResponderEvent } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { flatPress, pressTilt, usePressFeel } from "../usePressFeel";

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

type Matrix = number[][];
const times = (a: Matrix, b: Matrix): Matrix =>
  a.map((row) =>
    b[0].map((_, c) => row.reduce((t, v, i) => t + v * b[i][c], 0)),
  );
/** Where React Native puts (x, y) with these four transforms in a list. */
function listed(x: number, y: number, rx: number, ry: number, scale: number) {
  const [a, b] = [(rx * Math.PI) / 180, (ry * Math.PI) / 180];
  const [cos, sin] = [Math.cos, Math.sin];
  // Rows times matrices, as React Native has them: the last one goes first.
  const [[px, py, , w]] = [
    [
      [scale, 0, 0, 0],
      [0, scale, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ],
    [
      [cos(b), 0, -sin(b), 0],
      [0, 1, 0, 0],
      [sin(b), 0, cos(b), 0],
      [0, 0, 0, 1],
    ],
    [
      [1, 0, 0, 0],
      [0, cos(a), sin(a), 0],
      [0, -sin(a), cos(a), 0],
      [0, 0, 0, 1],
    ],
    [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, -1 / 500],
      [0, 0, 0, 1],
    ],
  ].reduce<Matrix>(times, [[x, y, 0, 1]]);
  return { x: px / w, y: py / w };
}

describe("flatPress", () => {
  it.each([
    [45, 24],
    [-45, 24],
    [45, -24],
    [0, 0],
  ])("puts (%d, %d) where the tilt does, with no depth", (x, y) => {
    const m = flatPress(-9, 6, 0.94);
    const at = (i: number) => x * m[i] + y * m[4 + i] + m[12 + i];
    const want = listed(x, y, -9, 6, 0.94);
    expect(at(0) / at(3)).toBeCloseTo(want.x, 6);
    expect(at(1) / at(3)).toBeCloseTo(want.y, 6);
    // Depth is what makes iOS cut through the views beside it.
    expect(at(2)).toBeCloseTo(0, 12);
  });
});

describe("usePressFeel", () => {
  const { OS } = Platform;
  beforeEach(() => {
    Platform.OS = "android";
  });
  afterEach(() => {
    Platform.OS = OS;
    vi.restoreAllMocks();
  });

  it("gives iOS the same press without its depth", () => {
    Platform.OS = "ios";
    const { result, rerender } = renderHook(() => usePressFeel());
    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender();
    expect(result.current.animatedStyle).toEqual({
      transform: [{ matrix: flatPress(-9, 9, 0.94) }],
    });
  });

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

  it("keeps a button's own dimming under Reduce Motion", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const { result, rerender } = renderHook((props) => usePressFeel(props), {
      initialProps: { enabled: true, opacity: 1 },
    });
    act(() => result.current.onPressIn(pressAt(190, 248)));
    rerender({ enabled: false, opacity: 0.5 });
    rerender({ enabled: false, opacity: 0.5 });
    // Written, not left out: Reanimated keeps the last value of a missing key.
    expect(result.current.animatedStyle).toEqual({ ...REST, opacity: 0.5 });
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
