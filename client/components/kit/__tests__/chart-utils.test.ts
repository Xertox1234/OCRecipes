import {
  chartGeometry,
  chartSpoken,
  numberInset,
  numberLift,
  type ChartPoint,
} from "../chart-utils";

const day = (spoken: string, value: number | null): ChartPoint => ({
  label: spoken.slice(0, 3),
  spoken,
  value,
});

describe("chartGeometry", () => {
  it("scales the bars and the goal line together, with room on top", () => {
    const g = chartGeometry([day("Monday", 50), day("Tuesday", 100)], 200, 110);
    expect(g.bars[0]).toBeCloseTo(25);
    expect(g.bars[1]).toBeCloseTo(50);
    expect(g.goal).toBeCloseTo(100);
  });

  it("keeps a bar over the goal on the chart", () => {
    const g = chartGeometry([day("Monday", 400)], 100, 110);
    expect(g.bars[0]).toBeCloseTo(100);
    expect(g.goal).toBeCloseTo(25);
  });

  it("gives a day with nothing recorded no bar, and a zero one of no height", () => {
    const g = chartGeometry([day("Monday", null), day("Tuesday", 0)], null, 96);
    expect(g).toEqual({ bars: [null, 0], goal: null });
  });
});

describe("numberInset", () => {
  it.each([
    ["no goal", 80, null, 0],
    ["under the goal", 60, 80, 0],
    ["passes the goal well below its number", 90, 40, 0],
    ["passes the goal where its number is", 90, 80, 12],
    ["passes a goal with no room under the line", 25, 10, 0],
  ])("a bar that %s", (_, height, goal, inset) => {
    expect(numberInset(height, goal, 20)).toBe(inset);
  });
});

describe("numberLift", () => {
  it.each([
    ["no goal", 7, null, 0],
    ["the goal well above its number", 7, 67, 0],
    ["the goal just above its number", 7, 27, 0],
    ["the goal where its number is", 7, 20, 15],
    ["a goal it passes", 15, 10, 0],
  ])("a short bar with %s", (_, height, goal, lift) => {
    expect(numberLift(height, goal, 20)).toBe(lift);
  });
});

describe("chartSpoken", () => {
  it("says each day of a week, and which have nothing logged", () => {
    expect(
      chartSpoken(
        "Protein",
        [day("Monday", 1088.4), day("Tuesday", null), day("Wednesday", 0)],
        130,
        "grams",
      ),
    ).toBe(
      "Protein. Monday, 1,088 grams. Tuesday, nothing logged. Wednesday, 0 grams. Goal 130 grams",
    );
  });

  it("says the range of a longer stretch", () => {
    const points = [
      ...Array.from({ length: 6 }, () => day("Sunday", null)),
      day("Monday", 90),
      day("Tuesday", 60),
    ];
    expect(chartSpoken("Protein", points, null, "grams")).toBe(
      "Protein. Sunday to Tuesday. 2 of 8 days logged. Lowest 60 grams, Tuesday. Highest 90 grams, Monday",
    );
  });

  it("has no range with nothing logged", () => {
    const points = Array.from({ length: 8 }, () => day("Sunday", null));
    expect(chartSpoken("Protein", points, null, "grams")).toBe(
      "Protein. Sunday to Sunday. 0 of 8 days logged",
    );
  });
});
