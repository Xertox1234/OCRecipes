import { describe, expect, it } from "vitest";
import { OPENING, leaveAt, openingFrame } from "../opening-utils";

const REST = {
  topLine: 1,
  secondLine: 1,
  topDrop: 0,
  secondDrop: 0,
  dip: 0,
  grow: 0,
  fade: 0,
};

describe("leaveAt", () => {
  it("finishes the round of writing that is under way", () => {
    expect(leaveAt(0)).toBeCloseTo(0.68);
    expect(leaveAt(0.5)).toBeCloseTo(0.68);
    expect(leaveAt(0.68)).toBeCloseTo(0.68);
    expect(leaveAt(0.9)).toBeCloseTo(1.28);
  });

  it("never answers with a moment that has passed", () => {
    for (let t = 0; t < 12; t += 0.013) {
      expect(leaveAt(t)).toBeGreaterThanOrEqual(t - 1e-6);
    }
  });
});

describe("openingFrame", () => {
  it("starts as the still picture", () => {
    expect(openingFrame(0, Infinity)).toEqual(REST);
    expect(openingFrame(OPENING.writeStart, Infinity)).toEqual(REST);
  });

  it("writes the top line first, and has both full at the end of a round", () => {
    const early = openingFrame(0.3, Infinity);
    expect(early.topLine).toBeGreaterThan(early.secondLine);
    for (const end of [OPENING.writeEnd, 0.68, 1.28]) {
      const { topLine, secondLine } = openingFrame(end, Infinity);
      expect([topLine, secondLine]).toEqual([1, 1]);
    }
  });

  it("keeps writing until it is told to leave", () => {
    const later = openingFrame(5.0, Infinity);
    expect(later.topLine + later.secondLine).toBeLessThan(2);
    expect(later).toMatchObject({
      topDrop: 0,
      secondDrop: 0,
      grow: 0,
      fade: 0,
    });
  });

  it("drops the second line before the first, and dips the bowl", () => {
    const falling = openingFrame(0.82, 0.68);
    expect(falling.secondDrop).toBeGreaterThan(falling.topDrop);
    expect(openingFrame(0.72, 0.68).dip).toBe(0);
    expect(openingFrame(OPENING.dropEnd + 0.06, 0.68).dip).toBeGreaterThan(0.5);
    const landed = openingFrame(OPENING.dropEnd, 0.68);
    expect(landed.topDrop).toBeCloseTo(1);
    expect(landed.secondDrop).toBeCloseTo(1);
    expect(landed.grow).toBe(0);
  });

  it("grows, then fades out, whenever it leaves", () => {
    for (const leave of [0.68, 1.28, 4.88]) {
      expect(openingFrame(leave + 0.38, leave).grow).toBe(0);
      expect(openingFrame(leave + 0.58, leave).fade).toBeCloseTo(0);
      expect(openingFrame(leave + 0.73, leave).grow).toBeCloseTo(1);
      expect(openingFrame(leave + 0.88, leave).fade).toBeCloseTo(1);
    }
  });

  it("keeps every number between 0 and 1", () => {
    for (let t = 0; t < 4; t += 0.007) {
      for (const n of Object.values(openingFrame(t, 1.88))) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(1);
      }
    }
  });
});
