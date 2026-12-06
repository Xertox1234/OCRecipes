import type {
  LayoutFigure,
  LayoutPanelBlock,
  LayoutPiece,
} from "@shared/schemas/coach-blocks";
import {
  chartNumber,
  SPARKLINE_PAD,
  sparklineScale,
} from "./inline-chart-utils";

/**
 * Pure helpers for the Coach's layout panel (roadmap C5): the visible text
 * and the one spoken summary per piece, so LayoutPanel.tsx stays thin and
 * Vitest covers them. Every number comes from the server; nothing here
 * reads best_day's `basis`, which is the Coach's context, not the card's.
 */

type LayoutSingle = Extract<LayoutPiece, { figure: string }>;
type LayoutValue = LayoutSingle["value"];
type StatItem = Extract<LayoutPiece, { piece: "stat_row" }>["items"][number];
type SeriesValue = Extract<LayoutValue, { kind: "series" }>;
export type LayoutWindow = LayoutPanelBlock["window"];

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const DAY_MS = 24 * 60 * 60 * 1000;

const SPOKEN_UNIT = { kcal: "calories", g: "grams" } as const;

/** An ISO date (plus `addDays`) as a UTC Date, so no zone shifts the day. */
function utcDay(iso: string, addDays = 0): Date {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + addDays * DAY_MS);
}

/**
 * A week or less names a day by its weekday alone. Past a week a weekday
 * repeats, so the windows that are longer than a week add the date.
 */
const isLongWindow = (window: LayoutWindow) =>
  window === "14d" || window === "28d";

/** "Thursday", or "Thursday, Dec 3" on a window past a week. */
function dayName(iso: string, window: LayoutWindow, addDays = 0): string {
  const d = utcDay(iso, addDays);
  const weekday = WEEKDAYS[d.getUTCDay()];
  return isLongWindow(window)
    ? `${weekday}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
    : weekday;
}

export function ratioPercent(v: { value: number; goal: number }): number {
  return Math.round((v.value / v.goal) * 100);
}

/** "Saturday, Sunday". */
export function weekdayList(dates: string[]): string {
  return dates.map((d) => dayName(d, "7d")).join(", ");
}

/**
 * "Not logged: Saturday, Sunday" on a window of a week or less; past a week
 * missed days are counted ("Not logged on 3 days") and any other day is
 * dated ("Best day: Thursday, Dec 3").
 */
export function noteText(
  figure: LayoutFigure,
  label: string,
  dates: string[],
  window: LayoutWindow,
): string {
  if (!isLongWindow(window)) return `${label}: ${weekdayList(dates)}`;
  if (figure === "missed_days") {
    return `${label} on ${dates.length} ${dates.length === 1 ? "day" : "days"}`;
  }
  // A dated name carries its own comma, so dates are split by semicolons.
  return `${label}: ${dates.map((d) => dayName(d, window)).join("; ")}`;
}

/**
 * A headline's one line: "5 of 7 days logged", "Average calories: 1,850
 * kcal". The days-logged phrase is fixed; the label is model-written.
 */
export function headlineText(
  figure: LayoutFigure,
  label: string,
  value: Extract<LayoutValue, { kind: "count" | "scalar" }>,
): string {
  if (value.kind === "scalar") {
    return `${label}: ${chartNumber(value.value)} ${value.unit}`;
  }
  return figure === "days_logged"
    ? `${value.value} of ${value.of} days logged`
    : `${label}: ${value.value} of ${value.of} days`;
}

/**
 * Point positions for a series in a box `width` by `height`, oldest day on
 * the left. Every day keeps its slot; a day with nothing logged (null) is a
 * gap that breaks the line, never a zero. Each segment is a run of logged
 * days; a one-point segment is drawn as a dot. Empty before layout.
 */
export function seriesSegments(
  points: (number | null)[],
  width: number,
  height: number,
): { x: number; y: number }[][] {
  const values = points.filter((p): p is number => p !== null);
  if (values.length === 0 || width <= 0 || height <= 0) return [];
  const pad = SPARKLINE_PAD;
  const y = sparklineScale(values, height);
  const step = points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;
  const x = (i: number) => (points.length > 1 ? pad + i * step : width / 2);
  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  points.forEach((p, i) => {
    if (p === null) {
      if (current.length > 0) segments.push(current);
      current = [];
    } else {
      current.push({ x: x(i), y: y(p) });
    }
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

/**
 * The day of the highest logged point; a tie goes to the later day. Null
 * when no day stands out: nothing logged, or every logged day the same.
 */
function highestDay(series: SeriesValue, window: LayoutWindow): string | null {
  let best = -1;
  let high = -Infinity;
  let low = Infinity;
  for (let i = 0; i < series.points.length; i++) {
    const p = series.points[i];
    if (p === null) continue;
    low = Math.min(low, p);
    if (p >= high) {
      best = i;
      high = p;
    }
  }
  return best < 0 || high === low
    ? null
    : dayName(series.startDate, window, best);
}

function scalarSpoken(label: string, value: number, unit: "kcal" | "g") {
  return `${label}, ${chartNumber(value)} ${SPOKEN_UNIT[unit]}`;
}

function ratioSpoken(label: string, value: { value: number; goal: number }) {
  return `${label}, ${ratioPercent(value)} percent of goal`;
}

function singleSummary(p: LayoutSingle, window: LayoutWindow): string {
  const v = p.value;
  switch (p.piece) {
    case "headline":
      if (v.kind === "count") return headlineText(p.figure, p.label, v);
      if (v.kind === "scalar") return scalarSpoken(p.label, v.value, v.unit);
      return "";
    case "ring":
      return v.kind === "ratio" ? ratioSpoken(p.label, v) : "";
    case "trend": {
      // Nothing logged draws nothing, so the piece is left out.
      if (v.kind !== "series" || v.points.every((p) => p === null)) return "";
      const day = highestDay(v, window);
      return day === null ? p.label : `${p.label}, highest ${day}`;
    }
    case "note":
      return v.kind === "days"
        ? noteText(p.figure, p.label, v.dates, window)
        : "";
  }
}

function statSpoken(item: StatItem): string {
  const v = item.value;
  switch (v.kind) {
    case "scalar":
      return scalarSpoken(item.label, v.value, v.unit);
    case "count":
      return `${item.label}, ${v.value} of ${v.of} days`;
    case "ratio":
      return ratioSpoken(item.label, v);
  }
}

/**
 * The one spoken string per piece; a pair or a stat row speaks every part.
 * Empty for a piece with nothing to draw, which the panel then leaves out.
 */
export function pieceSummary(p: LayoutPiece, window: LayoutWindow): string {
  switch (p.piece) {
    case "pair":
      return p.items
        .map((item) => singleSummary(item, window))
        .filter(Boolean)
        .join(". ");
    case "stat_row":
      return p.items.map(statSpoken).join(". ");
    default:
      return singleSummary(p, window);
  }
}
