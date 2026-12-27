/**
 * Coach v2: the calendar over the chat and the counted line under each day
 * (Phase 5, step 3). Counts from records, never AI and never calories.
 * Months are "yyyy-mm" and days "yyyy-mm-dd", as the phone counts them.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import type { CoachDay } from "@shared/schemas/coach-days";

/** The first month GET /api/chat/days answers. */
const FIRST_MONTH = "2020-01";

export const monthOf = (day: string): string => day.slice(0, 7);

/** Noon UTC, formatted in UTC: the same calendar day everywhere. */
const inUtc = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** The month's weeks from Sunday, null where another month's days would be. */
export function monthGrid(month: string): (string | null)[][] {
  const [year, m] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from(
    { length: new Date(Date.UTC(year, m - 1, 1)).getUTCDay() },
    () => null,
  );
  for (let d = 1; d <= length; d++)
    cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
}

/** The month before or after; null past this month or the calendar's start. */
export function stepMonth(
  month: string,
  by: 1 | -1,
  today: string,
): string | null {
  const [year, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, m - 1 + by, 1))
    .toISOString()
    .slice(0, 7);
  return next < FIRST_MONTH || next > monthOf(today) ? null : next;
}

/** "December 2026" */
export const monthTitle = (month: string): string =>
  inUtc(`${month}-01`, { month: "long", year: "numeric" });

/** "Tuesday, December 15" */
export const fullDay = (day: string, today: string): string =>
  inUtc(day, {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });

/**
 * How big a day's dot is: a bigger one for more meals logged, the smallest
 * for only chat. A day with only a plan or a list has none.
 */
export function dotSize(day: CoachDay | undefined): 5 | 7 | 9 | null {
  if (!day || (!day.chat && day.meals === 0)) return null;
  return day.meals >= 4 ? 9 : day.meals >= 2 ? 7 : 5;
}

/** Where the picked day's button goes. */
export function dayButton(day: CoachDay | undefined): "chat" | "log" | null {
  if (day?.chat) return "chat";
  return day && day.meals > 0 ? "log" : null;
}

/** "2 meals logged · 1 recipe saved", or null with nothing to count. */
export function dayLine(day: CoachDay | undefined): string | null {
  if (!day) return null;
  const count = (n: number, thing: string, done: string) =>
    n > 0 ? [`${n} ${thing}${n === 1 ? "" : "s"} ${done}`] : [];
  const parts = [
    ...count(day.meals, "meal", "logged"),
    ...count(day.recipes, "recipe", "saved"),
    ...count(day.planned, "meal", "planned"),
    ...count(day.lists, "grocery list", "made"),
  ];
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** A day in the grid for a screen reader: its date and what its dot shows. */
export function daySpoken(
  date: string,
  day: CoachDay | undefined,
  today: string,
): string {
  const has = [
    ...(day && day.meals > 0 ? ["food"] : []),
    ...(day?.chat ? ["chat"] : []),
  ].join(" and ");
  return [
    ...(date === today ? ["Today"] : []),
    fullDay(date, today),
    ...(has ? [has] : []),
  ].join(", ");
}

/** The months the rows' days are in. */
export const rowMonths = (rows: readonly { day: string }[]): string[] => [
  ...new Set(rows.map((r) => monthOf(r.day))),
];
