import type {
  LayoutFigure,
  LayoutPanelBlock,
  LayoutPiece,
} from "@shared/schemas/coach-blocks";
import { civilDateString } from "../lib/civil-date";
import type {
  LayoutRequest,
  LayoutRequestItem,
  LayoutRequestPiece,
} from "./day-progress-request";
import { readIntakeWindow } from "./intake-window";
import type { IntakeDay, IntakeWindow } from "./intake-window";
import { FULL_DAY_MEALS, inRange, proteinMet } from "./weekly-report/facts";

/**
 * The Coach's layout panel (roadmap C5): the model names pieces and figures,
 * and every number and date is filled here from one intake read, or the
 * piece is dropped. Spec: docs/superpowers/specs/2026-12-06-coach-layout-block-design.md.
 */

type SinglePiece = Extract<
  LayoutPiece,
  { piece: "headline" | "ring" | "trend" | "note" }
>;
type StatRowPiece = Extract<LayoutPiece, { piece: "stat_row" }>;
type StatItem = StatRowPiece["items"][number];
type FigureValue = SinglePiece["value"];
type ValueKind = FigureValue["kind"];
type Window = LayoutRequest["window"];

const MAX_PIECES = 6;
const MAX_STAT_ITEMS = 3;
const TITLE_MAX = 40;
const LABEL_MAX = 30;

export const WINDOW_DAYS: Record<Window, number> = {
  today: 1,
  "7d": 7,
  "14d": 14,
  "28d": 28,
};
const DEFAULT_TITLES: Record<Window, string> = {
  today: "Today",
  "7d": "Your week",
  "14d": "Last 2 weeks",
  "28d": "Last 4 weeks",
};

/** The kinds each single piece draws. */
const PIECE_KINDS = new Map<string, readonly ValueKind[]>([
  ["headline", ["count", "scalar"]],
  ["ring", ["ratio"]],
  ["trend", ["series"]],
  ["note", ["days"]],
]);
const STAT_KINDS: readonly ValueKind[] = ["scalar", "count", "ratio"];
/** The `today` window has no series or day names: today is the whole window. */
const TODAY_KINDS: readonly ValueKind[] = ["scalar", "count", "ratio"];
/** Under the low-intake guard only figures with no intake numbers stay. */
const GUARDED_FIGURES: readonly LayoutFigure[] = ["days_logged", "missed_days"];

type Macro = "calories" | "protein" | "carbs" | "fat";
const UNIT: Record<Macro, "kcal" | "g"> = {
  calories: "kcal",
  protein: "g",
  carbs: "g",
  fat: "g",
};

interface FillContext {
  /** Every day of the window, oldest first. */
  days: IntakeDay[];
  /** The days that are over: all but today, unless today is the window. */
  complete: IntakeDay[];
  goals: IntakeWindow["goals"];
}

interface FigureDef {
  kind: ValueKind;
  label: string;
  fill: (ctx: FillContext) => FigureValue | null;
}

/** Mean over logged complete days, whole numbers; null with none. */
function average(complete: IntakeDay[], macro: Macro): number | null {
  const logged = complete.filter((d) => d.meals > 0);
  if (logged.length === 0) return null;
  return Math.round(
    logged.reduce((sum, d) => sum + d[macro], 0) / logged.length,
  );
}

const finishedDays = (days: IntakeDay[], today: string) =>
  days.filter((d) => d.date !== today);

/** The averages a card over these same days shows, for the Coach to quote. A
 * card for today alone is the exception: it counts today. */
export function cardAverages(
  days: IntakeDay[],
  today: string,
): Record<Macro, number | null> {
  const finished = finishedDays(days, today);
  return {
    calories: average(finished, "calories"),
    protein: average(finished, "protein"),
    carbs: average(finished, "carbs"),
    fat: average(finished, "fat"),
  };
}

function avgFigure(macro: Macro, label: string): FigureDef {
  return {
    kind: "scalar",
    label,
    fill: (ctx) => {
      const value = average(ctx.complete, macro);
      return value === null
        ? null
        : { kind: "scalar", value, unit: UNIT[macro] };
    },
  };
}

function vsGoalFigure(macro: Macro, label: string): FigureDef {
  return {
    kind: "ratio",
    label,
    fill: (ctx) => {
      const goal = ctx.goals[macro];
      const value = average(ctx.complete, macro);
      if (goal === null || value === null) return null;
      return { kind: "ratio", value, goal, unit: UNIT[macro] };
    },
  };
}

function byDayFigure(macro: Macro, label: string): FigureDef {
  return {
    kind: "series",
    label,
    fill: (ctx) => {
      const points = ctx.days.map((d) => (d.meals > 0 ? d[macro] : null));
      if (points.every((p) => p === null)) return null;
      return { kind: "series", startDate: ctx.days[0].date, points };
    },
  };
}

/** Complete days meeting the goal, by the weekly report's rules. */
function daysMetFigure(
  macro: "calories" | "protein",
  met: (value: number | null, goal: number | null) => boolean | null,
  label: string,
): FigureDef {
  return {
    kind: "count",
    label,
    fill: (ctx) => {
      const goal = ctx.goals[macro];
      const of = ctx.complete.length;
      if (goal === null || of === 0) return null;
      const value = ctx.complete.filter(
        (d) => met(d.meals > 0 ? d[macro] : null, goal) === true,
      ).length;
      return { kind: "count", value, of };
    },
  };
}

/**
 * Owner ruling: the full complete day closest to the calorie goal that met
 * protein; if none met protein, the closest; a tie goes to the later day.
 */
function bestDay(ctx: FillContext): FigureValue | null {
  const goal = ctx.goals.calories;
  if (goal === null) return null;
  const full = ctx.complete.filter((d) => d.meals >= FULL_DAY_MEALS);
  const met = full.filter(
    (d) => proteinMet(d.protein, ctx.goals.protein) === true,
  );
  const pool = met.length > 0 ? met : full;
  let best: IntakeDay | null = null;
  for (const d of pool) {
    // Oldest first, so `<=` hands a tie to the later day.
    if (
      best === null ||
      Math.abs(d.calories - goal) <= Math.abs(best.calories - goal)
    ) {
      best = d;
    }
  }
  return best === null
    ? null
    : {
        kind: "days",
        dates: [best.date],
        // No protein goal: there is nothing to have met, so no basis.
        ...(ctx.goals.protein === null
          ? {}
          : {
              basis:
                met.length > 0
                  ? ("protein_met" as const)
                  : ("calories" as const),
            }),
      };
}

const CATALOGUE = {
  days_logged: {
    kind: "count",
    label: "Days logged",
    // Today in progress joins the "of" only once something is logged today.
    fill: (ctx) => ({
      kind: "count",
      value: ctx.days.filter((d) => d.meals > 0).length,
      of: ctx.days.filter((d) => d.meals > 0 || ctx.complete.includes(d))
        .length,
    }),
  },
  calories_avg: avgFigure("calories", "Average calories"),
  protein_avg: avgFigure("protein", "Average protein"),
  carbs_avg: avgFigure("carbs", "Average carbs"),
  fat_avg: avgFigure("fat", "Average fat"),
  calories_vs_goal: vsGoalFigure("calories", "Calories"),
  protein_vs_goal: vsGoalFigure("protein", "Protein"),
  carbs_vs_goal: vsGoalFigure("carbs", "Carbs"),
  fat_vs_goal: vsGoalFigure("fat", "Fat"),
  protein_days_met: daysMetFigure("protein", proteinMet, "Protein goal met"),
  calorie_days_met: daysMetFigure("calories", inRange, "Calorie goal met"),
  calories_by_day: byDayFigure("calories", "Calories by day"),
  protein_by_day: byDayFigure("protein", "Protein by day"),
  carbs_by_day: byDayFigure("carbs", "Carbs by day"),
  fat_by_day: byDayFigure("fat", "Fat by day"),
  missed_days: {
    kind: "days",
    label: "Not logged",
    fill: (ctx) => {
      const dates = ctx.complete
        .filter((d) => d.meals === 0)
        .map((d) => d.date);
      return dates.length > 0 ? { kind: "days", dates } : null;
    },
  },
  best_day: { kind: "days", label: "Best day", fill: bestDay },
} satisfies Record<LayoutFigure, FigureDef>;

function isFigure(name: string | undefined): name is LayoutFigure {
  return name !== undefined && Object.hasOwn(CATALOGUE, name);
}

/** Model text only when it is short enough and has no digit. */
function modelText(text: string | undefined, max: number): string | null {
  // Whitespace runs (newlines included) become one space; any other control
  // character rejects the text.
  const t = text?.replace(/\s+/g, " ").trim() ?? "";
  return t.length > 0 && t.length <= max && !/\d/.test(t) && !/\p{Cc}/u.test(t)
    ? t
    : null;
}

interface Filled {
  figure: LayoutFigure;
  label: string;
  value: FigureValue;
}

interface Filler {
  ctx: FillContext;
  window: Window;
  sensitive: boolean;
}

function fillFigure(
  f: Filler,
  name: string | undefined,
  label: string | undefined,
  kinds: readonly ValueKind[],
): Filled | null {
  if (!isFigure(name)) return null;
  const def: FigureDef = CATALOGUE[name];
  if (!kinds.includes(def.kind)) return null;
  if (f.window === "today" && !TODAY_KINDS.includes(def.kind)) return null;
  if (f.sensitive && !GUARDED_FIGURES.includes(name)) return null;
  const value = def.fill(f.ctx);
  if (value === null) return null;
  return {
    figure: name,
    label: modelText(label, LABEL_MAX) ?? def.label,
    value,
  };
}

/** A top-level piece or a pair half; a half with no piece name is dropped. */
function single(f: Filler, req: LayoutRequestItem): SinglePiece | null {
  const kinds =
    req.piece === undefined ? undefined : PIECE_KINDS.get(req.piece);
  if (kinds === undefined) return null;
  const filled = fillFigure(f, req.figure, req.label, kinds);
  if (filled === null) return null;
  // PIECE_KINDS holds exactly the single piece names.
  const piece = req.piece as SinglePiece["piece"];
  return { piece, ...filled };
}

function statRow(f: Filler, req: LayoutRequestPiece): LayoutPiece | null {
  const asked: LayoutRequestItem[] =
    req.items ?? (req.figures ?? []).map((figure) => ({ figure }));
  const items: StatItem[] = [];
  for (const a of asked) {
    const filled = fillFigure(f, a.figure, a.label, STAT_KINDS);
    // fillFigure kept only scalar, count and ratio values.
    if (filled !== null) items.push(filled as StatItem);
    if (items.length === MAX_STAT_ITEMS) break;
  }
  if (items.length >= 2) return { piece: "stat_row", items };
  const [only] = items;
  if (only === undefined || only.value.kind === "ratio") return null;
  return { piece: "headline", ...only };
}

function pair(f: Filler, req: LayoutRequestPiece): LayoutPiece | null {
  // More than two halves is not a pair (dropped whole); fewer, after the
  // reader dropped an unreadable one, still fill what is there.
  const asked = req.items ?? [];
  if (asked.length > 2) return null;
  const halves = asked
    .map((item) => single(f, item))
    .filter((p): p is SinglePiece => p !== null);
  if (halves.length === 2) return { piece: "pair", items: halves };
  return halves[0] ?? null;
}

function fillPiece(f: Filler, req: LayoutRequestPiece): LayoutPiece | null {
  if (req.piece === "stat_row") return statRow(f, req);
  if (req.piece === "pair") return pair(f, req);
  return single(f, req);
}

function fillerFor(window: Window, data: IntakeWindow, today: string): Filler {
  const complete =
    window === "today" ? data.days : finishedDays(data.days, today);
  return {
    ctx: { days: data.days, complete, goals: data.goals },
    window,
    sensitive: data.sensitive,
  };
}

/**
 * One figure from a window read, with its own label, for a composed card.
 * The panel's rules hold, the low-intake guard's among them: null is a figure
 * that can't, or mustn't, be shown.
 */
export function readFigure(
  figure: LayoutFigure,
  window: Window,
  data: IntakeWindow,
  today: string,
): { label: string; value: FigureValue } | null {
  const { kind } = CATALOGUE[figure];
  const filled = fillFigure(fillerFor(window, data, today), figure, undefined, [
    kind,
  ]);
  return filled && { label: filled.label, value: filled.value };
}

/** Pure: fills the request from one window read; null when no piece is left. */
export function fillLayout(
  req: LayoutRequest,
  data: IntakeWindow,
  today: string,
): LayoutPanelBlock | null {
  const f = fillerFor(req.window, data, today);

  const pieces: LayoutPiece[] = [];
  for (const asked of req.pieces) {
    const piece = fillPiece(f, asked);
    if (piece !== null) pieces.push(piece);
    if (pieces.length === MAX_PIECES) break;
  }
  if (pieces.length === 0) return null;

  return {
    type: "layout_panel",
    title: modelText(req.title, TITLE_MAX) ?? DEFAULT_TITLES[req.window],
    window: req.window,
    endDate: today,
    pieces,
  };
}

/** Reads the window (count: today 1, 7d 7, 14d 14, 28d 28) ending today in tz, then fillLayout. */
export async function buildLayoutPanelBlock(
  req: LayoutRequest,
  ctx: { userId: string; tz: string },
): Promise<LayoutPanelBlock | null> {
  const today = civilDateString(new Date(), ctx.tz);
  const data = await readIntakeWindow(
    ctx.userId,
    ctx.tz,
    today,
    WINDOW_DAYS[req.window],
  );
  return fillLayout(req, data, today);
}
