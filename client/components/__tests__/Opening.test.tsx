// @vitest-environment jsdom
import React from "react";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as RN from "react-native";
import * as Reanimated from "react-native-reanimated";
import { renderComponent } from "../../../test/utils/render-component";
import { LOGO_COLOURS } from "@/constants/logo";
import { Opening } from "../Opening";

type Frame = { timestamp: number; timeSinceFirstFrame: number };
const clock = vi.hoisted(() => ({
  tick: undefined as ((frame: Frame) => void) | undefined,
  autostart: undefined as boolean | undefined,
  /** When the callback now registered first ran. */
  firstFrame: undefined as number | undefined,
  setActive: vi.fn(),
}));

vi.mock("react-native-reanimated", async (importOriginal) => {
  const { useRef } = await import("react");
  const real = await importOriginal<typeof import("react-native-reanimated")>();
  return {
    ...real,
    // Kept between renders, as the real one is.
    useSharedValue: (init: unknown) => {
      const ref = useRef(init);
      return useRef({
        get: () => ref.current,
        set: (next: unknown) => {
          ref.current = next;
        },
      }).current;
    },
    useFrameCallback: (fn: (frame: Frame) => void, autostart?: boolean) => {
      // The real one starts counting again for every new function.
      if (clock.tick !== fn) clock.firstFrame = undefined;
      clock.tick = fn;
      clock.autostart = autostart;
      return { setActive: clock.setActive };
    },
  };
});

const splash = vi.hoisted(() => ({ hide: vi.fn() }));
vi.mock("expo-splash-screen", () => splash);

const at = (seconds: number) =>
  act(() => {
    const timestamp = 50_000 + seconds * 1000;
    clock.firstFrame ??= timestamp;
    clock.tick?.({
      timestamp,
      timeSinceFirstFrame: timestamp - clock.firstFrame,
    });
  });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function setup(ready: boolean) {
  const onDone = vi.fn();
  const ui = (isReady: boolean) => (
    <Opening ready={isReady} pageColour="#FFFFFF" onDone={onDone} />
  );
  const view = renderComponent(ui(ready));
  return {
    onDone,
    cover: () => view.getByTestId("opening"),
    becomeReady: () => view.rerender(ui(true)),
    ...view,
  };
}

const catchesTouches = (cover: HTMLElement) =>
  cover.getAttribute("pointer-events") !== "none";

describe("Opening", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clock.setActive.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
    vi.mocked(RN.useColorScheme).mockReturnValue("light");
  });

  it("waits for the app, but never longer than 10 seconds", () => {
    const { onDone } = setup(false);
    wait(5000);
    expect(onDone).not.toHaveBeenCalled();
    wait(5000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is done once, even if the animation never reports back", () => {
    const { onDone, becomeReady } = setup(false);
    wait(1000);
    becomeReady();
    wait(2900);
    expect(onDone).not.toHaveBeenCalled();
    wait(100);
    expect(onDone).toHaveBeenCalledTimes(1);
    wait(20000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is done once when the animation ends", () => {
    const { onDone } = setup(true);
    at(0);
    at(1.5);
    expect(onDone).not.toHaveBeenCalled();
    // Turning touches off renders it again: the clock must carry on from there.
    at(1.57);
    expect(onDone).toHaveBeenCalledTimes(1);
    at(1.6);
    wait(20000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("lets touches through once the page is there, before the fade ends", () => {
    const { onDone, cover } = setup(true);
    at(0);
    at(1.2);
    expect(catchesTouches(cover())).toBe(true);
    at(1.27);
    expect(catchesTouches(cover())).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("starts its clock when it is on screen, not before", () => {
    setup(true);
    expect(clock.autostart).toBe(false);
  });

  it("only fades with Reduce Motion", () => {
    vi.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    const { onDone, cover } = setup(true);
    at(0);
    at(0.01);
    expect(catchesTouches(cover())).toBe(false);
    at(0.15);
    expect(onDone).not.toHaveBeenCalled();
    at(0.21);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("holds nothing for a screen reader", () => {
    const { container, queryByRole } = setup(false);
    expect(container.querySelector("[aria-hidden]")).toBe(
      container.firstElementChild,
    );
    expect(container.textContent).toBe("");
    expect(queryByRole("image")).toBeNull();
  });

  it("uses the phone's own light or dark, as the still picture does", () => {
    vi.mocked(RN.useColorScheme).mockReturnValue("dark");
    const { container } = setup(false);
    const { bowl } = LOGO_COLOURS.iconDark;
    expect(container.querySelector(`path[fill="${bowl}"]`)).not.toBeNull();
  });
});
