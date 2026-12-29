// @vitest-environment jsdom
/** The Coach's grocery rows: the label grows with the drag and pops at 100. */
import React from "react";
import { Text } from "react-native";
import { act } from "@testing-library/react";
import type { SharedValue } from "react-native-reanimated";
import type {
  SwipeableMethods,
  SwipeableProps,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { renderComponent } from "../../../test/utils/render-component";
import { SwipeableRow } from "../SwipeableRow";

/** What the library was given, and each side's watch on the drag. */
const lib = vi.hoisted(() => ({
  props: null as unknown,
  drag: { value: 0 },
  watches: [] as {
    read: () => unknown;
    tell: (now: unknown, was: unknown) => void;
  }[],
}));
vi.mock(
  "react-native-gesture-handler/ReanimatedSwipeable",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    default: (props: SwipeableProps) => {
      lib.props = props;
      const at = { value: 0 } as SharedValue<number>;
      const drag = lib.drag as SharedValue<number>;
      const methods = {} as SwipeableMethods;
      return (
        <div>
          {props.renderLeftActions?.(at, drag, methods)}
          {props.renderRightActions?.(at, drag, methods)}
          {props.children}
        </div>
      );
    },
  }),
);
vi.mock("react-native-reanimated", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAnimatedReaction: (
    read: () => unknown,
    tell: (now: unknown, was: unknown) => void,
  ) => {
    lib.watches.push({ read, tell });
  },
}));
const buzz = vi.hoisted(() => ({ kit: vi.fn(), impact: vi.fn() }));
vi.mock("@/components/kit/useKitHaptics", () => ({
  useKitHaptics: () => buzz.kit,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ impact: buzz.impact }),
}));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    reducedMotion: false,
    screenReaderEnabled: false,
  }),
}));

const RIGHT = "right" as Parameters<
  NonNullable<SwipeableProps["onSwipeableOpen"]>
>[0];
const props = () => lib.props as SwipeableProps;
let last: unknown[] = [];
const drag = (to: number) =>
  act(() => {
    lib.drag.value = to;
    lib.watches.forEach((watch, i) => {
      const now = watch.read();
      if (now !== last[i]) watch.tell(now, last[i] ?? null);
      last[i] = now;
    });
  });

const action = (label: string) => ({
  icon: "check",
  label,
  backgroundColor: "#2E7D32",
  onAction: vi.fn(),
});
const draw = (pops?: boolean) => {
  lib.watches = [];
  last = [];
  lib.drag.value = 0;
  const left = action("Got it");
  const right = action("Remove");
  renderComponent(
    <SwipeableRow leftAction={left} rightAction={right} pops={pops}>
      <Text>Beans</Text>
    </SwipeableRow>,
  );
  drag(0);
  return { left, right };
};
beforeEach(() => vi.clearAllMocks());

describe("SwipeableRow that pops", () => {
  it.each([
    ["right", 1],
    ["left", -1],
  ])("buzzes once each way past 100, dragged %s", (_, way) => {
    draw(true);
    drag(99 * way);
    expect(buzz.kit).not.toHaveBeenCalled();
    drag(101 * way);
    drag(130 * way);
    expect(buzz.kit.mock.calls).toEqual([["detent"]]);
    drag(90 * way);
    expect(buzz.kit.mock.calls).toEqual([["detent"], ["detent"]]);
  });

  it("does not buzz as the row goes back after it was let go", () => {
    draw(true);
    act(() => props().onSwipeableOpenStartDrag?.(RIGHT));
    drag(130);
    buzz.kit.mockClear();
    act(() => props().onSwipeableWillOpen?.(RIGHT));
    drag(80);
    expect(buzz.kit).not.toHaveBeenCalled();
    // The tick has a buzz of its own.
    expect(buzz.impact).not.toHaveBeenCalled();
    // The next drag buzzes again.
    drag(0);
    act(() => props().onSwipeableOpenStartDrag?.(RIGHT));
    drag(130);
    expect(buzz.kit).toHaveBeenCalledTimes(1);
  });

  it("does not buzz as a row that was flicked back closes", () => {
    draw(true);
    act(() => props().onSwipeableOpenStartDrag?.(RIGHT));
    drag(130);
    buzz.kit.mockClear();
    act(() => props().onSwipeableWillClose?.(RIGHT));
    drag(80);
    expect(buzz.kit).not.toHaveBeenCalled();
  });

  it("counts from the same 100, with the row under the finger until then", () => {
    const { left, right } = draw(true);
    expect(props()).toMatchObject({
      leftThreshold: 100,
      rightThreshold: 100,
      overshootFriction: 1,
    });
    act(() => props().onSwipeableOpen?.(RIGHT));
    expect(left.onAction).toHaveBeenCalledTimes(1);
    expect(right.onAction).not.toHaveBeenCalled();
  });

  it("is as it was everywhere else", () => {
    draw();
    expect(props()).toMatchObject({
      leftThreshold: 80,
      rightThreshold: 80,
      overshootFriction: 8,
    });
    act(() => props().onSwipeableWillOpen?.(RIGHT));
    expect(buzz.impact).toHaveBeenCalledTimes(1);
    drag(130);
    expect(buzz.kit).not.toHaveBeenCalled();
  });
});
