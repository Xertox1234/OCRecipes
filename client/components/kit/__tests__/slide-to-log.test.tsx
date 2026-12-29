// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { Spacing } from "@/constants/theme";
import { SlideToLog } from "../SlideToLog";
import { WaitingLine } from "../WaitingLine";

interface Pan {
  enabled: boolean;
  onBegin: () => void;
  onActivate: (e: object) => void;
  onUpdate: (e: object) => void;
  onDeactivate: (e: object) => void;
}
const { impact, notification, pan } = vi.hoisted(() => ({
  impact: vi.fn(),
  notification: vi.fn(),
  pan: { current: null as unknown },
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection: vi.fn(), impact, notification }),
}));
vi.mock("react-native-gesture-handler", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePanGesture: (config: unknown) => (pan.current = config),
}));
// Shared values that last from one render to the next, as the real ones do.
vi.mock("react-native-reanimated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("react-native-reanimated")>();
  const { useRef } = await import("react");
  return {
    ...actual,
    useSharedValue: (init: number) => {
      const ref = useRef<unknown>(null);
      ref.current ??= actual.useSharedValue(init);
      return ref.current;
    },
  };
});

interface Fiber {
  return: Fiber | null;
  memoizedProps: { style?: StyleProp<ViewStyle> };
}

const NAME = "Log Greek yoghurt, 150 calories";
/** The rail is 264 wide, so the handle travels 200. */
const WIDTH = 264;
const rail = () => screen.getByRole("button");
/** The stand-in Pressable keeps no style on the page; React still has it. */
const railStyle = () => {
  const el = rail() as unknown as Record<string, Fiber>;
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"))!;
  let fiber: Fiber | null = el[key];
  while (fiber && !fiber.memoizedProps.style) fiber = fiber.return;
  return StyleSheet.flatten(fiber?.memoizedProps.style) as unknown as {
    marginHorizontal: number;
  };
};
const gesture = () => pan.current as Pan;
const slide = (by: number, velocityX = 0, canceled = false) => {
  act(() => {
    gesture().onBegin();
    gesture().onActivate({ translationX: 0 });
    gesture().onUpdate({ translationX: by });
  });
  act(() => gesture().onDeactivate({ canceled, velocityX }));
};
/** A finger: the press comes with a touch down first and an up after. */
const touch = () => {
  fireEvent.mouseDown(rail());
  fireEvent.click(rail());
  fireEvent.mouseUp(rail());
};
/** An Android keyboard's Enter: a press, and no touch. */
const enter = () => fireEvent.click(rail());
/** As VoiceOver sends it, then as TalkBack does. */
const pressByReader = {
  ios: () => (reactProps(rail()).onAccessibilityTap as () => void)(),
  android: () =>
    (reactProps(rail()).onAccessibilityAction as (e: object) => void)({
      nativeEvent: { actionName: "activate" },
    }),
};

const draw = (props: Partial<React.ComponentProps<typeof SlideToLog>> = {}) => {
  const onLog = vi.fn();
  const all = {
    state: "ready" as const,
    onLog,
    accessibilityLabel: NAME,
    ...props,
  };
  const view = renderComponent(<SlideToLog {...all} />);
  act(() =>
    (reactProps(rail()).onLayout as (e: object) => void)({
      nativeEvent: { layout: { width: WIDTH, height: 64 } },
    }),
  );
  const change = (next: Partial<React.ComponentProps<typeof SlideToLog>>) =>
    view.rerender(<SlideToLog {...all} {...next} />);
  return { onLog, change };
};

beforeEach(() => {
  vi.useFakeTimers();
  impact.mockClear();
  notification.mockClear();
});
const phone = Platform.OS;
afterEach(() => {
  Platform.OS = phone;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SlideToLog", () => {
  it.each(["ios", "android"] as const)(
    "is one named button that a screen reader presses once (%s)",
    (platform) => {
      Platform.OS = platform;
      const { onLog } = draw();
      // TalkBack only sends the actions that a control lists.
      expect(reactProps(rail()).accessibilityActions).toEqual(
        platform === "android" ? [{ name: "activate" }] : undefined,
      );
      expect(rail().getAttribute("aria-label")).toBe(NAME);
      act(pressByReader[platform]);
      expect(onLog).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["android", "ios"] as const)(
    "keeps clear of Android's back swipe, at the chat's margin: %s",
    (platform) => {
      Platform.OS = platform;
      renderComponent(
        <SlideToLog
          label="Slide to log"
          accessibilityLabel={NAME}
          state="ready"
          onLog={vi.fn()}
        />,
      );
      const { marginHorizontal } = railStyle();
      if (platform === "ios") expect(marginHorizontal).toBe(0);
      else expect(Spacing.lg + marginHorizontal).toBeGreaterThan(30);
    },
  );

  it("logs on one press of a keyboard, also after a tap or a slide", () => {
    const { onLog } = draw();
    enter();
    expect(onLog).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(rail());
    slide(60);
    fireEvent.mouseUp(rail());
    act(() => void vi.advanceTimersByTime(1));
    enter();
    expect(onLog).toHaveBeenCalledTimes(2);
  });

  it("shows how on the first tap, and logs on a second within 3 seconds", () => {
    const { onLog } = draw();
    touch();
    expect(onLog).not.toHaveBeenCalled();
    expect(screen.getByText("Tap again to log")).toBeDefined();
    act(() => void vi.advanceTimersByTime(2999));
    touch();
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it("forgets the first tap after 3 seconds", () => {
    const { onLog } = draw();
    touch();
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByText("Slide to log")).toBeDefined();
    touch();
    expect(onLog).not.toHaveBeenCalled();
  });

  it("logs a slide past halfway or a flick, and nothing less", () => {
    const { onLog } = draw();
    slide(99);
    expect(onLog).not.toHaveBeenCalled();
    slide(101);
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it.each(["ios", "android"] as const)(
    "does nothing while it is off, for a screen reader too (%s)",
    (platform) => {
      Platform.OS = platform;
      const { onLog } = draw({ disabled: true });
      expect(gesture().enabled).toBe(false);
      expect(rail().getAttribute("aria-disabled")).toBe("true");
      touch();
      act(pressByReader[platform]);
      expect(onLog).not.toHaveBeenCalled();
    },
  );

  it("says while a finger is sliding it", () => {
    const onSliding = vi.fn();
    draw({ onSliding });
    act(() => {
      gesture().onBegin();
      gesture().onActivate({ translationX: 0 });
    });
    expect(onSliding.mock.calls).toEqual([[true]]);
    act(() => gesture().onDeactivate({ canceled: true, velocityX: 0 }));
    expect(onSliding.mock.calls).toEqual([[true], [false]]);
  });

  it("doesn't take the end of a slide for a tap", () => {
    // The phone sends the press as well, when the finger lifts on the rail.
    const { onLog } = draw();
    slide(60);
    touch();
    expect(screen.getByText("Slide to log")).toBeDefined();
    act(() => gesture().onBegin());
    touch();
    expect(screen.getByText("Tap again to log")).toBeDefined();
    expect(onLog).not.toHaveBeenCalled();
  });

  it("logs a flick that let go early", () => {
    const { onLog } = draw();
    slide(40, 400);
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it("goes back when the phone takes the drag away, as for a call", () => {
    const { onLog } = draw();
    slide(180, 900, true);
    expect(onLog).not.toHaveBeenCalled();
    slide(180);
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it("can't log twice while it saves", () => {
    const { onLog, change } = draw();
    change({ state: "saving" });
    expect(gesture().enabled).toBe(false);
    touch();
    act(pressByReader.ios);
    act(pressByReader.android);
    expect(onLog).not.toHaveBeenCalled();
  });

  it("can be used again after a save that failed", () => {
    const { onLog, change } = draw();
    slide(150);
    change({ state: "saving" });
    change({ state: "ready" });
    slide(101);
    expect(onLog).toHaveBeenCalledTimes(2);
  });

  it("sends the handle home when the parent turns the slide down", () => {
    const { onLog, change } = draw();
    const handleAt = () => {
      // The animated style is read again on the next draw.
      change({ label: `Slide ${Math.random()}` });
      const handle = rail().querySelector("svg")!.parentElement!.parentElement!;
      const style = StyleSheet.flatten(
        reactProps(handle).style as ViewStyle[],
      ) as { transform: { translateX: number }[] };
      return style.transform[0].translateX;
    };
    act(() => {
      gesture().onActivate({ translationX: 0 });
      gesture().onUpdate({ translationX: 150 });
    });
    expect(handleAt()).toBe(150);
    act(() => gesture().onDeactivate({ canceled: false, velocityX: 0 }));
    expect(onLog).toHaveBeenCalledTimes(1);
    expect(handleAt()).toBe(0);
  });

  it("says that it is saving, then that it is logged", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { change } = draw();
    change({ state: "saving" });
    expect(say.mock.calls).toEqual([["Saving"]]);
    change({ state: "logged" });
    expect(say.mock.calls).toEqual([["Saving"], ["Logged"]]);
  });

  it("plays success when it is logged, not when the finger lifts", () => {
    const { change } = draw();
    slide(150);
    change({ state: "saving" });
    expect(notification).not.toHaveBeenCalled();
    change({ state: "logged" });
    expect(notification).toHaveBeenCalledExactlyOnceWith("success");
  });

  it("is silent when it is first drawn as logged, as in an old chat", () => {
    draw({ state: "logged" });
    expect(notification).not.toHaveBeenCalled();
  });

  it("slides or presses back to undo while it can", () => {
    const onUndo = vi.fn();
    draw({ state: "logged", onUndo });
    expect(screen.getByText("Slide back to undo")).toBeDefined();
    slide(-99);
    expect(onUndo).not.toHaveBeenCalled();
    slide(-101);
    expect(onUndo).toHaveBeenCalledTimes(1);
    act(pressByReader.ios);
    expect(onUndo).toHaveBeenCalledTimes(2);
  });

  it("undoes on one tap", () => {
    const onUndo = vi.fn();
    draw({ state: "logged", onUndo });
    touch();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("stays put once Undo is over", () => {
    const { onLog } = draw({ state: "logged" });
    expect(screen.getByText("Logged")).toBeDefined();
    expect(gesture().enabled).toBe(false);
    touch();
    expect(onLog).not.toHaveBeenCalled();
  });
});

describe("WaitingLine", () => {
  it("says what is happening, and hides the drawing from a screen reader", () => {
    const { container } = renderComponent(
      <WaitingLine words="Looking in your pantry" shape="jar" />,
    );
    const words = screen.getByText("Looking in your pantry");
    expect(words.getAttribute("aria-live")).toBe("polite");
    expect(container.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  });

  it("announces new words once, and not the first ones", () => {
    const say = vi.spyOn(
      AccessibilityInfo,
      "announceForAccessibilityWithOptions",
    );
    const view = renderComponent(<WaitingLine words="One" shape="jar" />);
    expect(say).not.toHaveBeenCalled();
    view.rerender(<WaitingLine words="Two" shape="pan" />);
    view.rerender(<WaitingLine words="Two" shape="pan" />);
    expect(say).toHaveBeenCalledExactlyOnceWith("Two", { queue: true });
    expect(screen.getByText("Two")).toBeDefined();
    // Android reads the live region by itself, and would say it twice.
    Platform.OS = "android";
    view.rerender(<WaitingLine words="Three" shape="pan" />);
    expect(say).toHaveBeenCalledTimes(1);
  });
});
