// server/services/day-progress-request.ts
/**
 * The model's request for a day progress card (Coach roadmap T3): it names
 * the day, never the numbers. Kept apart from day-progress.ts, which reads
 * storage, so the block parser (coach-blocks.ts) stays storage-free.
 */
import { z } from "zod";

export type DayProgressDay = "today" | "yesterday";

// Not strict: a key the model added (a title, made-up numbers) is dropped,
// not a reason to lose the card.
const dayProgressRequestSchema = z.object({
  type: z.literal("day_progress"),
  day: z.enum(["today", "yesterday"]),
});

/** The day a model-authored day_progress block asks for, if it is one. */
export function readDayProgressRequest(
  raw: unknown,
): DayProgressDay | undefined {
  const parsed = dayProgressRequestSchema.safeParse(raw);
  return parsed.success ? parsed.data.day : undefined;
}

// Coach roadmap T3, the week card: the request names nothing (always the last
// seven days ending today). Not strict, like the day's.
const weekProgressRequestSchema = z.object({
  type: z.literal("week_progress"),
});

/** Whether a model-authored block asks for the week progress card. */
export function isWeekProgressRequest(raw: unknown): boolean {
  return weekProgressRequestSchema.safeParse(raw).success;
}

// Coach v2 Phase 4, the week plan card: the request names nothing (always the
// seven days from today). Not strict, like the rest.
const weekPlanRequestSchema = z.object({ type: z.literal("week_plan") });

/** Whether a model-authored block asks for the week plan card. */
export function isWeekPlanRequest(raw: unknown): boolean {
  return weekPlanRequestSchema.safeParse(raw).success;
}

// Coach v2 Phase 4, the grocery list card: the request names a list by the id
// get_grocery_lists gave, or none for the newest. A bad id refuses the card,
// since the newest list would be the wrong one. Not strict, like the rest.
const groceryListRequestSchema = z.object({
  type: z.literal("grocery_list"),
  listId: z.number().int().positive().max(2147483647).nullish(),
});

export interface GroceryListRequest {
  /** Absent: the newest list. */
  listId?: number;
}

/** The list a model-authored grocery_list block asks for, if it is one. */
export function readGroceryListRequest(
  raw: unknown,
): GroceryListRequest | undefined {
  const parsed = groceryListRequestSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { listId } = parsed.data;
  return listId == null ? {} : { listId };
}

// Coach v2 Phase 4, the card for the user's own recipe: the request names it by
// the id get_my_recipes gave, never its figures. Not strict, like the rest.
const myRecipeRequestSchema = z.object({
  type: z.literal("my_recipe"),
  recipeId: z.number().int().positive().max(2147483647),
});

/** The recipe a model-authored my_recipe block names, if it is one. */
export function readMyRecipeRequest(raw: unknown): number | undefined {
  const parsed = myRecipeRequestSchema.safeParse(raw);
  return parsed.success ? parsed.data.recipeId : undefined;
}

// Coach roadmap T4, the compare card: the request names two scans by the
// ids get_recent_scans gave, never their numbers. Not strict, like the rest.
// A scan id is a 32-bit serial: a bigger number is no scan, and would only
// make the read fail.
const scanId = z.number().int().positive().max(2147483647);
const labelCompareRequestSchema = z.object({
  type: z.literal("label_compare"),
  scanIds: z
    .tuple([scanId, scanId])
    .refine(([a, b]) => a !== b, "two different scans"),
});

/** The two scan ids a model-authored label_compare block names, if it is one. */
export function readLabelCompareRequest(
  raw: unknown,
): [number, number] | undefined {
  const parsed = labelCompareRequestSchema.safeParse(raw);
  return parsed.success ? parsed.data.scanIds : undefined;
}

// Coach roadmap C5, the layout panel: the request names a window and pieces
// built from figure names, never numbers. Not strict, like the rest. Pieces are
// shape-checked loosely, one at a time: a malformed piece or nested item is
// dropped, and the names are judged where the panel is built, so one bad piece
// never loses the request.
/** A pair half or stat_row item; stat_row items are written as bare `{figure, label}`. */
export interface LayoutRequestItem {
  piece?: string;
  figure?: string;
  label?: string;
}
export interface LayoutRequestPiece {
  piece: string;
  figure?: string;
  figures?: string[];
  label?: string;
  items?: LayoutRequestItem[];
}
export interface LayoutRequest {
  title?: string;
  window: "today" | "7d" | "14d" | "28d";
  pieces: LayoutRequestPiece[];
}

// Model text that isn't a string (null, a number) is treated as missing, so
// the default stands and the request is kept.
const optionalText = z.string().optional().catch(undefined);
const layoutRequestItemSchema = z.object({
  piece: z.string().optional(),
  figure: z.string().optional(),
  label: optionalText,
});
const layoutRequestPieceSchema = z.object({
  piece: z.string(),
  figure: z.string().optional(),
  figures: z.array(z.string()).optional(),
  label: optionalText,
  items: z.array(z.unknown()).optional(),
});
const layoutRequestSchema = z.object({
  type: z.literal("layout"),
  title: optionalText,
  window: z.enum(["today", "7d", "14d", "28d"]),
  pieces: z.array(z.unknown()),
});

/** The elements of `raw` that pass `schema`; the rest are dropped. */
function keepValid<T>(raw: unknown[], schema: z.ZodType<T>): T[] {
  return raw.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The layout a model-authored `layout` block asks for, if it is one. */
export function readLayoutRequest(raw: unknown): LayoutRequest | undefined {
  const parsed = layoutRequestSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { title, window } = parsed.data;
  const pieces: LayoutRequestPiece[] = keepValid(
    parsed.data.pieces,
    layoutRequestPieceSchema,
  ).map(({ items, ...rest }) => ({
    ...rest,
    ...(items !== undefined && {
      items: keepValid(items, layoutRequestItemSchema),
    }),
  }));
  if (pieces.length === 0) return undefined;
  return { ...(title !== undefined && { title }), window, pieces };
}

// Coach roadmap A3, the weekly report card: the request names one report by
// the id get_weekly_reports gave, never its numbers. Not strict, like the
// rest. A report id is a 32-bit serial too.
const weeklyReportRequestSchema = z.object({
  type: z.literal("weekly_report"),
  reportId: z.number().int().positive().max(2147483647),
});

/** The report a model-authored weekly_report block names, if it is one. */
export function readWeeklyReportRequest(raw: unknown): number | undefined {
  const parsed = weeklyReportRequestSchema.safeParse(raw);
  return parsed.success ? parsed.data.reportId : undefined;
}
