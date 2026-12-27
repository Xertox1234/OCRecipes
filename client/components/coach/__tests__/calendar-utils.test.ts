import type { CoachDay } from "@shared/schemas/coach-days";
import {
  dayButton,
  dayLine,
  daySpoken,
  fullDay,
  dotSize,
  monthGrid,
  monthTitle,
  rowMonths,
  stepMonth,
} from "../calendar-utils";

const day = (over: Partial<CoachDay> = {}): CoachDay => ({
  date: "2026-12-15",
  chat: false,
  meals: 0,
  recipes: 0,
  planned: 0,
  lists: 0,
  ...over,
});

describe("monthGrid", () => {
  it("starts the weeks on Sunday and fills them with gaps", () => {
    const december = monthGrid("2026-12");
    expect(december).toHaveLength(5);
    expect(december[0]).toEqual([
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(december[4]).toEqual([
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      null,
      null,
    ]);
  });
  it("draws as many weeks as the month touches", () => {
    // Sunday to Saturday exactly.
    expect(monthGrid("2026-02")).toHaveLength(4);
    // 31 days from a Saturday.
    expect(monthGrid("2026-08")).toHaveLength(6);
    expect(monthGrid("2028-02").flat().filter(Boolean)).toHaveLength(29);
  });
});

describe("stepMonth", () => {
  const today = "2026-12-24";
  it("goes over the end of a year", () => {
    expect(stepMonth("2026-01", -1, today)).toBe("2025-12");
    expect(stepMonth("2025-12", 1, today)).toBe("2026-01");
  });
  it("stops at this month, and where the server's calendar begins", () => {
    expect(stepMonth("2026-12", 1, today)).toBeNull();
    expect(stepMonth("2020-01", -1, today)).toBeNull();
  });
});

it("names months and days in full, with the year when it isn't this one", () => {
  expect(monthTitle("2026-12")).toBe("December 2026");
  expect(fullDay("2026-12-15", "2026-12-24")).toBe("Tuesday, December 15");
  expect(fullDay("2025-12-15", "2026-12-24")).toBe("Monday, December 15, 2025");
});

describe("a day", () => {
  it("has a dot for food or chat only", () => {
    expect(dotSize(day({ chat: true }))).toBe(5);
    expect(dotSize(day({ recipes: 1, planned: 2, lists: 1 }))).toBeNull();
    expect(dotSize(undefined)).toBeNull();
  });
  it.each([
    [1, 5],
    [2, 7],
    [3, 7],
    [4, 9],
    [5, 9],
    [12, 9],
  ])("has a bigger dot for more food: %s logged", (meals, size) => {
    expect(dotSize(day({ meals }))).toBe(size);
    expect(dotSize(day({ meals, chat: true }))).toBe(size);
  });
  it("opens the chat, or else its food, or nothing", () => {
    expect(dayButton(day({ chat: true, meals: 2 }))).toBe("chat");
    expect(dayButton(day({ meals: 2 }))).toBe("log");
    expect(dayButton(day({ lists: 1 }))).toBeNull();
    expect(dayButton(undefined)).toBeNull();
  });
  it("counts what was done, one or many", () => {
    expect(dayLine(day({ meals: 2, recipes: 1 }))).toBe(
      "2 meals logged · 1 recipe saved",
    );
    expect(dayLine(day({ meals: 1, recipes: 2, planned: 1, lists: 2 }))).toBe(
      "1 meal logged · 2 recipes saved · 1 meal planned · 2 grocery lists made",
    );
    expect(dayLine(day({ planned: 3, lists: 1 }))).toBe(
      "3 meals planned · 1 grocery list made",
    );
    expect(dayLine(day({ chat: true }))).toBeNull();
    expect(dayLine(undefined)).toBeNull();
  });
  it("is said with what its dot shows", () => {
    const today = "2026-12-24";
    const say = (d: CoachDay | undefined, date = "2026-12-15") =>
      daySpoken(date, d, today);
    expect(say(undefined)).toBe("Tuesday, December 15");
    expect(say(day({ chat: true, meals: 1 }))).toBe(
      "Tuesday, December 15, food and chat",
    );
    expect(say(day({ meals: 1 }))).toBe("Tuesday, December 15, food");
    expect(say(day({ chat: true }))).toBe("Tuesday, December 15, chat");
    expect(say(undefined, today)).toBe("Today, Thursday, December 24");
  });
});

it("reads each month the chat's rows are in once", () => {
  const rows = ["2026-11-30", "2026-11-30", "2026-12-01"].map((d) => ({
    day: d,
  }));
  expect(rowMonths(rows)).toEqual(["2026-11", "2026-12"]);
});
