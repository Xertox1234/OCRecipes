import { describe, it, expect } from "vitest";
import type { LayoutPiece } from "@shared/schemas/coach-blocks";
import {
  headlineText,
  noteText,
  pieceSummary,
  ratioPercent,
  seriesSegments,
  weekdayList,
} from "../layout-panel-utils";

type LayoutSingle = Extract<LayoutPiece, { figure: string }>;

const proteinRing: LayoutSingle = {
  piece: "ring",
  figure: "protein_vs_goal",
  label: "Protein",
  value: { kind: "ratio", value: 82, goal: 100, unit: "g" },
};

const caloriesRing: LayoutSingle = {
  piece: "ring",
  figure: "calories_vs_goal",
  label: "Calories",
  value: { kind: "ratio", value: 1920, goal: 2000, unit: "kcal" },
};

// 2026-12-01 is a Tuesday, so index 2 is Thursday.
const proteinTrend: LayoutSingle = {
  piece: "trend",
  figure: "protein_by_day",
  label: "Protein by day",
  value: {
    kind: "series",
    startDate: "2026-12-01",
    points: [100, 120, 160, 140, 130, null, null],
  },
};

describe("ratioPercent", () => {
  it("rounds the share of the goal to a whole percent", () => {
    expect(ratioPercent({ value: 82, goal: 100 })).toBe(82);
    expect(ratioPercent({ value: 1920, goal: 2000 })).toBe(96);
    expect(ratioPercent({ value: 2, goal: 3 })).toBe(67);
  });

  it("shows the true percent past the goal", () => {
    expect(ratioPercent({ value: 130, goal: 100 })).toBe(130);
  });
});

describe("weekdayList", () => {
  it("names each date's weekday, in order", () => {
    expect(weekdayList(["2026-12-05", "2026-12-06"])).toBe("Saturday, Sunday");
  });

  it("reads the date itself, with no time zone shift", () => {
    expect(weekdayList(["2026-12-03"])).toBe("Thursday");
  });
});

describe("noteText", () => {
  it("names the days for a short list", () => {
    expect(
      noteText("missed_days", "Not logged", ["2026-12-05", "2026-12-06"], "7d"),
    ).toBe("Not logged: Saturday, Sunday");
    expect(noteText("best_day", "Best day", ["2026-12-03"], "7d")).toBe(
      "Best day: Thursday",
    );
  });

  it("counts the missed days on a four-week panel", () => {
    const dates = Array.from(
      { length: 9 },
      (_, i) => `2026-11-${String(i + 10).padStart(2, "0")}`,
    );
    expect(noteText("missed_days", "Not logged", dates, "28d")).toBe(
      "Not logged on 9 days",
    );
  });

  it("names every missed day on a week panel", () => {
    const dates = Array.from({ length: 7 }, (_, i) => `2026-11-0${i + 2}`);
    expect(noteText("missed_days", "Not logged", dates, "7d")).toBe(
      "Not logged: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday",
    );
  });

  it("counts even a few missed days on a two-week panel", () => {
    expect(
      noteText(
        "missed_days",
        "Not logged",
        ["2026-11-24", "2026-12-01", "2026-12-05"],
        "14d",
      ),
    ).toBe("Not logged on 3 days");
  });

  it("dates the best day past a week, where a weekday alone repeats", () => {
    expect(noteText("best_day", "Best day", ["2026-12-03"], "14d")).toBe(
      "Best day: Thursday, Dec 3",
    );
    expect(noteText("best_day", "Best day", ["2026-11-27"], "28d")).toBe(
      "Best day: Friday, Nov 27",
    );
  });
});

describe("headlineText", () => {
  it("reads a days-logged count as one line", () => {
    expect(
      headlineText("days_logged", "Days logged", {
        kind: "count",
        value: 5,
        of: 7,
      }),
    ).toBe("5 of 7 days logged");
  });

  it("keeps the days-logged phrase whatever the model's label", () => {
    expect(
      headlineText("days_logged", "Your logging", {
        kind: "count",
        value: 5,
        of: 7,
      }),
    ).toBe("5 of 7 days logged");
  });

  it("gives any other count its label first", () => {
    expect(
      headlineText("protein_days_met", "Protein goal met", {
        kind: "count",
        value: 4,
        of: 6,
      }),
    ).toBe("Protein goal met: 4 of 6 days");
  });

  it("gives a scalar its unit", () => {
    expect(
      headlineText("calories_avg", "Average calories", {
        kind: "scalar",
        value: 1850.4,
        unit: "kcal",
      }),
    ).toBe("Average calories: 1,850.4 kcal");
  });
});

describe("seriesSegments", () => {
  it("breaks the line at a gap and keeps each day in its place", () => {
    const segs = seriesSegments([10, 20, null, 30], 100, 50);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toHaveLength(2);
    expect(segs[1]).toHaveLength(1);
    // Four slots across the width: the last point sits at the right edge,
    // not where a third point would.
    expect(segs[1][0].x).toBeCloseTo(96);
    expect(segs[0][0].x).toBeCloseTo(4);
    // Highest value at the top, lowest at the bottom.
    expect(segs[1][0].y).toBeCloseTo(4);
    expect(segs[0][0].y).toBeCloseTo(46);
  });

  it("draws a flat line through the middle when every value is the same", () => {
    const segs = seriesSegments([5, 5], 100, 50);
    expect(segs[0].map((p) => p.y)).toEqual([25, 25]);
  });

  it("centres a lone point", () => {
    const segs = seriesSegments([null, 7, null], 100, 50);
    expect(segs).toEqual([[{ x: 50, y: 25 }]]);
  });

  it("draws nothing before layout or with no values", () => {
    expect(seriesSegments([1, 2], 0, 50)).toEqual([]);
    expect(seriesSegments([null, null], 100, 50)).toEqual([]);
  });
});

describe("pieceSummary", () => {
  it("speaks a ring as a percent of the goal", () => {
    expect(pieceSummary(proteinRing, "7d")).toBe("Protein, 82 percent of goal");
  });

  it("names a series' highest day", () => {
    expect(pieceSummary(proteinTrend, "7d")).toBe(
      "Protein by day, highest Thursday",
    );
  });

  it("names no highest day when every logged day is the same", () => {
    for (const points of [
      [120, 120, 120, null, null, null, null],
      [0, 0, 0],
    ]) {
      expect(
        pieceSummary(
          {
            ...proteinTrend,
            value: { kind: "series", startDate: "2026-12-01", points },
          },
          "7d",
        ),
      ).toBe("Protein by day");
    }
  });

  it("is empty for a series with nothing logged", () => {
    expect(
      pieceSummary(
        {
          ...proteinTrend,
          value: {
            kind: "series",
            startDate: "2026-12-01",
            points: Array<null>(7).fill(null),
          },
        },
        "7d",
      ),
    ).toBe("");
  });

  it("dates the highest day past a week", () => {
    expect(pieceSummary(proteinTrend, "14d")).toBe(
      "Protein by day, highest Thursday, Dec 3",
    );
  });

  it("gives a tie for highest to the later day", () => {
    expect(
      pieceSummary(
        {
          ...proteinTrend,
          value: {
            kind: "series",
            startDate: "2026-12-01",
            points: [160, 100, 160],
          },
        },
        "7d",
      ),
    ).toBe("Protein by day, highest Thursday");
  });

  it("speaks a headline and a note as they read", () => {
    expect(
      pieceSummary(
        {
          piece: "headline",
          figure: "days_logged",
          label: "Days logged",
          value: { kind: "count", value: 5, of: 7 },
        },
        "7d",
      ),
    ).toBe("5 of 7 days logged");
    expect(
      pieceSummary(
        {
          piece: "note",
          figure: "missed_days",
          label: "Not logged",
          value: { kind: "days", dates: ["2026-12-05", "2026-12-06"] },
        },
        "7d",
      ),
    ).toBe("Not logged: Saturday, Sunday");
  });

  it("speaks a scalar's unit as a word", () => {
    expect(
      pieceSummary(
        {
          piece: "headline",
          figure: "protein_avg",
          label: "Average protein",
          value: { kind: "scalar", value: 120, unit: "g" },
        },
        "7d",
      ),
    ).toBe("Average protein, 120 grams");
  });

  it("never speaks best day's basis", () => {
    const text = pieceSummary(
      {
        piece: "note",
        figure: "best_day",
        label: "Best day",
        value: { kind: "days", dates: ["2026-12-03"], basis: "protein_met" },
      },
      "7d",
    );
    expect(text).toBe("Best day: Thursday");
  });

  it("speaks both halves of a pair, and every stat in a row", () => {
    expect(
      pieceSummary({ piece: "pair", items: [proteinRing, caloriesRing] }, "7d"),
    ).toBe("Protein, 82 percent of goal. Calories, 96 percent of goal");
    expect(
      pieceSummary(
        {
          piece: "stat_row",
          items: [
            {
              figure: "calories_avg",
              label: "Average calories",
              value: { kind: "scalar", value: 1850, unit: "kcal" },
            },
            {
              figure: "protein_days_met",
              label: "Protein goal met",
              value: { kind: "count", value: 4, of: 6 },
            },
            {
              figure: "fat_vs_goal",
              label: "Fat",
              value: { kind: "ratio", value: 60, goal: 80, unit: "g" },
            },
          ],
        },
        "7d",
      ),
    ).toBe(
      "Average calories, 1,850 calories. Protein goal met, 4 of 6 days. Fat, 75 percent of goal",
    );
  });

  it("is empty for a piece whose value is the wrong kind", () => {
    expect(
      pieceSummary(
        {
          piece: "ring",
          figure: "days_logged",
          label: "Days logged",
          value: { kind: "count", value: 5, of: 7 },
        },
        "7d",
      ),
    ).toBe("");
  });
});
