import { describe, it, expect } from "vitest";

import {
  positionFromValue,
  rulerTicks,
  snapToStep,
  stepBy,
  stepDecimals,
  valueFromPosition,
  valueFromRulerDrag,
} from "../input-utils";

describe("snapToStep", () => {
  it("snaps to the nearest step from the minimum and clamps to the range", () => {
    expect(snapToStep(7, 0, 100, 5)).toBe(5);
    expect(snapToStep(8, 0, 100, 5)).toBe(10);
    expect(snapToStep(-3, 0, 100, 5)).toBe(0);
    expect(snapToStep(140, 0, 100, 5)).toBe(100);
  });

  it("counts steps from the minimum, not from zero", () => {
    expect(snapToStep(12, 1, 20, 4)).toBe(13);
  });

  it("does not leave floating-point dust on decimal steps", () => {
    expect(snapToStep(0.7, 0, 3, 0.25)).toBe(0.75);
    expect(snapToStep(0.3, 0, 1, 0.1)).toBe(0.3);
  });

  it("treats a bad step as no snapping", () => {
    expect(snapToStep(7.3, 0, 10, 0)).toBe(7.3);
  });
});

describe("slider position", () => {
  it("maps a touch along the track to a snapped value", () => {
    expect(valueFromPosition(150, 300, 0, 100, 10)).toBe(50);
    expect(valueFromPosition(-20, 300, 0, 100, 10)).toBe(0);
    expect(valueFromPosition(999, 300, 0, 100, 10)).toBe(100);
  });

  it("maps a value back to a position on the track", () => {
    expect(positionFromValue(25, 200, 0, 100)).toBe(50);
    expect(positionFromValue(25, 0, 0, 100)).toBe(0);
    expect(positionFromValue(5, 200, 5, 5)).toBe(0);
  });
});

describe("stepBy", () => {
  it("adds whole steps and stops at the ends", () => {
    expect(stepBy(2, 1, 1, 8, 1)).toBe(3);
    expect(stepBy(8, 1, 1, 8, 1)).toBe(8);
    expect(stepBy(1, -1, 1, 8, 1)).toBe(1);
    expect(stepBy(0.5, 1, 0, 3, 0.25)).toBe(0.75);
  });
});

describe("rulerTicks", () => {
  it("lists every tick with every Nth one marked major and labelled", () => {
    const ticks = rulerTicks(0, 2, 0.25, 4);
    expect(ticks).toHaveLength(9);
    expect(ticks.filter((t) => t.major).map((t) => t.value)).toEqual([0, 1, 2]);
    expect(ticks[1]).toEqual({ value: 0.25, major: false });
  });
});

describe("valueFromRulerDrag", () => {
  it("dragging left moves to bigger values, one step per tick gap", () => {
    // start at 1, ticks 12px apart, step 0.25: drag 24px left = +2 steps
    expect(valueFromRulerDrag(1, -24, 12, 0, 3, 0.25)).toBe(1.5);
    expect(valueFromRulerDrag(1, 36, 12, 0, 3, 0.25)).toBe(0.25);
  });

  it("clamps at the ruler's ends", () => {
    expect(valueFromRulerDrag(1, -1000, 12, 0, 3, 0.25)).toBe(3);
  });
});

describe("stepDecimals", () => {
  it("counts the decimal places a step needs", () => {
    expect(stepDecimals(1)).toBe(0);
    expect(stepDecimals(10)).toBe(0);
    expect(stepDecimals(0.5)).toBe(1);
    expect(stepDecimals(0.25)).toBe(2);
  });

  it("reads steps written in exponent form", () => {
    // String(1e-7) is "1e-7": there is no "." to split on.
    expect(stepDecimals(1e-7)).toBe(7);
    expect(stepDecimals(2.5e-7)).toBe(8);
  });
});
