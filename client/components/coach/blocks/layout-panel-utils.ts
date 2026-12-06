import type { LayoutFigure, LayoutPiece } from "@shared/schemas/coach-blocks";
import { chartNumber } from "./inline-chart-utils";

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

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const DAY_MS = 24 * 60 * 60 * 1000;

/** A note names its days up to a week; past that it counts them. */
const NOTE_NAMES_MAX = 7;

const SPOKEN_UNIT = { kcal: "calories", g: "grams" } as const;

/** The weekday of an ISO date (plus `addDays`), by UTC math so no zone shifts it. */
function weekdayOf(iso: string, addDays = 0): string {
  const ms = Date.parse(`${iso}T00:00:00Z`) + addDays * DAY_MS;
  return WEEKDAYS[new Date(ms).getUTCDay()];
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function ratioPercent(v: { value: number; goal: number }): number {
  return Math.round((v.value / v.goal) * 100);
}

/** "Saturday, Sunday". */
export function weekdayList(dates: string[]): string {
  return dates.map((d) => weekdayOf(d)).join(", ");
}

/** "Not logged: Saturday, Sunday", or "Not logged on 9 days" past a week. */
export function noteText(
  figure: LayoutFigure,
  label: string,
  dates: string[],
): string {
  if (figure === "missed_days" && dates.length > NOTE_NAMES_MAX) {
    return `${label} on ${dates.length} days`;
  }
  return `${label}: ${weekdayList(dates)}`;
}

/** A headline's one line: "5 of 7 days logged", "Average calories: 1,850 kcal". */
export function headlineText(
  figure: LayoutFigure,
  label: string,
  value: Extract<LayoutValue, { kind: "count" | "scalar" }>,
): string {
  if (value.kind === "scalar") {
    return `${label}: ${chartNumber(value.value)} ${value.unit}`;
  }
  return figure === "days_logged"
    ? `${value.value} of ${value.of} ${lowerFirst(label)}`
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
  const pad = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const y = (v: number) =>
    span === 0 ? height / 2 : pad + ((max - v) / span) * (height - pad * 2);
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

/** The weekday of the highest logged point; a tie goes to the later day. */
function highestWeekday(series: SeriesValue): string | null {
  let best = -1;
  let high = -Infinity;
  for (let i = 0; i < series.points.length; i++) {
    const p = series.points[i];
    if (p !== null && p >= high) {
      best = i;
      high = p;
    }
  }
  return best < 0 ? null : weekdayOf(series.startDate, best);
}

function scalarSpoken(label: string, value: number, unit: "kcal" | "g") {
  return `${label}, ${chartNumber(value)} ${SPOKEN_UNIT[unit]}`;
}

function ratioSpoken(label: string, value: { value: number; goal: number }) {
  return `${label}, ${ratioPercent(value)} percent of goal`;
}

function singleSummary(p: LayoutSingle): string {
  const v = p.value;
  switch (p.piece) {
    case "headline":
      if (v.kind === "count") return headlineText(p.figure, p.label, v);
      if (v.kind === "scalar") return scalarSpoken(p.label, v.value, v.unit);
      return "";
    case "ring":
      return v.kind === "ratio" ? ratioSpoken(p.label, v) : "";
    case "trend": {
      if (v.kind !== "series") return "";
      const day = highestWeekday(v);
      return day === null ? p.label : `${p.label}, highest ${day}`;
    }
    case "note":
      return v.kind === "days" ? noteText(p.figure, p.label, v.dates) : "";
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

/** The one spoken string per piece; a pair or a stat row speaks every part. */
export function pieceSummary(p: LayoutPiece): string {
  switch (p.piece) {
    case "pair":
      return p.items.map(singleSummary).filter(Boolean).join(". ");
    case "stat_row":
      return p.items.map(statSpoken).join(". ");
    default:
      return singleSummary(p);
  }
}
