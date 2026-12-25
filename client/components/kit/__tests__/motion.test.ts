// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import * as Reanimated from "react-native-reanimated";

import { KIT_SPRINGS } from "@/constants/kit-motion";
import {
  dockTransitions,
  kitAnimate,
  rowLanding,
  useKitMotion,
} from "../motion";

describe("kitAnimate", () => {
  afterEach(() => vi.restoreAllMocks());

  it("runs the named spring when motion is allowed", () => {
    const spring = vi.spyOn(Reanimated, "withSpring");
    const done = vi.fn();
    kitAnimate(1, "settle", false, done);
    expect(spring).toHaveBeenCalledWith(1, KIT_SPRINGS.settle, done);
  });

  it("jumps with a zero-length timing under Reduce Motion", () => {
    const spring = vi.spyOn(Reanimated, "withSpring");
    const timing = vi.spyOn(Reanimated, "withTiming");
    kitAnimate(0, "morph", true);
    expect(spring).not.toHaveBeenCalled();
    expect(timing).toHaveBeenCalledWith(0, { duration: 0 }, undefined);
  });
});

describe("useKitMotion", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reports Reduce Motion as a plain boolean", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const { result } = renderHook(() => useKitMotion());
    expect(result.current.reducedMotion).toBe(true);
  });

  it("treats an unknown setting as motion allowed", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(
      null as unknown as boolean,
    );
    const { result } = renderHook(() => useKitMotion());
    expect(result.current.reducedMotion).toBe(false);
  });
});

describe("dockTransitions", () => {
  it("slides a docked line up, and only fades it under Reduce Motion", () => {
    expect(dockTransitions(false).entering).toBe(Reanimated.FadeInDown);
    expect(dockTransitions(true).entering).toBe(Reanimated.FadeIn);
    expect(dockTransitions(true).exiting).toBe(Reanimated.FadeOut);
  });
});

describe("rowLanding", () => {
  it("lands every row of a long list, and none under Reduce Motion", () => {
    expect(rowLanding(0, false)).toBeDefined();
    expect(rowLanding(40, false)).toBeDefined();
    expect(rowLanding(0, true)).toBeUndefined();
  });
});
