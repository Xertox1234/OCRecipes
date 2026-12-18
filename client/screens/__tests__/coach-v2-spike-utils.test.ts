import { describe, it, expect } from "vitest";

import {
  EMPTY_FRAME_STATS,
  addFrame,
  lerpRect,
  seedChatRows,
  snapRefreshRate,
  summarizeFrames,
  type FrameStats,
  type SpikeRowKind,
} from "../coach-v2-spike-utils";

describe("seedChatRows", () => {
  it("returns exactly the number of rows asked for, with unique ids", () => {
    const rows = seedChatRows(5000);
    expect(rows).toHaveLength(5000);
    expect(new Set(rows.map((r) => r.id)).size).toBe(5000);
  });

  it("is deterministic for the same seed and differs for another seed", () => {
    expect(seedChatRows(200, 7)).toEqual(seedChatRows(200, 7));
    expect(seedChatRows(200, 7)).not.toEqual(seedChatRows(200, 8));
  });

  it("opens with a day divider and starts every new day with one", () => {
    const rows = seedChatRows(1000);
    expect(rows[0].kind).toBe("day");
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].day !== rows[i - 1].day) expect(rows[i].kind).toBe("day");
    }
    const days = new Set(rows.map((r) => r.day));
    expect(days.size).toBeGreaterThan(20);
  });

  it("mixes every rich row kind the new chat will show", () => {
    const kinds = new Set(seedChatRows(500).map((r) => r.kind));
    for (const k of ["day", "user", "coach", "receipt", "card"]) {
      expect(kinds.has(k as SpikeRowKind)).toBe(true);
    }
  });

  it("gives cards and receipts calories, and ends on the most recent day", () => {
    const rows = seedChatRows(800);
    for (const r of rows) {
      if (r.kind === "card" || r.kind === "receipt") {
        expect(r.kcal).toBeGreaterThan(0);
      }
    }
    expect(rows[rows.length - 1].day).toBe(0);
    expect(rows[0].day).toBeGreaterThan(0);
  });
});

describe("snapRefreshRate", () => {
  it("snaps a median frame time to the nearest common refresh rate", () => {
    expect(snapRefreshRate(16.8)).toBe(60);
    expect(snapRefreshRate(11.2)).toBe(90);
    expect(snapRefreshRate(8.4)).toBe(120);
  });

  it("falls back to 60 Hz for nonsense input", () => {
    expect(snapRefreshRate(0)).toBe(60);
    expect(snapRefreshRate(Number.NaN)).toBe(60);
  });
});

describe("frame stats", () => {
  function feed(deltas: number[], budget: number): FrameStats {
    return deltas.reduce((s, d) => addFrame(s, d, budget), EMPTY_FRAME_STATS);
  }

  it("counts frames over 1.5x the budget as dropped and keeps the worst", () => {
    const s = feed([8.3, 8.3, 20, 8.3, 40], 1000 / 120);
    expect(s.frames).toBe(5);
    expect(s.dropped).toBe(2);
    expect(s.worstMs).toBe(40);
  });

  it("summarises an empty run without dividing by zero", () => {
    expect(summarizeFrames(EMPTY_FRAME_STATS)).toEqual({
      fps: 0,
      droppedPct: 0,
      worstMs: 0,
      verdict: "no data",
    });
  });

  it("calls a clean 120 Hz run smooth", () => {
    const s = feed(Array(240).fill(1000 / 120), 1000 / 120);
    const sum = summarizeFrames(s);
    expect(sum.fps).toBe(120);
    expect(sum.droppedPct).toBe(0);
    expect(sum.verdict).toBe("smooth");
  });

  it("calls a run with a few drops ok and a run with many janky", () => {
    const budget = 1000 / 60;
    const few = feed([...Array(97).fill(budget), 40, 40, 40], budget);
    expect(summarizeFrames(few).verdict).toBe("ok");
    const many = feed(
      [...Array(80).fill(budget), ...Array(20).fill(50)],
      budget,
    );
    expect(summarizeFrames(many).verdict).toBe("janky");
  });

  it("calls one very long freeze janky even when drops are rare", () => {
    const budget = 1000 / 60;
    const s = feed([...Array(299).fill(budget), 250], budget);
    expect(summarizeFrames(s).verdict).toBe("janky");
  });
});

describe("lerpRect", () => {
  const from = { x: 16, y: 400, width: 300, height: 180, radius: 12 };
  const to = { x: 0, y: 0, width: 390, height: 844, radius: 0 };

  it("returns the start at 0 and the end at 1", () => {
    expect(lerpRect(from, to, 0)).toEqual(from);
    expect(lerpRect(from, to, 1)).toEqual(to);
  });

  it("interpolates every field at the midpoint", () => {
    expect(lerpRect(from, to, 0.5)).toEqual({
      x: 8,
      y: 200,
      width: 345,
      height: 512,
      radius: 6,
    });
  });

  it("lets a spring overshoot past 1 without clamping", () => {
    expect(lerpRect(from, to, 1.1).width).toBeCloseTo(399);
  });
});
