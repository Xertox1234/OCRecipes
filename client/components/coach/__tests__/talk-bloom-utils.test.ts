import { bloomScale } from "../talk-bloom-utils";

describe("bloomScale", () => {
  it("stays behind the mic in silence, and is widest at full voice", () => {
    expect(bloomScale(0)).toEqual({ inner: 1, outer: 1 });
    const full = bloomScale(1);
    expect(full.inner).toBeCloseTo(1.5);
    expect(full.outer).toBeCloseTo(2.1);
  });

  it("only grows with loudness", () => {
    const scales = Array.from({ length: 11 }, (_, i) => bloomScale(i / 10));
    scales.slice(1).forEach((scale, i) => {
      expect(scale.inner).toBeGreaterThan(scales[i].inner);
      expect(scale.outer).toBeGreaterThan(scales[i].outer);
    });
  });

  it("holds what is outside 0 to 1", () => {
    expect(bloomScale(-3)).toEqual(bloomScale(0));
    expect(bloomScale(7)).toEqual(bloomScale(1));
  });
});
