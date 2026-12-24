// shared/schemas/coach-blocks.ts
import { composedCardBlockSchema } from "./composed-card";
import { z } from "zod";
import {
  DAY_LOG_CARD_MAX_ROWS,
  dayLogItemSchema,
  dayPlannedMealSchema,
} from "./day-log";
import { mealPlanDaySchema, type MealPlanDay } from "./meal-plan";
import { GROCERY_CARD_MAX_ITEMS } from "../constants/grocery";
import { WEEK_PLAN_CARD_MAX_MEALS, weekPlanMealSchema } from "./week-plan";
import { allergenIdSchema } from "../constants/allergen-schemas";
import { mealTypeSchema } from "../constants/meal-types";
import { writeCardBlockSchema } from "./coach-write-cards";
import { formBlockSchema } from "./coach-form";
import {
  recipeResultsBlockSchema,
  recipeQuestionsBlockSchema,
  recipeOfferBlockSchema,
  recipeAdjustBlockSchema,
} from "./recipe-finder";

// ── Action types for cards ──────────────────────────────────────────

const logFoodActionSchema = z.object({
  type: z.literal("log_food"),
  description: z.string(),
  calories: z.number(),
  protein: z.number(),
  fat: z.number(),
  carbs: z.number(),
  mealType: mealTypeSchema.optional(),
  servings: z.number().optional(),
});

/** Whitelist of screens the AI coach is allowed to navigate to. */
const NAVIGABLE_SCREENS = [
  "NutritionDetail",
  "FeaturedRecipeDetail",
  "QuickLog",
  "DailyNutritionDetail",
  "Scan",
  // No "WeightTracking": weight tracking was retired (#384) and the client
  // has no route for it, so such a card was a dead tap. A stored card that
  // still names it fails validation and is dropped (filterValidBlocks).
  "GoalSetup",
  "RecipeChat",
  "RecipeBrowserModal",
  "GroceryListsModal",
  "PantryModal",
  "CookbookListModal",
  // Cook mode: a recipe's steps one card at a time. The recipe card's Cook
  // button uses it; the Coach's prompt does not describe it yet.
  "CookMode",
] as const;

const navigateActionSchema = z.object({
  type: z.literal("navigate"),
  screen: z.enum(NAVIGABLE_SCREENS),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** Per-screen param schemas for navigate actions requiring specific params. */
// `satisfies` pins the keys to real NAVIGABLE_SCREENS members, so a misspelled
// screen name is a compile error; the Record<string, …> annotation is kept so
// the `screenParamSchemas[val.screen]` lookup still accepts any screen union.
// This file (shared/) cannot import client/navigation's RootStackParamList
// (shared/ never imports from client/), so the per-screen field lists below
// are kept in sync with RootStackParamList BY HAND — no compiler check ties
// them together. Since validateNavigateParams now reassigns val.params to
// the stripped result, a field present on RootStackParamList but missing
// here is silently dropped from every Coach navigate action, with no
// failing test to catch the drift. Keep this file's screens in sync with
// client/navigation/RootStackNavigator.tsx by hand when either changes.
// NutritionDetail's barcode arm (RootStackParamList) also carries three
// optional label-capture companions — `ocrText`, `nutritionImageUri`,
// `frontImageUri`. They are deliberately NOT included below: the Coach
// system prompt (server/services/coach-blocks.ts's BLOCKS_SYSTEM_PROMPT)
// never describes per-screen param shapes to the LLM, and no server tool
// constructs a NutritionDetail navigate action at all — so the LLM has no
// basis to emit them. If it ever did, validateNavigateParams below would
// now silently strip them — an accepted low-risk gap, unlike
// FeaturedRecipeDetail/RecipeChat below, where the equivalent fields are
// instead widened in (kept, not stripped) because real callers rely on them.
// RecipeBrowserModal below is `.strict()` (unknown keys REJECTED, not
// stripped) and must stay field-identical to
// MealPlanStackParamList["RecipeBrowser"], the route CoachChat opens for
// that screen name — a hand-sync miss there fails
// closed (block dropped) instead of silently degrading.
const screenParamSchemas: Record<string, z.ZodType<Record<string, unknown>>> = {
  NutritionDetail: z.object({ barcode: z.string() }),
  // recipeType/type: real, tolerated fields on
  // RootStackParamList["FeaturedRecipeDetail"] — widened here so the
  // stripping fix in validateNavigateParams doesn't delete them.
  // `.catch(undefined)`: an out-of-vocabulary value (e.g. a retired "catalog"
  // or "spoonacular" an LLM still emits) must degrade to
  // "field absent", not fail the whole action/block — a typed field is
  // stricter than an unlisted one, which safeParse always tolerated.
  FeaturedRecipeDetail: z.object({
    recipeId: z.number(),
    recipeType: z.enum(["community", "mealPlan"]).optional().catch(undefined),
    type: z.enum(["community", "mealPlan"]).optional().catch(undefined),
  }),
  // RootStackParamList["CookMode"]: the recipe id is required (a cook screen
  // with no recipe is a dead tap, so the block is dropped instead).
  CookMode: z.object({
    recipeId: z.number(),
    recipeType: z.enum(["community", "mealPlan"]).optional().catch(undefined),
  }),
  // initialMessage/remixSourceRecipeId/remixSourceRecipeTitle: real,
  // tolerated fields on RootStackParamList["RecipeChat"] — widened here so
  // the stripping fix in validateNavigateParams doesn't delete them.
  // conversationId is optional (not required) to match
  // RootStackParamList["RecipeChat"] exactly — a remix/prefill chat
  // (the scenario initialMessage/remixSourceRecipeId exist for) starts
  // with no conversationId yet; requiring it would fail that case wholesale.
  RecipeChat: z.object({
    conversationId: z.number().optional().catch(undefined),
    initialMessage: z.string().optional().catch(undefined),
    remixSourceRecipeId: z.number().optional().catch(undefined),
    remixSourceRecipeTitle: z.string().optional().catch(undefined),
  }),
  // `verifyBarcode` is deliberately NOT listed, so it is stripped: ScanScreen
  // forwards it into FrontLabelConfirm and LabelAnalysis's verification
  // submit, and a Coach-chosen barcode would credit the user's label photo to
  // a product the model picked. Deep links drop it too (client/navigation/
  // linking.ts), so it only comes from in-app navigation: NutritionDetail's
  // CTAs set it, and LabelAnalysis's front-label CTA and FrontLabelConfirm's
  // Retake forward that same barcode.
  Scan: z.object({
    mode: z.enum(["label", "front-label"]).optional().catch(undefined),
    returnAfterLog: z.boolean().optional().catch(undefined),
  }),
  // `.strict()` — unlike the entries above (which STRIP unknown keys), an
  // unknown or misspelled field here is REJECTED. This screen's whole defect
  // class was a param nothing read: `date` was declared on RootStackParamList
  // while the screen read `plannedDate`, so a stray `date` silently opened the
  // browser in browse-only mode. Rejecting surfaces that at the boundary;
  // filterValidBlocks (client/components/coach/coach-chat-utils.ts:47-54)
  // drops the containing block. For an action_card that costs exactly one
  // card. For a suggestion_list it costs the WHOLE list: items is a
  // z.array, and z.array fails wholesale if any one element fails, so one
  // suggestion with a bad RecipeBrowserModal param takes every sibling
  // suggestion in that list down with it — not just the offending item.
  // All four fields are optional, so a param-less navigate still validates.
  RecipeBrowserModal: z
    .object({
      mealType: z.string().optional(),
      plannedDate: z.string().optional(),
      searchQuery: z.string().optional(),
      planDays: z.array(mealPlanDaySchema).optional(),
    })
    .strict(),
} satisfies Partial<Record<(typeof NAVIGABLE_SCREENS)[number], z.ZodType>>;

const GOAL_TYPES = ["calories", "protein", "carbs", "fat", "weight"] as const;

const setGoalActionSchema = z.object({
  type: z.literal("set_goal"),
  goalType: z.enum(GOAL_TYPES),
  value: z.number().optional(),
});

const addMealPlanActionSchema = z.object({
  type: z.literal("add_meal_plan"),
  plan: z.array(mealPlanDaySchema),
});

const addGroceryListActionSchema = z.object({
  type: z.literal("add_grocery_list"),
  listName: z.string().optional(),
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string().nullable().optional(),
      unit: z.string().nullable().optional(),
    }),
  ),
});

/**
 * Offer to add an allergy the user named in chat to their dietary profile.
 * Only the nine allergens the profile editor can hold; the editor asks for
 * the severity — the coach never guesses it.
 */
const addAllergyActionSchema = z.object({
  type: z.literal("add_allergy"),
  allergen: allergenIdSchema,
});

/**
 * Start a barcode scan in this chat, as the "+" menu does. Not a `navigate`
 * screen: the scanner answers a chat turn that is already waiting for it, so
 * the chat has to start that turn. Offered only to an app that says it has
 * the button ("scan_button"); an older build drops the card.
 */
const openScannerActionSchema = z.object({
  type: z.literal("open_scanner"),
});

const blockActionSchema = z
  .discriminatedUnion("type", [
    logFoodActionSchema,
    navigateActionSchema,
    setGoalActionSchema,
    addMealPlanActionSchema,
    addGroceryListActionSchema,
    addAllergyActionSchema,
    openScannerActionSchema,
  ])
  .superRefine((val, ctx) => {
    if (val.type === "navigate") {
      validateNavigateParams(val, ctx);
    }
  });

// ── Block schemas ───────────────────────────────────────────────────

export const actionCardSchema = z.object({
  type: z.literal("action_card"),
  title: z.string(),
  subtitle: z.string(),
  action: blockActionSchema,
  actionLabel: z.string(),
});

/** Validate navigate action screen params (shared between action card and suggestion list). */
function validateNavigateParams(
  val: { screen: string; params?: Record<string, unknown> },
  ctx: z.RefinementCtx,
): void {
  const schema = screenParamSchemas[val.screen];
  if (schema) {
    // Validate `{}` when params are absent rather than erroring up front:
    // screens whose fields are ALL optional (RecipeBrowserModal) legitimately
    // take no params, while screens with a required field (NutritionDetail's
    // `barcode`) still fail here — via their own field-level issue.
    const result = schema.safeParse(val.params ?? {});
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          ...issue,
          path: ["params", ...issue.path],
        });
      }
      return;
    }
    // Reassign to the parsed/stripped result — schema.safeParse() alone only
    // reports success, it does not mutate val.params. Without this, a key
    // not present in the per-screen schema (e.g. an illegal `itemId`
    // alongside `barcode` for NutritionDetail) survives validation and
    // reaches navigation.navigate unstripped.
    //
    // Skip the reassignment when params were absent to begin with: turning
    // an omitted `params` into an empty object `{}` is a value the caller
    // never produced, and would flip navigation.navigate("Screen", undefined)
    // (paramless — legal per RootStackParamList's `| undefined` arm) into
    // navigation.navigate("Screen", {}) for every all-optional schema, e.g.
    // RecipeBrowserModal — breaking CoachChat.branches.test.tsx's pinned
    // paramless-navigate assertion.
    if (val.params !== undefined) {
      val.params = result.data;
    }
  }
}

const navigateActionWithParamValidation = navigateActionSchema.superRefine(
  validateNavigateParams,
);

export const suggestionListSchema = z.object({
  type: z.literal("suggestion_list"),
  items: z.array(
    z.object({
      title: z.string(),
      subtitle: z.string(),
      action: z.union([navigateActionWithParamValidation, z.null()]).nullable(),
    }),
  ),
});

/**
 * Chart kinds added by Coach roadmap T4. The server offers them, and keeps
 * them, only for an app that says it draws them ("more_charts"); an older
 * build drops a block it cannot parse, so the reply would name a chart that
 * never shows.
 */
export const MORE_CHART_TYPES = ["ring", "sparkline", "heatmap"] as const;

export const inlineChartSchema = z.object({
  type: z.literal("inline_chart"),
  chartType: z.enum(["bar", "progress", "stat_row", ...MORE_CHART_TYPES]),
  title: z.string(),
  data: z.array(
    z.object({
      label: z.string(),
      value: z.number(),
      target: z.number().optional(),
      hit: z.boolean().optional(),
    }),
  ),
  summary: z.string().optional(),
});

export const commitmentCardSchema = z.object({
  type: z.literal("commitment_card"),
  title: z.string(),
  followUpText: z.string(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}/, "Must be ISO date format (YYYY-MM-DD)"),
  notebookEntryId: z.number().optional(),
});

export const quickRepliesSchema = z.object({
  type: z.literal("quick_replies"),
  options: z.array(
    z.object({
      label: z.string(),
      message: z.string(),
    }),
  ),
});

export const recipeCardSchema = z.object({
  type: z.literal("recipe_card"),
  recipe: z.object({
    title: z.string(),
    calories: z.number(),
    protein: z.number(),
    prepTime: z.string(),
    imageUrl: z.string().nullable(),
    recipeId: z.number(),
    source: z.enum(["community", "generated"]),
  }),
});

/**
 * One of the user's own recipes (Coach v2 Phase 4), as saved when the reply
 * was made. A type of its own, not a `recipe_card`: its id is a meal plan
 * recipe's, and the same number is another dish among community recipes. A
 * figure the recipe doesn't state is null, not zero.
 *
 * SERVER-BUILT: the model asks with `{ type: "my_recipe", recipeId }`
 * (server/services/my-recipe-card.ts), which this schema rejects.
 */
export const myRecipeBlockSchema = z.object({
  type: z.literal("my_recipe"),
  recipe: z.object({
    recipeId: z.number().int().positive(),
    title: z.string().max(200),
    /** Per serving. */
    calories: z.number().nonnegative().nullable(),
    protein: z.number().nonnegative().nullable(),
    /** Preparing and cooking together. */
    minutes: z.number().positive().nullable(),
    imageUrl: z.string().max(2000).nullable(),
  }),
});
export type MyRecipeBlock = z.infer<typeof myRecipeBlockSchema>;

export const mealPlanCardSchema = z.object({
  type: z.literal("meal_plan_card"),
  title: z.string(),
  days: z.array(mealPlanDaySchema),
});

/**
 * Which notebook entries a Coach Pro reply drew on (visible memory R1). Not a
 * card: the client renders a quiet "From your notebook" line from it. The
 * server keeps only ids from the user's confirmed set (server/services/memory-refs.ts).
 */
export const memoryRefsSchema = z.object({
  type: z.literal("memory_refs"),
  ids: z.array(z.number().int().positive()).min(1).max(5),
});
export type MemoryRefs = z.infer<typeof memoryRefsSchema>;

/**
 * What a Coach Pro reply looked up, shown as one quiet "Checked: a · b" line
 * under it (show-the-work spec 2026-11-09). SERVER-BUILT from the turn's tool
 * calls; a model-authored one is dropped (server/services/coach-blocks.ts).
 */
export const checkedTrailSchema = z.object({
  type: z.literal("checked_trail"),
  items: z.array(z.string().min(1).max(60)).min(1).max(5),
});
export type CheckedTrailBlock = z.infer<typeof checkedTrailSchema>;

const dayTotalsSchema = z.object({
  calories: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fat: z.number().nonnegative(),
});

/**
 * A day's intake against the goals, kept current (Coach roadmap T3: a living
 * block). It stores the query, not the answer: the app re-reads the day's
 * summary and the goals for `date`, so a card from this morning shows
 * tonight's totals. `snapshot` is what the server read as the reply was made,
 * shown until the live read arrives (or when it can't).
 *
 * SERVER-BUILT: the model asks for one with `{ type: "day_progress", day }`
 * (server/services/day-progress.ts), which this schema rejects, so a
 * model-authored block never carries numbers of its own.
 */
export const dayProgressBlockSchema = z.object({
  type: z.literal("day_progress"),
  /** The user's local calendar day, `YYYY-MM-DD`. */
  date: z.iso.date(),
  snapshot: z.object({ totals: dayTotalsSchema, goals: dayTotalsSchema }),
});
export type DayProgressBlock = z.infer<typeof dayProgressBlockSchema>;
export type DayTotals = z.infer<typeof dayTotalsSchema>;

/**
 * The day as a list (Coach v2 Phase 4): day_progress's numbers, the meals
 * logged that day and the meals planned for it but not eaten. An app that
 * draws it gets it in place of day_progress. The app keeps it current with
 * GET /api/daily-log; `snapshot` is the day as the reply was made.
 *
 * SERVER-BUILT: the model still asks with a day_progress request
 * (server/services/day-log.ts); a model-authored one is dropped.
 */
export const dayLogBlockSchema = z.object({
  type: z.literal("day_log"),
  /** The user's local calendar day, `YYYY-MM-DD`. */
  date: z.iso.date(),
  snapshot: z.object({
    totals: dayTotalsSchema,
    goals: dayTotalsSchema,
    items: z.array(dayLogItemSchema).max(DAY_LOG_CARD_MAX_ROWS),
    planned: z.array(dayPlannedMealSchema).max(DAY_LOG_CARD_MAX_ROWS),
  }),
});
export type DayLogBlock = z.infer<typeof dayLogBlockSchema>;

/**
 * The last seven days' calories against the calorie goal, kept current (Coach
 * roadmap T3). Like day_progress it stores the query: `endDate` and the six
 * days before it, which the app re-reads with one request to
 * GET /api/daily-summary/week (each day added up as /api/daily-summary adds
 * it up). `snapshot.calories` is oldest first, as
 * the server read them for the reply; a day with nothing logged is 0.
 *
 * SERVER-BUILT: the model asks with `{ type: "week_progress" }`
 * (server/services/week-progress.ts), which this schema rejects.
 */
export const weekProgressBlockSchema = z.object({
  type: z.literal("week_progress"),
  /** The last day of the seven, the user's local `YYYY-MM-DD`. */
  endDate: z.iso.date(),
  snapshot: z.object({
    calories: z.array(z.number().nonnegative()).length(7),
    calorieGoal: z.number().positive(),
  }),
});
export type WeekProgressBlock = z.infer<typeof weekProgressBlockSchema>;

/**
 * The meals planned for seven days (Coach v2 Phase 4): `startDate`, the user's
 * today when the reply was made, and the six days after it. The app keeps it
 * current with GET /api/meal-plan/week; `snapshot` is the plan as the reply
 * was made.
 *
 * SERVER-BUILT: the model asks with `{ type: "week_plan" }`
 * (server/services/week-plan.ts), which this schema rejects.
 */
export const weekPlanBlockSchema = z.object({
  type: z.literal("week_plan"),
  /** The first of the seven days, the user's local `YYYY-MM-DD`. */
  startDate: z.iso.date(),
  snapshot: z.object({
    meals: z.array(weekPlanMealSchema).max(WEEK_PLAN_CARD_MAX_MEALS),
  }),
});
export type WeekPlanBlock = z.infer<typeof weekPlanBlockSchema>;

/**
 * One of the user's grocery lists (Coach v2 Phase 4). The app keeps it current
 * with GET /api/meal-plan/grocery-lists/:id; `snapshot` is the first items
 * still to buy, in the list's own order, as the reply was made.
 *
 * SERVER-BUILT: the model asks with `{ type: "grocery_list", listId? }`
 * (server/services/grocery-list-card.ts), which this schema rejects.
 */
export const groceryListBlockSchema = z.object({
  type: z.literal("grocery_list"),
  listId: z.number().int().positive(),
  snapshot: z.object({
    title: z.string().max(200),
    /** All the items still to buy, and all those ticked off. */
    openCount: z.number().int().nonnegative(),
    boughtCount: z.number().int().nonnegative(),
    items: z
      .array(
        z.object({
          id: z.number().int().positive(),
          name: z.string().max(200),
          quantity: z.number().nonnegative().nullable(),
          unit: z.string().max(50).nullable(),
          /** Packs of a measured size: "2 × 500 g" is count 2, quantity 500. */
          count: z.number().int().positive(),
        }),
      )
      .max(GROCERY_CARD_MAX_ITEMS),
  }),
});
export type GroceryListBlock = z.infer<typeof groceryListBlockSchema>;

/** A nutrient per serving as the scan stored it; null where the label had none. */
const perServing = z.number().nonnegative().nullable();

/**
 * Two scanned products side by side, each per its own serving (Coach roadmap
 * T4). The servings can differ, so both serving sizes are shown and the
 * Coach says so in words; nothing is scaled to a common amount.
 *
 * SERVER-BUILT: the model asks with `{ type: "label_compare", scanIds:
 * [a, b] }` (ids from get_recent_scans), which this schema rejects; the
 * server reads the two scans for the user (server/services/label-compare.ts),
 * so the numbers are the stored ones, never the model's.
 */
export const labelCompareBlockSchema = z.object({
  type: z.literal("label_compare"),
  items: z
    .array(
      z.object({
        scanId: z.number().int().positive(),
        name: z.string(),
        brand: z.string().nullable(),
        servingSize: z.string().nullable(),
        calories: perServing,
        protein: perServing,
        carbs: perServing,
        fat: perServing,
        fiber: perServing,
        sugar: perServing,
        /** Milligrams. */
        sodium: perServing,
      }),
    )
    .length(2),
});
export type LabelCompareBlock = z.infer<typeof labelCompareBlockSchema>;

const weekCount = z.number().int().min(0).max(7);

/**
 * The user's weekly report as a chat card (Coach roadmap A3): the week, the
 * headline and three counts, with a link to the full report. A report is
 * frozen once made, so the card's copy of it never goes stale.
 *
 * SERVER-BUILT: the model asks with `{ type: "weekly_report", reportId }`
 * (an id from get_weekly_reports), which this schema rejects; the server
 * reads the report for the user (server/services/weekly-report-card.ts).
 */
export const weeklyReportBlockSchema = z.object({
  type: z.literal("weekly_report"),
  reportId: z.number().int().positive(),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weekEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  headline: z.string().min(1).max(120),
  daysActive: weekCount,
  mealsLogged: z.number().int().min(0),
  /** Null when the user had no protein goal that week, or the report guarded it. */
  proteinDaysMet: weekCount.nullable(),
});
export type WeeklyReportBlock = z.infer<typeof weeklyReportBlockSchema>;

export const LAYOUT_WINDOWS = ["today", "7d", "14d", "28d"] as const;
export const LAYOUT_FIGURES = [
  "days_logged",
  "calories_avg",
  "protein_avg",
  "carbs_avg",
  "fat_avg",
  "calories_vs_goal",
  "protein_vs_goal",
  "carbs_vs_goal",
  "fat_vs_goal",
  "protein_days_met",
  "calorie_days_met",
  "calories_by_day",
  "protein_by_day",
  "carbs_by_day",
  "fat_by_day",
  "missed_days",
  "best_day",
] as const;
export type LayoutFigure = (typeof LAYOUT_FIGURES)[number];

const layoutUnit = z.enum(["kcal", "g"]);
const layoutDate = z.iso.date();

// Filled values, discriminated on `kind`.
const layoutCountValue = z.object({
  kind: z.literal("count"),
  value: z.number().int().min(0),
  of: z.number().int().positive(),
});
const layoutScalarValue = z.object({
  kind: z.literal("scalar"),
  value: z.number().min(0),
  unit: layoutUnit,
});
const layoutRatioValue = z.object({
  kind: z.literal("ratio"),
  value: z.number().min(0),
  goal: z.number().positive(),
  unit: layoutUnit,
});
const layoutSeriesValue = z.object({
  kind: z.literal("series"),
  startDate: layoutDate,
  points: z.array(z.number().min(0).nullable()).min(1).max(28),
});
const layoutDaysValue = z.object({
  kind: z.literal("days"),
  dates: z.array(layoutDate).min(1).max(28),
  /** best_day only: which pool the day was picked from. */
  basis: z.enum(["protein_met", "calories"]).optional(),
});
const layoutValueSchema = z.discriminatedUnion("kind", [
  layoutCountValue,
  layoutScalarValue,
  layoutRatioValue,
  layoutSeriesValue,
  layoutDaysValue,
]);

const layoutLabel = z.string().min(1).max(30);
const layoutFigureName = z.enum(LAYOUT_FIGURES);

const layoutSinglePieceSchema = z.object({
  piece: z.enum(["headline", "ring", "trend", "note"]),
  figure: layoutFigureName,
  label: layoutLabel,
  value: layoutValueSchema,
});
const layoutStatRowPieceSchema = z.object({
  piece: z.literal("stat_row"),
  items: z
    .array(
      z.object({
        figure: layoutFigureName,
        label: layoutLabel,
        value: z.discriminatedUnion("kind", [
          layoutScalarValue,
          layoutCountValue,
          layoutRatioValue,
        ]),
      }),
    )
    .min(2)
    .max(3),
});
const layoutPairPieceSchema = z.object({
  piece: z.literal("pair"),
  items: z.array(layoutSinglePieceSchema).length(2),
});

/**
 * The Coach's layout panel (Coach roadmap C5): a titled set of pieces, each
 * filled with figures the server read for the window ending `endDate`.
 *
 * SERVER-BUILT: the model asks with `{ type: "layout", window, pieces }`
 * (named figures, never numbers), which this schema rejects; the server
 * fills it in, and `validateBlocks` drops a model-written `layout_panel`.
 */
export const layoutPanelBlockSchema = z.object({
  type: z.literal("layout_panel"),
  title: z.string().min(1).max(40),
  window: z.enum(LAYOUT_WINDOWS),
  /** The last day of the window, the user's local `YYYY-MM-DD`. */
  endDate: layoutDate,
  pieces: z
    .array(
      z.union([
        layoutSinglePieceSchema,
        layoutStatRowPieceSchema,
        layoutPairPieceSchema,
      ]),
    )
    .min(1)
    .max(6),
});
export type LayoutPanelBlock = z.infer<typeof layoutPanelBlockSchema>;
export type LayoutPiece = LayoutPanelBlock["pieces"][number];

// ── Discriminated union of all blocks ───────────────────────────────

// recipe_results / recipe_questions are SERVER-BUILT (recipe finder, R6):
// registered here so filterValidBlocks keeps them, but the model may never
// author one — server/services/coach-blocks.ts drops them from model output.
export const coachBlockSchema = z.discriminatedUnion("type", [
  actionCardSchema,
  suggestionListSchema,
  inlineChartSchema,
  commitmentCardSchema,
  quickRepliesSchema,
  formBlockSchema,
  recipeCardSchema,
  mealPlanCardSchema,
  recipeResultsBlockSchema,
  recipeQuestionsBlockSchema,
  recipeOfferBlockSchema,
  recipeAdjustBlockSchema,
  memoryRefsSchema,
  // SERVER-BUILT like the finder blocks (spec 2026-11-09): dropped from model
  // output by server/services/coach-blocks.ts. The refined schema, so a
  // payload of another kind is dropped here, before the card casts it.
  writeCardBlockSchema,
  checkedTrailSchema,
  dayProgressBlockSchema,
  dayLogBlockSchema,
  weekProgressBlockSchema,
  weekPlanBlockSchema,
  groceryListBlockSchema,
  myRecipeBlockSchema,
  labelCompareBlockSchema,
  weeklyReportBlockSchema,
  layoutPanelBlockSchema,
  composedCardBlockSchema,
]);

export type CoachBlock = z.infer<typeof coachBlockSchema>;
export type ActionCard = z.infer<typeof actionCardSchema>;
export type SuggestionList = z.infer<typeof suggestionListSchema>;
export type InlineChart = z.infer<typeof inlineChartSchema>;
export type CommitmentCard = z.infer<typeof commitmentCardSchema>;
export type QuickReplies = z.infer<typeof quickRepliesSchema>;
export type RecipeCard = z.infer<typeof recipeCardSchema>;
export type MealPlanCard = z.infer<typeof mealPlanCardSchema>;
export type { RecipeResultsBlock, RecipeQuestionsBlock } from "./recipe-finder";
/**
 * Re-exported from `@shared/schemas/meal-plan` for backward compatibility.
 * New code should import `MealPlanDay` directly from `@shared/types/meal-plan`
 * (or `@shared/schemas/meal-plan`) rather than from coach-blocks.
 */
export type { MealPlanDay };
export type BlockAction = z.infer<typeof blockActionSchema>;
export type LogFoodAction = z.infer<typeof logFoodActionSchema>;
export type NavigateAction = z.infer<typeof navigateActionSchema>;
export type SetGoalAction = z.infer<typeof setGoalActionSchema>;
export type AddMealPlanAction = z.infer<typeof addMealPlanActionSchema>;
export type AddGroceryListAction = z.infer<typeof addGroceryListActionSchema>;
