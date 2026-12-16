// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import * as Reanimated from "react-native-reanimated";

import { KIT_SPRINGS } from "@/constants/kit-motion";
import { kitAnimate, useKitMotion } from "../motion";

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

  it("reads Reduce Motion once and applies it to every animation", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const timing = vi.spyOn(Reanimated, "withTiming");
    const { result } = renderHook(() => useKitMotion());
    expect(result.current.reducedMotion).toBe(true);
    result.current.animate(1, "snappy");
    expect(timing).toHaveBeenCalledWith(1, { duration: 0 }, undefined);
  });
});
