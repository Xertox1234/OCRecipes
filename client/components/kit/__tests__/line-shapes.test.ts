import {
  LINE_POINTS,
  LINE_SHAPES,
  lineThrough,
  pieceOf,
  samplePath,
  shapeWeight,
  type LineShape,
} from "../line-shapes";

const SHAPES = Object.keys(LINE_SHAPES) as LineShape[];
const gaps = (p: number[]) =>
  Array.from({ length: LINE_POINTS - 1 }, (_, i) =>
    Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]),
  );

describe("samplePath", () => {
  it.each(SHAPES)("draws %s with the same points, inside its box", (shape) => {
    const p = samplePath(LINE_SHAPES[shape]);
    expect(p).toHaveLength(LINE_POINTS * 2);
    p.forEach((n, i) => {
      expect(Number.isFinite(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(i % 2 ? 58 : 100);
    });
  });

  it("starts and ends where the stroke does", () => {
    const tick = samplePath(LINE_SHAPES.tick);
    expect(tick.slice(0, 2)).toEqual([28, 31]);
    expect(tick.slice(-2)).toEqual([74, 13]);
    const pan = samplePath(LINE_SHAPES.pan);
    expect(pan.slice(-2)).toEqual([36, 24]);
  });

  it("spaces the points evenly", () => {
    const flat = gaps(samplePath(LINE_SHAPES.flat));
    expect(Math.max(...flat) / Math.min(...flat)).toBeLessThan(1.05);
    // The one pair either side of the corner cuts across it.
    const tick = gaps(samplePath(LINE_SHAPES.tick)).sort((a, b) => a - b);
    expect(tick[tick.length - 1] / tick[1]).toBeLessThan(1.05);
  });

  it("refuses a path it can't read", () => {
    expect(() => samplePath("M0 0A5 5 0 0 1 10 10")).toThrow("A");
  });
});

describe("shapeWeight", () => {
  it("lets the front of the line leave first and the end arrive last", () => {
    expect(shapeWeight(0, 0)).toBe(0);
    expect(shapeWeight(200, 0)).toBe(1);
    expect(shapeWeight(200, 95)).toBeLessThan(1);
    expect(shapeWeight(470, 95)).toBe(1);
  });
});

describe("lineThrough and pieceOf", () => {
  const flat = samplePath(LINE_SHAPES.flat);

  it("writes a path through every point", () => {
    const d = lineThrough(flat);
    expect(d.startsWith("M4 30L")).toBe(true);
    expect(d.endsWith("L96 30")).toBe(true);
  });

  it("cuts out a quarter of the line that runs round and round", () => {
    expect(pieceOf(flat, 0)).toMatch(/^M4 30L/);
    // Off the end and back on at the start: two pieces.
    expect(pieceOf(flat, 0.9).match(/M/g)).toHaveLength(2);
    expect(pieceOf(flat, 0.5).match(/M/g)).toHaveLength(1);
    const xs = pieceOf(flat, 0.5)
      .slice(1)
      .split(/[L ]/)
      .filter((_, i) => i % 2 === 0)
      .map(Number);
    expect(Math.min(...xs)).toBeCloseTo(50, 0);
    expect(Math.max(...xs)).toBeCloseTo(50 + 0.26 * 92, 0);
  });
});
