import { describe, it, expect, vi, afterEach } from "vitest";
import { layoutPanelBlockSchema } from "@shared/schemas/coach-blocks";
import type { LayoutPanelBlock } from "@shared/schemas/coach-blocks";
import { readLayoutRequest } from "../day-progress-request";
import type { LayoutRequest } from "../day-progress-request";
import type { IntakeDay, IntakeWindow } from "../intake-window";
import { readIntakeWindow } from "../intake-window";
import { buildLayoutPanelBlock, fillLayout } from "../layout-panel";

vi.mock("../intake-window", () => ({ readIntakeWindow: vi.fn() }));

const TODAY = "2026-12-06"; // a Sunday

const day = (
  date: string,
  meals: number,
  calories = 0,
  protein = 0,
): IntakeDay => ({ date, meals, calories, protein, carbs: 200, fat: 60 });

/** Mon 11-30 to Sun 12-06: five logged weekdays, Saturday and today empty. */
function weekDays(): IntakeDay[] {
  return [
    day("2026-11-30", 3, 1800, 80),
    day("2026-12-01", 3, 2200, 110),
    day("2026-12-02", 2, 1900, 70),
    day("2026-12-03", 3, 2000, 100),
    day("2026-12-04", 3, 1600, 95),
    day("2026-12-05", 0),
    day("2026-12-06", 0),
  ];
}

function windowOf(
  days: IntakeDay[],
  over: Partial<IntakeWindow> = {},
): IntakeWindow {
  return {
    from: days[0].date,
    to: days[days.length - 1].date,
    goals: { calories: 2000, protein: 100, carbs: null, fat: null },
    sensitive: false,
    days,
    ...over,
  };
}

const WEEK_EXAMPLE: LayoutRequest = {
  title: "Your week",
  window: "7d",
  pieces: [
    { piece: "headline", figure: "days_logged" },
    {
      piece: "pair",
      items: [
        { piece: "ring", figure: "protein_vs_goal" },
        { piece: "ring", figure: "calories_vs_goal" },
      ],
    },
    { piece: "trend", figure: "protein_by_day" },
    { piece: "trend", figure: "calories_by_day" },
    { piece: "note", figure: "best_day" },
    { piece: "note", figure: "missed_days" },
  ],
};

/** Every non-null result must survive the block schema unchanged. */
function fill(req: LayoutRequest, data: IntakeWindow): LayoutPanelBlock | null {
  const out = fillLayout(req, data, TODAY);
  if (out !== null) expect(layoutPanelBlockSchema.parse(out)).toEqual(out);
  return out;
}

function figuresOf(block: LayoutPanelBlock | null): string[] {
  return (block?.pieces ?? []).flatMap((p) =>
    "items" in p ? p.items.map((i) => i.figure) : [p.figure],
  );
}

function pieceFor(block: LayoutPanelBlock | null, figure: string) {
  for (const p of block?.pieces ?? []) {
    if ("figure" in p && p.figure === figure) return p;
  }
  return undefined;
}

describe("fillLayout", () => {
  it("fills the agreed week example", () => {
    const out = fill(WEEK_EXAMPLE, windowOf(weekDays()));
    expect(out).toEqual({
      type: "layout_panel",
      title: "Your week",
      window: "7d",
      endDate: TODAY,
      pieces: [
        {
          piece: "headline",
          figure: "days_logged",
          label: "Days logged",
          // Today has nothing logged yet, so it is not counted in the "of".
          value: { kind: "count", value: 5, of: 6 },
        },
        {
          piece: "pair",
          items: [
            {
              piece: "ring",
              figure: "protein_vs_goal",
              label: "Protein",
              value: { kind: "ratio", value: 91, goal: 100, unit: "g" },
            },
            {
              piece: "ring",
              figure: "calories_vs_goal",
              label: "Calories",
              value: { kind: "ratio", value: 1900, goal: 2000, unit: "kcal" },
            },
          ],
        },
        {
          piece: "trend",
          figure: "protein_by_day",
          label: "Protein by day",
          value: {
            kind: "series",
            startDate: "2026-11-30",
            points: [80, 110, 70, 100, 95, null, null],
          },
        },
        {
          piece: "trend",
          figure: "calories_by_day",
          label: "Calories by day",
          value: {
            kind: "series",
            startDate: "2026-11-30",
            points: [1800, 2200, 1900, 2000, 1600, null, null],
          },
        },
        {
          piece: "note",
          figure: "best_day",
          label: "Best day",
          value: {
            kind: "days",
            dates: ["2026-12-03"],
            basis: "protein_met",
          },
        },
        {
          piece: "note",
          figure: "missed_days",
          label: "Not logged",
          value: { kind: "days", dates: ["2026-12-05"] },
        },
      ],
    });
  });

  it("today in progress is not missed, not averaged, never best", () => {
    // Today empty: not in missed_days.
    const empty = fill(WEEK_EXAMPLE, windowOf(weekDays()));
    expect(pieceFor(empty, "missed_days")?.value).toEqual({
      kind: "days",
      dates: ["2026-12-05"],
    });

    // Today one small meal: averages ignore it, the series shows it.
    const small = weekDays();
    small[6] = day(TODAY, 1, 300, 20);
    const req: LayoutRequest = {
      window: "7d",
      pieces: [
        { piece: "headline", figure: "calories_avg" },
        { piece: "headline", figure: "days_logged" },
        { piece: "trend", figure: "calories_by_day" },
        { piece: "headline", figure: "protein_days_met" },
      ],
    };
    const out = fill(req, windowOf(small));
    expect(pieceFor(out, "calories_avg")?.value).toEqual({
      kind: "scalar",
      value: 1900,
      unit: "kcal",
    });
    expect(pieceFor(out, "days_logged")?.value).toEqual({
      kind: "count",
      value: 6,
      of: 7,
    });
    const series = pieceFor(out, "calories_by_day")?.value;
    expect(series?.kind === "series" && series.points[6]).toBe(300);
    // Protein met on 12-01 and 12-03 (and 12-04 at 95 >= 90), of six complete days.
    expect(pieceFor(out, "protein_days_met")?.value).toEqual({
      kind: "count",
      value: 3,
      of: 6,
    });

    // Today a full day exactly on goal, protein met: still never best.
    const full = weekDays();
    full[6] = day(TODAY, 3, 2000, 120);
    const best = fill(
      { window: "7d", pieces: [{ piece: "note", figure: "best_day" }] },
      windowOf(full),
    );
    expect(pieceFor(best, "best_day")?.value).toEqual({
      kind: "days",
      dates: ["2026-12-03"],
      basis: "protein_met",
    });
  });

  it("guard on keeps only days_logged and missed_days", () => {
    const out = fill(WEEK_EXAMPLE, windowOf(weekDays(), { sensitive: true }));
    expect(figuresOf(out)).toEqual(["days_logged", "missed_days"]);
  });

  it("guard on turns a mixed stat_row into its one safe headline", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          { piece: "stat_row", figures: ["days_logged", "protein_avg"] },
        ],
      },
      windowOf(weekDays(), { sensitive: true }),
    );
    expect(out?.pieces).toEqual([
      {
        piece: "headline",
        figure: "days_logged",
        label: "Days logged",
        value: { kind: "count", value: 5, of: 6 },
      },
    ]);
  });

  it("no protein goal turns the ring pair into the calorie ring alone", () => {
    const data = windowOf(weekDays(), {
      goals: { calories: 2000, protein: null, carbs: null, fat: null },
    });
    const out = fill(WEEK_EXAMPLE, data);
    expect(out?.pieces[1]).toEqual({
      piece: "ring",
      figure: "calories_vs_goal",
      label: "Calories",
      value: { kind: "ratio", value: 1900, goal: 2000, unit: "kcal" },
    });
  });

  it("best day prefers protein met, then closest to calories, later on a tie", () => {
    const req: LayoutRequest = {
      window: "7d",
      pieces: [{ piece: "note", figure: "best_day" }],
    };
    const days = [
      day("2026-11-30", 0),
      day("2026-12-01", 3, 2000, 50), // closest, protein missed
      day("2026-12-02", 3, 2300, 100), // protein met
      day("2026-12-03", 3, 1500, 60),
      day("2026-12-04", 0),
      day("2026-12-05", 0),
      day("2026-12-06", 0),
    ];
    expect(pieceFor(fill(req, windowOf(days)), "best_day")?.value).toEqual({
      kind: "days",
      dates: ["2026-12-02"],
      basis: "protein_met",
    });

    const tie = [
      day("2026-11-30", 0),
      day("2026-12-01", 3, 1900, 120),
      day("2026-12-02", 0),
      day("2026-12-03", 3, 2100, 120),
      day("2026-12-04", 1, 2000, 120), // not a full day
      day("2026-12-05", 0),
      day("2026-12-06", 0),
    ];
    expect(pieceFor(fill(req, windowOf(tie)), "best_day")?.value).toEqual({
      kind: "days",
      dates: ["2026-12-03"],
      basis: "protein_met",
    });

    const noProtein = [
      day("2026-11-30", 0),
      day("2026-12-01", 3, 1800, 40),
      day("2026-12-02", 3, 2050, 40),
      day("2026-12-03", 0),
      day("2026-12-04", 0),
      day("2026-12-05", 0),
      day("2026-12-06", 0),
    ];
    expect(pieceFor(fill(req, windowOf(noProtein)), "best_day")?.value).toEqual(
      { kind: "days", dates: ["2026-12-02"], basis: "calories" },
    );

    const noProteinGoal = windowOf(
      [
        day("2026-11-30", 0),
        day("2026-12-01", 3, 1800, 40),
        day("2026-12-02", 3, 2050, 40),
        day("2026-12-03", 0),
        day("2026-12-04", 0),
        day("2026-12-05", 0),
        day("2026-12-06", 0),
      ],
      { goals: { calories: 2000, protein: null, carbs: null, fat: null } },
    );
    const noBasis = pieceFor(fill(req, noProteinGoal), "best_day")?.value;
    expect(noBasis).toEqual({ kind: "days", dates: ["2026-12-02"] });
    expect(noBasis).not.toHaveProperty("basis");

    const noGoal = windowOf(days, {
      goals: { calories: null, protein: 100, carbs: null, fat: null },
    });
    expect(fill(req, noGoal)).toBeNull();
  });

  it("drops unknown pieces, unknown figures and wrong kinds", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          { piece: "ring", figure: "days_logged" },
          { piece: "spinner" },
          { piece: "headline", figure: "weight" },
          { piece: "headline", figure: "constructor" },
          { piece: "note", figure: "toString" },
          { piece: "headline", figure: "fat_avg" },
        ],
      },
      windowOf(weekDays()),
    );
    expect(figuresOf(out)).toEqual(["fat_avg"]);
  });

  it("a digit in title or label falls back to the default", () => {
    const out = fill(
      {
        title: "Week 49",
        window: "7d",
        pieces: [
          { piece: "headline", figure: "days_logged", label: "Logged 5x" },
          { piece: "headline", figure: "protein_avg", label: "Your protein" },
        ],
      },
      windowOf(weekDays()),
    );
    expect(out?.title).toBe("Your week");
    expect(pieceFor(out, "days_logged")?.label).toBe("Days logged");
    expect(pieceFor(out, "protein_avg")?.label).toBe("Your protein");
  });

  it("collapses whitespace runs and drops text with control characters", () => {
    const out = fill(
      {
        title: "Your\n\n\nweek",
        window: "7d",
        pieces: [
          { piece: "headline", figure: "days_logged", label: "Days\u0007in" },
          { piece: "headline", figure: "protein_avg", label: "My \t protein" },
        ],
      },
      windowOf(weekDays()),
    );
    expect(out?.title).toBe("Your week");
    expect(pieceFor(out, "days_logged")?.label).toBe("Days logged");
    expect(pieceFor(out, "protein_avg")?.label).toBe("My protein");
  });

  it("days_logged counts today only once something is logged today", () => {
    const req: LayoutRequest = {
      window: "7d",
      pieces: [{ piece: "headline", figure: "days_logged" }],
    };
    expect(
      pieceFor(fill(req, windowOf(weekDays())), "days_logged")?.value,
    ).toEqual({ kind: "count", value: 5, of: 6 });
    const logged = weekDays();
    logged[6] = day(TODAY, 1, 400, 20);
    expect(pieceFor(fill(req, windowOf(logged)), "days_logged")?.value).toEqual(
      { kind: "count", value: 6, of: 7 },
    );
    const todayOnly: LayoutRequest = { ...req, window: "today" };
    expect(
      pieceFor(fill(todayOnly, windowOf([day(TODAY, 0)])), "days_logged")
        ?.value,
    ).toEqual({ kind: "count", value: 0, of: 1 });
  });

  it("a pair with one readable half draws that half alone", () => {
    const req = readLayoutRequest({
      type: "layout",
      window: "7d",
      pieces: [
        {
          piece: "pair",
          items: [{ piece: "ring", figure: "protein_vs_goal" }, "oops"],
        },
      ],
    });
    expect(req).toBeDefined();
    const out = req ? fill(req, windowOf(weekDays())) : null;
    expect(out?.pieces).toEqual([
      {
        piece: "ring",
        figure: "protein_vs_goal",
        label: "Protein",
        value: { kind: "ratio", value: 91, goal: 100, unit: "g" },
      },
    ]);
  });

  it("series under today is dropped; nothing left is null", () => {
    const data = windowOf([day(TODAY, 2, 900, 40)]);
    expect(
      fill(
        {
          window: "today",
          pieces: [{ piece: "trend", figure: "protein_by_day" }],
        },
        data,
      ),
    ).toBeNull();
  });

  it("today window counts today everywhere", () => {
    const out = fill(
      {
        window: "today",
        pieces: [
          { piece: "headline", figure: "days_logged" },
          { piece: "ring", figure: "protein_vs_goal" },
          { piece: "headline", figure: "protein_days_met" },
          { piece: "note", figure: "missed_days" },
        ],
      },
      windowOf([day(TODAY, 2, 900, 95)]),
    );
    expect(out?.title).toBe("Today");
    expect(out?.pieces.map((p) => ("value" in p ? p.value : null))).toEqual([
      { kind: "count", value: 1, of: 1 },
      { kind: "ratio", value: 95, goal: 100, unit: "g" },
      { kind: "count", value: 1, of: 1 },
    ]);
  });

  it("a stat_row keeps its first three items, from items or figures", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          {
            piece: "stat_row",
            figures: ["calories_avg", "protein_avg", "carbs_avg", "fat_avg"],
          },
          {
            piece: "stat_row",
            items: [
              {
                piece: "stat",
                figure: "protein_days_met",
                label: "Protein days",
              },
              { piece: "stat", figure: "protein_by_day" },
              { piece: "stat", figure: "calories_vs_goal" },
            ],
          },
        ],
      },
      windowOf(weekDays()),
    );
    expect(out?.pieces[0]).toMatchObject({
      piece: "stat_row",
      items: [
        { figure: "calories_avg" },
        { figure: "protein_avg" },
        { figure: "carbs_avg" },
      ],
    });
    expect(out?.pieces[1]).toMatchObject({
      piece: "stat_row",
      items: [
        { figure: "protein_days_met", label: "Protein days" },
        { figure: "calories_vs_goal", label: "Calories" },
      ],
    });
  });

  it("fills a stat_row given as bare figure and label items", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          {
            piece: "stat_row",
            items: [
              { figure: "calories_avg", label: "Calories" },
              { figure: "protein_avg" },
            ],
          },
        ],
      },
      windowOf(weekDays()),
    );
    expect(out?.pieces).toEqual([
      {
        piece: "stat_row",
        items: [
          {
            figure: "calories_avg",
            label: "Calories",
            value: { kind: "scalar", value: 1900, unit: "kcal" },
          },
          {
            figure: "protein_avg",
            label: "Average protein",
            value: { kind: "scalar", value: 91, unit: "g" },
          },
        ],
      },
    ]);
  });

  it("a stat_row left with one ratio is dropped; a pair inside a pair is dropped", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          { piece: "stat_row", figures: ["calories_vs_goal", "weight"] },
          {
            piece: "pair",
            items: [
              { piece: "pair", figure: "fat_avg" },
              { piece: "stat_row", figure: "carbs_avg" },
            ],
          },
          {
            piece: "pair",
            items: [
              { piece: "headline", figure: "fat_avg" },
              { piece: "headline", figure: "carbs_avg" },
              { piece: "headline", figure: "protein_avg" },
            ],
          },
          { piece: "headline", figure: "days_logged" },
        ],
      },
      windowOf(weekDays()),
    );
    expect(figuresOf(out)).toEqual(["days_logged"]);
  });

  it("keeps at most six pieces, a pair counting as one", () => {
    const out = fill(
      {
        window: "7d",
        pieces: [
          {
            piece: "pair",
            items: [
              { piece: "headline", figure: "fat_avg" },
              { piece: "headline", figure: "carbs_avg" },
            ],
          },
          { piece: "spinner" },
          { piece: "headline", figure: "days_logged" },
          { piece: "headline", figure: "calories_avg" },
          { piece: "headline", figure: "protein_avg" },
          { piece: "ring", figure: "calories_vs_goal" },
          { piece: "ring", figure: "protein_vs_goal" },
          { piece: "note", figure: "missed_days" },
        ],
      },
      windowOf(weekDays()),
    );
    expect(out?.pieces).toHaveLength(6);
    expect(figuresOf(out)).toEqual([
      "fat_avg",
      "carbs_avg",
      "days_logged",
      "calories_avg",
      "protein_avg",
      "calories_vs_goal",
      "protein_vs_goal",
    ]);
  });

  it("drops averages with no logged day and a missed_days with none missed", () => {
    const empty = windowOf(weekDays().map((d) => day(d.date, 0)));
    const out = fill(
      {
        window: "7d",
        pieces: [
          { piece: "headline", figure: "protein_avg" },
          { piece: "ring", figure: "calories_vs_goal" },
          { piece: "note", figure: "best_day" },
          { piece: "headline", figure: "days_logged" },
        ],
      },
      empty,
    );
    expect(figuresOf(out)).toEqual(["days_logged"]);

    const allLogged = weekDays().map((d) => day(d.date, 3, 2000, 100));
    allLogged[6] = day(TODAY, 0);
    expect(
      fill(
        { window: "7d", pieces: [{ piece: "note", figure: "missed_days" }] },
        windowOf(allLogged),
      ),
    ).toBeNull();
  });
});

describe("buildLayoutPanelBlock", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the window ending today in the user's zone", async () => {
    vi.useFakeTimers();
    // 2026-12-07 03:00 UTC is still 2026-12-06 in New York.
    vi.setSystemTime(new Date("2026-12-07T03:00:00Z"));
    vi.mocked(readIntakeWindow).mockResolvedValue(windowOf(weekDays()));

    const out = await buildLayoutPanelBlock(WEEK_EXAMPLE, {
      userId: "user-1",
      tz: "America/New_York",
    });

    expect(readIntakeWindow).toHaveBeenCalledWith(
      "user-1",
      "America/New_York",
      TODAY,
      7,
    );
    expect(out?.endDate).toBe(TODAY);
    expect(out?.pieces).toHaveLength(6);
  });
});
