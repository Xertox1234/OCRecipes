import type {
  WeeklyFacts,
  WeeklyRecipe,
  WeeklyReport,
  WeeklyTrendPoint,
} from "@shared/schemas/coach-weekly-report";
import type { FeatureTipTarget } from "@shared/constants/feature-tips";

/**
 * Pure view-model helpers for the Coach weekly report screens. Dates here are
 * civil `yyyy-mm-dd` strings: they are read with Date.UTC as a calendar only,
 * never converted through a timezone.
 */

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
const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

function parts(date: string) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return {
    month: MONTHS[m - 1],
    day: d,
    weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay(),
  };
}

/** "Nov 1–7", or "Nov 29–Dec 5" across a month boundary. */
export function formatWeekRange(weekStart: string, weekEnd: string): string {
  const a = parts(weekStart);
  const b = parts(weekEnd);
  return a.month === b.month
    ? `${a.month} ${a.day}–${b.day}`
    : `${a.month} ${a.day}–${b.month} ${b.day}`;
}

export type ChartNutrient = "protein" | "calories" | "carbs";

export interface ChartBar {
  label: string;
  value: number | null;
  met: boolean;
}

const MET_KEY = {
  protein: "proteinMet",
  calories: "caloriesMet",
  carbs: "carbsMet",
} as const;

/** One bar per day, Sunday first; null when the chart must not show. */
export function chartSeries(
  facts: WeeklyFacts,
  nutrient: ChartNutrient,
): ChartBar[] | null {
  if (facts.goals[nutrient] === null) return null;
  if (nutrient === "calories" && facts.lowCalorieGuard) return null;
  return facts.days.map((d) => ({
    label: WEEKDAY_LETTERS[parts(d.date).weekday],
    value: d[nutrient],
    met: d[MET_KEY[nutrient]] === true,
  }));
}

/**
 * A data bar's look. The bar's height is the data, so every bar's visible
 * edge reaches the 3:1 non-text contrast on the card (backgroundTertiary
 * fills were about 1.4:1). The highlighted bar (goal met, this week, a day
 * with a log) is filled with the accent; the rest are hollow outlines, so the
 * two differ by shape and not by hue alone (a grey fill beside the accent was
 * only 1.1:1 apart in luminance).
 */
export function dataBarStyle(
  theme: { control: string; textSecondary: string },
  highlighted: boolean,
): { backgroundColor: string; borderColor: string; borderWidth: number } {
  return highlighted
    ? {
        backgroundColor: theme.control,
        borderColor: theme.control,
        borderWidth: 0,
      }
    : {
        backgroundColor: "transparent",
        borderColor: theme.textSecondary,
        borderWidth: 1.5,
      };
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The goal chart's spoken label: each day's value and whether it met the goal. */
export function goalChartLabel(
  nutrientLabel: string,
  goal: number,
  unit: string,
  bars: ChartBar[],
): string {
  const days = bars.map((b, i) => {
    if (b.value === null) return `${DAY_NAMES[i]} nothing logged`;
    return `${DAY_NAMES[i]} ${Math.round(b.value)} ${unit}, ${b.met ? "goal met" : "goal not met"}`;
  });
  return `${nutrientLabel} by day, goal ${Math.round(goal)} ${unit}. ${days.join("; ")}.`;
}

const NUTRIENT_ORDER: ChartNutrient[] = ["protein", "calories", "carbs"];

export function availableNutrients(facts: WeeklyFacts): ChartNutrient[] {
  return NUTRIENT_ORDER.filter((n) => chartSeries(facts, n) !== null);
}

export type TrendMetric = "proteinDays" | "daysActive" | "recipes";

export interface TrendPoint {
  weekStart: string;
  label: string;
  value: number | null;
}

/** Oldest first; the label names the month on the first bar and when it changes. */
export function trendSeries(
  trends: WeeklyTrendPoint[],
  metric: TrendMetric,
): TrendPoint[] {
  let lastMonth: string | null = null;
  return trends.map((t) => {
    const p = parts(t.weekStart);
    const label = p.month === lastMonth ? `${p.day}` : `${p.month} ${p.day}`;
    lastMonth = p.month;
    const value =
      metric === "proteinDays"
        ? t.proteinDaysMet
        : metric === "daysActive"
          ? t.daysActive
          : t.recipesAdded;
    return { weekStart: t.weekStart, label, value };
  });
}

export function shouldPlayCelebration(report: WeeklyReport): boolean {
  return report.facts.celebrate && report.celebrationShownAt === null;
}

const HOW_LABEL: Record<WeeklyRecipe["how"], string> = {
  saved: "Saved",
  favourited: "Favourited",
  imported: "Imported",
};

/** "Saved · logged twice". Logged, never "cooked": a log is all we know. */
export function recipeCaption(r: WeeklyRecipe): string {
  const logged =
    r.timesLogged === 0
      ? "not logged yet"
      : r.timesLogged === 1
        ? "logged once"
        : r.timesLogged === 2
          ? "logged twice"
          : `logged ${r.timesLogged} times`;
  return `${HOW_LABEL[r.how]} · ${logged}`;
}

/** Tomorrow on the device's own calendar, as `yyyy-mm-dd` (never toISOString). */
export function tomorrowLocalDate(now: Date): string {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const mm = String(t.getMonth() + 1).padStart(2, "0");
  const dd = String(t.getDate()).padStart(2, "0");
  return `${t.getFullYear()}-${mm}-${dd}`;
}

/** First message when the user asks Coach about a report's week. */
export function weekChatMessage(weekStart: string, weekEnd: string): string {
  return `Can we talk about my week of ${formatWeekRange(weekStart, weekEnd)}?`;
}

/**
 * Where a tip's action goes, spelled from the root so it works from any
 * stack (a bare navigate can't descend into another tab's stack).
 */
export function featureTipRoute(
  target: FeatureTipTarget,
): [string, Record<string, unknown> | undefined] {
  switch (target) {
    case "scanBarcode":
      return ["Scan", undefined];
    case "scanPhoto":
      return ["Scan", { intent: "log" }];
    case "importRecipe":
      return [
        "Main",
        { screen: "MealPlanTab", params: { screen: "RecipeImport" } },
      ];
    case "mealPlan":
      return [
        "Main",
        { screen: "MealPlanTab", params: { screen: "MealPlanHome" } },
      ];
    case "pantry":
      return ["Main", { screen: "ProfileTab", params: { screen: "Pantry" } }];
    case "cookbooks":
      return [
        "Main",
        { screen: "ProfileTab", params: { screen: "CookbookList" } },
      ];
    case "voiceRecipe":
      return ["RecipeChat", {}];
  }
}

/**
 * The profile's "Your week" card: while the newest report is unseen, or
 * until a week after its Saturday (local calendar).
 */
export function shouldShowYourWeek(
  newest: { weekEnd: string; seen: boolean } | undefined,
  now: Date,
): boolean {
  if (!newest) return false;
  if (!newest.seen) return true;
  const [y, m, d] = newest.weekEnd.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const hideAt = new Date(y, m - 1, d + 8); // local midnight, 7 days after Saturday ends
  return now < hideAt;
}

/**
 * Which report the in-app popup should show, if any. A push received while
 * the app is open comes first (its push already claimed delivery); otherwise
 * the pending report no push will announce. Each report shows at most once.
 */
export function shouldShowPopup(input: {
  pending: { id: number } | null;
  foregroundPush: { reportId: number } | null;
  alreadyShownIds: Set<number>;
}): number | null {
  const push = input.foregroundPush?.reportId;
  if (push !== undefined) return input.alreadyShownIds.has(push) ? null : push;
  const pending = input.pending?.id;
  if (pending === undefined || input.alreadyShownIds.has(pending)) return null;
  return pending;
}

/** True when the "Your week" strip has any bar above zero. An all-zero week
 *  drew seven flat dashes that read as a broken divider, so the card leaves
 *  the strip out instead. */
export function sparkHasData(values: readonly { v: number }[]): boolean {
  return values.some((x) => x.v > 0);
}
