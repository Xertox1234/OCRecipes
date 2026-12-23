/** Pure logic for the kit's display parts (Stat, Ring, MacroBar). */

/** A number for display: grouped thousands, `decimals` places, "–" if missing. */
export function formatStat(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "–";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export interface RingState {
  /** 0..1, capped at a full ring. */
  fraction: number;
  remaining: number;
  over: boolean;
}

export function ringState(value: number, goal: number): RingState {
  if (!(goal > 0)) return { fraction: 0, remaining: 0, over: false };
  const v = Number.isFinite(value) ? Math.max(value, 0) : 0;
  return {
    fraction: Math.min(v / goal, 1),
    remaining: Math.max(goal - v, 0),
    over: v > goal,
  };
}

export type MacroKey = "protein" | "carbs" | "fat";

export interface Macros {
  protein: number;
  carbs: number;
  fat: number;
}

export interface MacroSegment {
  key: MacroKey;
  grams: number;
  kcal: number;
  /** Share of the bar, by calories. */
  fraction: number;
}

const KCAL_PER_GRAM: Record<MacroKey, number> = {
  protein: 4,
  carbs: 4,
  fat: 9,
};
const ORDER: MacroKey[] = ["protein", "carbs", "fat"];

function grams(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Protein, carbs, fat as bar segments sized by calories. */
export function macroSegments(m: Macros): MacroSegment[] {
  const parts = ORDER.map((key) => {
    const g = grams(m[key]);
    return { key, grams: g, kcal: g * KCAL_PER_GRAM[key] };
  });
  const total = parts.reduce((a, p) => a + p.kcal, 0);
  return parts.map((p) => ({
    ...p,
    fraction: total > 0 ? p.kcal / total : 0,
  }));
}

/** Screen reader text for a set of macros. */
export function macroSummary(m: Macros): string {
  const names: Record<MacroKey, string> = {
    protein: "Protein",
    carbs: "carbs",
    fat: "fat",
  };
  return ORDER.map((k) => `${names[k]} ${Math.round(grams(m[k]))} grams`).join(
    ", ",
  );
}

/** iOS XXXL body text is about 1.35×; the default (Large) is 1. */
const STACK_FONT_SCALE = 1.3;

/**
 * Whether a tick row stacks its tag, name and amount under each other. Side
 * by side, the tag and amount never shrink, so at the accessibility sizes
 * they left the name one letter wide (sim check 2026-11-22).
 */
export function stackCardRow(fontScale: number): boolean {
  return fontScale >= STACK_FONT_SCALE;
}
