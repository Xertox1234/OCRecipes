import { describe, it, expect } from "vitest";

import {
  formatStat,
  macroSegments,
  macroSummary,
  ringState,
} from "../display-utils";

describe("formatStat", () => {
  it("groups thousands and rounds to whole numbers by default", () => {
    expect(formatStat(1350.4)).toBe("1,350");
    expect(formatStat(12)).toBe("12");
  });

  it("keeps the decimals asked for", () => {
    expect(formatStat(2.456, 1)).toBe("2.5");
  });

  it("shows a dash for a missing number", () => {
    expect(formatStat(Number.NaN)).toBe("–");
    expect(formatStat(Number.POSITIVE_INFINITY)).toBe("–");
  });
});

describe("ringState", () => {
  it("reports progress, what is left and whether the goal is passed", () => {
    expect(ringState(650, 2000)).toEqual({
      fraction: 0.325,
      remaining: 1350,
      over: false,
    });
  });

  it("caps the ring at full but flags going over", () => {
    expect(ringState(2300, 2000)).toEqual({
      fraction: 1,
      remaining: 0,
      over: true,
    });
  });

  it("draws an empty ring with no goal", () => {
    expect(ringState(500, 0)).toEqual({
      fraction: 0,
      remaining: 0,
      over: false,
    });
  });
});

describe("macroSegments", () => {
  it("splits the bar by calories, not grams (fat counts 9 per gram)", () => {
    const segs = macroSegments({ protein: 25, carbs: 25, fat: 10 });
    expect(segs.map((s) => s.key)).toEqual(["protein", "carbs", "fat"]);
    expect(segs.map((s) => s.kcal)).toEqual([100, 100, 90]);
    const total = segs.reduce((a, s) => a + s.fraction, 0);
    expect(total).toBeCloseTo(1);
    expect(segs[2].fraction).toBeCloseTo(90 / 290);
  });

  it("gives an empty bar when there is nothing to show", () => {
    expect(
      macroSegments({ protein: 0, carbs: 0, fat: 0 }).map((s) => s.fraction),
    ).toEqual([0, 0, 0]);
  });

  it("treats negative or missing grams as zero", () => {
    const segs = macroSegments({ protein: -5, carbs: Number.NaN, fat: 10 });
    expect(segs.map((s) => s.grams)).toEqual([0, 0, 10]);
    expect(segs[2].fraction).toBe(1);
  });
});

describe("macroSummary", () => {
  it("reads the macros aloud in a fixed order", () => {
    expect(macroSummary({ protein: 30.4, carbs: 45, fat: 12 })).toBe(
      "Protein 30 grams, carbs 45 grams, fat 12 grams",
    );
  });
});
