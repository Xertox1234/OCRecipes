import { describe, it, expect } from "vitest";
import type {
  TwoWeeksResponse,
  WeekCaloriesResponse,
} from "@/hooks/useWeekCalories";
import {
  averageLine,
  averageOf,
  datesTo,
  dayPoints,
  liveTwoWeeks,
  liveWeek,
  weekHead,
  weekTitle,
} from "../week-progress-utils";

describe("datesTo", () => {
  it("is the last day and the six before it, oldest first", () => {
    expect(datesTo("2026-11-26", 7)).toEqual([
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
    ]);
  });

  it("crosses a month and a year", () => {
    expect(datesTo("2026-01-02", 7)).toEqual([
      "2025-12-27",
      "2025-12-28",
      "2025-12-29",
      "2025-12-30",
      "2025-12-31",
      "2026-01-01",
      "2026-01-02",
    ]);
  });

  it("crosses a clock change without losing or repeating a day", () => {
    // US clocks went back on 2026-11-01.
    const dates = datesTo("2026-11-04", 7);
    expect(dates[0]).toBe("2026-10-29");
    expect(new Set(dates).size).toBe(7);
  });
});

describe("liveWeek", () => {
  const read = (calories: unknown[], endDate = "2026-11-20") => ({
    data: { endDate, calories } as unknown as WeekCaloriesResponse,
    isError: false,
  });

  it("is the week's calories once its read is in", () => {
    const r = read([100, 200, 300, 400, 500, 600, 700]);
    expect(liveWeek(r.data, r.isError, "2026-11-20")).toEqual([
      100, 200, 300, 400, 500, 600, 700,
    ]);
  });

  it("reads a sum that came back as a string, and a bad one as 0", () => {
    const r = read(["1420.5", null, "abc", -5, 0, 1800, "2000"]);
    expect(liveWeek(r.data, false, "2026-11-20")).toEqual([
      1420.5, 0, 0, 0, 0, 1800, 2000,
    ]);
  });

  it("is nothing while loading, after a failed read, or for another week", () => {
    const r = read([1, 2, 3, 4, 5, 6, 7]);
    expect(liveWeek(undefined, false, "2026-11-20")).toBeUndefined();
    expect(liveWeek(r.data, true, "2026-11-20")).toBeUndefined();
    expect(liveWeek(r.data, false, "2026-11-21")).toBeUndefined();
    expect(liveWeek(read([1, 2, 3]).data, false, "2026-11-20")).toBeUndefined();
  });
});

describe("liveTwoWeeks", () => {
  const days = Array.from({ length: 14 }, (_, i) => i + 1);
  const read = { endDate: "2026-11-20", calories: days, protein: days };

  it("is both once the read for its own days is in", () => {
    expect(liveTwoWeeks(read, false, "2026-11-20")).toEqual({
      calories: days,
      protein: days,
    });
    expect(liveTwoWeeks(undefined, false, "2026-11-20")).toBeUndefined();
    expect(liveTwoWeeks(read, true, "2026-11-20")).toBeUndefined();
    expect(liveTwoWeeks(read, false, "2026-11-21")).toBeUndefined();
  });

  it("is nothing when an older server answers with a week", () => {
    const week = { endDate: "2026-11-20", calories: days.slice(7) };
    expect(
      liveTwoWeeks(week as unknown as TwoWeeksResponse, false, "2026-11-20"),
    ).toBeUndefined();
  });
});

const dates = datesTo("2026-11-26", 7);

describe("averages", () => {
  it("leave out today and the days with nothing logged", () => {
    expect(
      averageOf([1800, 2200, 0, 2000, 1500, 1500, 400], dates, "2026-11-26"),
    ).toEqual({ average: 1800, days: 5 });
    // Today isn't among these days, so the last one counts.
    expect(averageOf([0, 0, 0, 0, 0, 1000, 2000], dates, "2026-11-30")).toEqual(
      { average: 1500, days: 2 },
    );
  });

  it("are nothing with only today logged", () => {
    const values = [0, 0, 0, 0, 0, 0, 400];
    expect(averageOf(values, dates, "2026-11-26")).toBeNull();
    expect(averageLine(values, dates, "2026-11-26", "g")).toBeNull();
  });

  it("count a day with food and no protein as 0 g, not as an empty day", () => {
    const protein = [100, 0, 0, 0, 0, 0, 0];
    const calories = [2000, 150, 0, 0, 0, 0, 0];
    expect(averageLine(protein, dates, "2026-11-26", "g", calories)).toBe(
      "Average of 2 days: 50 g",
    );
    expect(
      dayPoints(protein, dates, "2026-11-26", calories).map((p) => p.value),
    ).toEqual([100, 0, null, null, null, null, null]);
  });

  it("say how many days they cover", () => {
    const line = (values: number[]) =>
      averageLine(values, dates, "2026-11-26", "g");
    expect(line([90, 110, 0, 0, 0, 0, 0])).toBe("Average of 2 days: 100 g");
    expect(line([90, 0, 0, 0, 0, 0, 0])).toBe("Average of 1 day: 90 g");
  });
});

describe("weekHead", () => {
  const calories = [1800, 2200, 0, 2000, 1500, 1750, 400];

  it("is the average, and says its days", () => {
    expect(weekHead(calories, dates, "2026-11-26")).toEqual({
      title: "1,850 cal a day",
      detail: "Average of 5 days",
      spoken: "1,850 calories a day. Average of 5 days",
    });
  });

  it("says when a week that is over ended", () => {
    expect(weekHead(calories, dates, "2026-11-30").detail).toBe(
      "Average of 6 days to Thu, Nov 26",
    );
  });

  it("says when there is nothing to average", () => {
    const none = [0, 0, 0, 0, 0, 0, 0];
    expect(weekHead(none, dates, "2026-11-26")).toEqual({
      title: "Nothing logged before today",
      detail: undefined,
      spoken: "Nothing logged before today",
    });
    expect(weekHead(none, dates, "2026-11-30").spoken).toBe(
      "Nothing logged these seven days. 7 days to Thu, Nov 26",
    );
  });
});

describe("weekTitle", () => {
  it("is this week when it ends today, else names the last day", () => {
    expect(weekTitle("2026-11-26", "2026-11-26")).toBe("This week");
    expect(weekTitle("2026-11-20", "2026-11-26")).toBe("7 days to Fri, Nov 20");
  });
});

describe("dayPoints", () => {
  it("has a week's days by name, and nothing for one not logged", () => {
    const points = dayPoints([1800, 0, 1, 1, 1, 1, 400], dates, "2026-11-26");
    expect(points[0]).toEqual({ label: "Fri", spoken: "Friday", value: 1800 });
    expect(points[1].value).toBeNull();
    expect(points[6]).toEqual({ label: "Today", spoken: "Today", value: 400 });
  });

  it("has a longer stretch by date", () => {
    const [first] = dayPoints(
      Array<number>(14).fill(100),
      datesTo("2026-11-26", 14),
      "2026-11-26",
    );
    expect(first).toMatchObject({ label: "Nov 13", spoken: "November 13" });
  });
});
