/** Pure logic for the kit's Chart: bar heights and the spoken text. */
import { formatStat } from "./display-utils";

export interface ChartPoint {
  /** Under the bar: "Thu". */
  label: string;
  /** Read aloud: "Thursday". */
  spoken: string;
  /** Null: nothing recorded, which is not a zero. */
  value: number | null;
}

/** With more bars than this, a number or a name each would not be readable. */
export const CHART_LABELLED_BARS = 7;

/** Room above the highest bar or the goal line. */
const HEADROOM = 1.1;

export interface ChartGeometry {
  /** Bar heights in points, null where nothing was recorded. */
  bars: (number | null)[];
  /** The goal line, up from the bottom; null with no goal. */
  goal: number | null;
}

export function chartGeometry(
  points: ChartPoint[],
  goal: number | null,
  height: number,
): ChartGeometry {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const top = Math.max(...values, goal ?? 0) * HEADROOM;
  const scale = (v: number) => (top > 0 ? (v / top) * height : 0);
  return {
    bars: points.map((p) => (p.value === null ? null : scale(p.value))),
    goal: goal === null ? null : scale(goal),
  };
}

/** Between the goal line and a number moved out of its way. */
const OFF_LINE = 2;

/**
 * How far down its bar a number sits: at the top, or under the goal line
 * where the line would run through it.
 */
export function numberInset(
  height: number,
  goal: number | null,
  room: number,
): number {
  const crosses = goal !== null && goal < height && goal > height - room;
  return crosses && goal >= room ? height - goal + OFF_LINE : 0;
}

/**
 * How far above its bar a number sits when the bar is too low to hold it:
 * right on it, or over the goal line where the line would run through it.
 */
export function numberLift(
  height: number,
  goal: number | null,
  room: number,
): number {
  const crosses = goal !== null && goal >= height && goal < height + room;
  return crosses ? goal - height + OFF_LINE : 0;
}

/** The whole chart in words: every bar, or the range when there are many. */
export function chartSpoken(
  label: string,
  points: ChartPoint[],
  goal: number | null,
  unit: string,
): string {
  const logged = points.flatMap((p) =>
    p.value === null ? [] : [{ ...p, value: p.value }],
  );
  const amount = (v: number) => `${formatStat(v)} ${unit}`;
  const said =
    points.length <= CHART_LABELLED_BARS
      ? points.map(
          (p) =>
            `${p.spoken}, ${p.value === null ? "nothing logged" : amount(p.value)}`,
        )
      : [
          `${points[0].spoken} to ${points[points.length - 1].spoken}`,
          `${logged.length} of ${points.length} days logged`,
          ...(logged.length > 0 ? range(logged, amount) : []),
        ];
  return [label, ...said, goal === null ? "" : `Goal ${amount(goal)}`]
    .filter(Boolean)
    .join(". ");
}

function range(
  logged: { spoken: string; value: number }[],
  amount: (v: number) => string,
): string[] {
  const low = logged.reduce((a, b) => (b.value < a.value ? b : a));
  const high = logged.reduce((a, b) => (b.value > a.value ? b : a));
  return [
    `Lowest ${amount(low.value)}, ${low.spoken}`,
    `Highest ${amount(high.value)}, ${high.spoken}`,
  ];
}
