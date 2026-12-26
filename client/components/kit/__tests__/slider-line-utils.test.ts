import { plainNumber, rubber, stringPaths } from "../slider-line-utils";

describe("rubber", () => {
  it("gives less and less, the same both ways, and never all of its room", () => {
    expect(rubber(0)).toBe(0);
    expect(rubber(-40)).toBe(-rubber(40));
    expect(rubber(40)).toBeLessThan(40);
    expect(rubber(80) - rubber(40)).toBeLessThan(rubber(40));
    expect(rubber(10000, 46)).toBeLessThan(46);
  });
});

describe("stringPaths", () => {
  const ends = (d: string) => {
    const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    return { first: n.slice(0, 2), last: n.slice(-2) };
  };

  it("meets at the handle, with its ends held still", () => {
    for (const [bend, y] of [
      [0, 50],
      [20, 70],
      [-20, 30],
    ]) {
      const { filled, rest } = stringPaths(100, bend, 16, 300, 50);
      expect(ends(filled)).toEqual({ first: [16, 50], last: [100, y] });
      expect(ends(rest)).toEqual({ first: [100, y], last: [300, 50] });
    }
  });
});

describe("plainNumber", () => {
  it("rolls a bare number, and leaves words and units alone", () => {
    expect(plainNumber("1.50")).toEqual({ value: 1.5, decimals: 2 });
    expect(plainNumber("1,170")).toEqual({ value: 1170, decimals: 0 });
    expect(plainNumber("110 g")).toBeNull();
    expect(plainNumber("Half")).toBeNull();
    expect(plainNumber("-3")).toBeNull();
    expect(plainNumber("12,345,678")?.value).toBe(12345678);
    // A comma for the decimals, as in much of Europe, is not a thousand.
    expect(plainNumber("1,5")).toBeNull();
    expect(plainNumber("12,50")).toBeNull();
  });
});
