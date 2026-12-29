// client/components/coach/blocks/week-progress-utils.ts
/**
 * The week progress card (Coach roadmap T3, living blocks): the block names
 * its last day, and the card shows the calories of that day and the six
 * before it against the calorie goal as they are now, read in one request
 * that adds each day up as Home does. The block's snapshot stands in until the
 * week loads, or when it can't.
 */
import { toLocalDateString } from "@shared/lib/date";
import type { ChartPoint } from "@/components/kit";
import { formatStat } from "@/components/kit/display-utils";
import type {
  TwoWeeksResponse,
  WeekCaloriesResponse,
} from "@/hooks/useWeekCalories";
import { localDate } from "./day-progress-utils";

/** `count` days that end on `endDate`, oldest first. */
export function datesTo(endDate: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    // setDate moves a local date by calendar days, so a clock change can't
    // skip or repeat one.
    const d = localDate(endDate);
    d.setDate(d.getDate() - (count - 1 - i));
    return toLocalDateString(d);
  });
}

/** A total as a number: a sum can arrive as a string. */
function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A read's numbers, if there is one for each of `count` days. */
function perDay(values: unknown, count: number): number[] | undefined {
  return Array.isArray(values) && values.length === count
    ? values.map(num)
    : undefined;
}

/**
 * The week's calories, once its read has come back and the latest one
 * worked, for the card's own week; otherwise nothing, so the card shows the
 * reply's seven days rather than a mix of the two.
 */
export function liveWeek(
  week: WeekCaloriesResponse | undefined,
  isError: boolean,
  endDate: string,
): number[] | undefined {
  if (!week || isError || week.endDate !== endDate) return undefined;
  return perDay(week.calories, 7);
}

/** As `liveWeek`; a server from before "Two weeks" answers with a week. */
export function liveTwoWeeks(
  read: TwoWeeksResponse | undefined,
  isError: boolean,
  endDate: string,
): { calories: number[]; protein: number[] } | undefined {
  if (!read || isError || read.endDate !== endDate) return undefined;
  const calories = perDay(read.calories, 14);
  const protein = perDay(read.protein, 14);
  return calories && protein ? { calories, protein } : undefined;
}

/**
 * Leaves out `today`, a day still being logged, and days with nothing logged.
 * Null when none are left. `calories` says which days had food, so one with
 * no protein counts as 0 g.
 */
export function averageOf(
  values: number[],
  dates: string[],
  today: string,
  calories = values,
): { average: number; days: number } | null {
  const counted = values.filter(
    (v, i) => (v > 0 || calories[i] > 0) && dates[i] !== today,
  );
  if (counted.length === 0) return null;
  const sum = counted.reduce((a, b) => a + b, 0);
  return { average: sum / counted.length, days: counted.length };
}

/** "Average of 5 days". */
function averageDays(days: number): string {
  return `Average of ${days === 1 ? "1 day" : `${days} days`}`;
}

/** Under a chart: "Average of 5 days: 1,850 cal"; null with none. */
export function averageLine(
  values: number[],
  dates: string[],
  today: string,
  unit: string,
  calories = values,
): string | null {
  const average = averageOf(values, dates, today, calories);
  if (!average) return null;
  return `${averageDays(average.days)}: ${formatStat(average.average)} ${unit}`;
}

/** "Fri, Nov 20". */
function shortDay(date: string): string {
  return localDate(date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** "This week" when it ends today (the phone's day), else its end. */
export function weekTitle(endDate: string, today: string): string {
  return endDate === today ? "This week" : `7 days to ${shortDay(endDate)}`;
}

export interface WeekHead {
  title: string;
  detail: string | undefined;
  spoken: string;
}

/** The card's row: "1,850 cal a day", "Average of 5 days". */
export function weekHead(
  calories: number[],
  dates: string[],
  today: string,
): WeekHead {
  const end = dates[dates.length - 1];
  const endsToday = end === today;
  const average = averageOf(calories, dates, today);
  if (!average) {
    const title = endsToday
      ? "Nothing logged before today"
      : "Nothing logged these seven days";
    const detail = endsToday ? undefined : weekTitle(end, today);
    return {
      title,
      detail,
      spoken: [title, detail].filter(Boolean).join(". "),
    };
  }
  const amount = formatStat(average.average);
  const detail = `${averageDays(average.days)}${endsToday ? "" : ` to ${shortDay(end)}`}`;
  return {
    title: `${amount} cal a day`,
    detail,
    spoken: `${amount} calories a day. ${detail}`,
  };
}

/**
 * A bar a day. A week has the days' names under it, a longer stretch dates.
 * `calories` as in `averageOf`.
 */
export function dayPoints(
  values: number[],
  dates: string[],
  today: string,
  calories = values,
): ChartPoint[] {
  const week = values.length <= 7;
  return values.map((value, i) => {
    const day = localDate(dates[i]);
    const say = (options: Intl.DateTimeFormatOptions) =>
      dates[i] === today ? "Today" : day.toLocaleDateString("en-US", options);
    return {
      label: say(
        week ? { weekday: "short" } : { month: "short", day: "numeric" },
      ),
      spoken: say(
        week ? { weekday: "long" } : { month: "long", day: "numeric" },
      ),
      value: value > 0 || calories[i] > 0 ? value : null,
    };
  });
}
