import { z } from "zod";
import { mealTypeSchema } from "../constants/meal-types";

/**
 * A card the Coach puts together itself (Coach v2 Phase 5): a title, a tree of
 * parts and up to two buttons, for a question no ready-made card fits. Spec:
 * docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md.
 *
 * SERVER-BUILT: the model asks with a request that only names things (figures,
 * recipe ids, days: server/services/composed-card/request.ts). Both have the
 * same `type`, so a block the model wrote only ever goes through that reader:
 * this schema can't tell the two apart. The server fills in every figure and
 * every saving button's words. The model's own are the texts, the days it names
 * and where the people counter starts, all checked by the reader.
 *
 * It is the answer to one question: it keeps the reply's numbers and says
 * from which day they are (`date`).
 */

/** How deep a card goes, the card itself being the first level. */
export const COMPOSED_MAX_LEVELS = 4;
/** Parts, the rows and choices the model listed, and buttons, together. */
export const COMPOSED_MAX_PARTS = 24;
/** Parts side by side, and picture choices. */
export const COMPOSED_MAX_ACROSS = 3;
/** The most rows a saved list keeps; the app shows a few, then "Show all". */
export const COMPOSED_LIST_MAX_ROWS = 40;
export const COMPOSED_MAX_CHIPS = 5;
export const COMPOSED_MAX_PEOPLE = 24;
/** How far ahead a button may plan a meal. */
export const COMPOSED_PLAN_AHEAD_DAYS = 28;

/** The longest texts the model may write, by where they go. */
export const COMPOSED_TEXT_MAX = {
  title: 60,
  text: 160,
  label: 30,
  chip: 24,
  ask: 60,
} as const;

const rowId = z.number().int().positive();
const amount = z.number().nonnegative();
const name = z.string().min(1).max(200);
const label = z.string().min(1).max(COMPOSED_TEXT_MAX.label);
const unit = z.enum(["kcal", "g", "min", "days"]);

/** A recipe by which of the two libraries it is in: their ids overlap. */
export const composedRecipeRefSchema = z.object({
  source: z.enum(["mine", "community"]),
  id: rowId,
});
export type ComposedRecipeRef = z.infer<typeof composedRecipeRefSchema>;

/** With its name, so a part that shows its numbers says whose they are. */
const namedRecipe = composedRecipeRefSchema.extend({ title: name });
export type ComposedNamedRecipe = z.infer<typeof namedRecipe>;

/** A recipe as read for the card. What it doesn't state is null, not zero. */
const recipeFactsSchema = namedRecipe.extend({
  /** Per serving. */
  calories: amount.nullable(),
  protein: amount.nullable(),
  minutes: z.number().int().positive().nullable(),
  imageUrl: z.string().max(2000).nullable(),
});
export type ComposedRecipe = z.infer<typeof recipeFactsSchema>;

// ── Buttons ─────────────────────────────────────────────────────────

/**
 * What a button says and acts on: one entry, or one for each choice on the
 * card, in the choices' order. `off` is one that has nothing to do now (every
 * ingredient is there).
 */
const optionsOf = <T extends z.ZodType>(target: T) =>
  z
    .array(
      z.object({
        label: z.string().min(1).max(160),
        off: z.literal(true).optional(),
        target,
      }),
    )
    .min(1)
    .max(COMPOSED_MAX_CHIPS);

/** Unique on the card; a tap names it, and the server looks it up here. */
export const composedButtonIdSchema = z
  .string()
  .regex(/^(main|second|row-\d{1,3})$/);
const buttonId = composedButtonIdSchema;

const recipeTarget = z.object({ recipe: composedRecipeRefSchema });

export const COMPOSED_VIEWS = ["today", "week", "groceries", "pantry"] as const;

export const composedButtonSchema = z.discriminatedUnion("action", [
  z.object({
    id: buttonId,
    action: z.literal("open_recipe"),
    options: optionsOf(recipeTarget),
  }),
  z.object({
    id: buttonId,
    action: z.literal("start_cooking"),
    options: optionsOf(recipeTarget),
  }),
  z.object({
    id: buttonId,
    action: z.literal("open_view"),
    options: optionsOf(z.object({ view: z.enum(COMPOSED_VIEWS) })),
  }),
  z.object({
    id: buttonId,
    action: z.literal("open_day"),
    options: optionsOf(z.object({ date: z.iso.date() })),
  }),
  z.object({
    id: buttonId,
    action: z.literal("plan_recipe"),
    options: optionsOf(
      recipeTarget.extend({ date: z.iso.date(), mealType: mealTypeSchema }),
    ),
  }),
  z.object({
    id: buttonId,
    action: z.literal("add_to_groceries"),
    options: optionsOf(recipeTarget),
  }),
  z.object({
    id: buttonId,
    action: z.literal("log_again"),
    options: optionsOf(
      z.object({
        logIds: z.array(rowId).min(1).max(COMPOSED_LIST_MAX_ROWS),
      }),
    ),
  }),
  z.object({
    id: buttonId,
    action: z.literal("ask_coach"),
    options: optionsOf(z.object({ message: z.string().min(1).max(300) })),
  }),
]);
export type ComposedButton = z.infer<typeof composedButtonSchema>;
export type ComposedAction = ComposedButton["action"];

// ── Parts ───────────────────────────────────────────────────────────

const textPart = z.object({
  part: z.literal("text"),
  text: z.string().min(1).max(COMPOSED_TEXT_MAX.text),
});
/** Days by name: "Not logged: Tuesday, Thursday". */
const daysPart = z.object({
  part: z.literal("days"),
  label,
  dates: z.array(z.iso.date()).min(1).max(28),
  /** Why the best day was picked. */
  basis: z.enum(["protein_met", "calories"]).optional(),
});
const statPart = z.object({
  part: z.literal("stat"),
  label,
  /** The recipe this is a fact of; absent for the user's own figures. */
  recipe: namedRecipe.optional(),
  value: amount,
  unit,
  /** The user's own goal, shown beside the value. */
  goal: z.number().positive().optional(),
  /** "4 of 6 days". */
  of: z.number().int().positive().optional(),
});
const ringPart = z.object({
  part: z.literal("ring"),
  label,
  value: amount,
  goal: z.number().positive(),
  unit,
});
const chipPart = z.object({
  part: z.literal("chip"),
  text: z.string().min(1).max(COMPOSED_TEXT_MAX.chip),
});
const imagePart = z.object({
  part: z.literal("image"),
  url: z.string().min(1).max(2000),
  /** What it is of, for a screen reader. */
  alt: name,
});
const macroBarPart = z.object({
  part: z.literal("macro_bar"),
  label: name,
  /** Whose macros these are; absent for the user's own average. */
  recipe: namedRecipe.optional(),
  protein: amount,
  carbs: amount,
  fat: amount,
});
const chartPart = z.object({
  part: z.literal("chart"),
  label,
  unit,
  startDate: z.iso.date(),
  /** Oldest first; null is a day with nothing logged, not a zero. */
  points: z.array(amount.nullable()).min(1).max(28),
  goal: z.number().positive().nullable(),
});
/** How many people eat; the amounts in the card's needs list follow it. */
const stepperPart = z.object({
  part: z.literal("stepper"),
  value: z.number().int().min(1).max(COMPOSED_MAX_PEOPLE),
});

const listRowSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("recipe"),
    recipe: recipeFactsSchema,
    button: composedButtonSchema.optional(),
  }),
  z.object({
    kind: z.literal("pantry"),
    name,
    /** The user's calendar day; the app says "Tomorrow" from `date`. */
    expiresOn: z.iso.date(),
  }),
  z.object({
    kind: z.literal("planned"),
    name,
    plannedDate: z.iso.date(),
    mealType: z.string().min(1).max(50),
    calories: amount.nullable(),
    button: composedButtonSchema.optional(),
  }),
  z.object({
    kind: z.literal("logged"),
    /** Null: a logged item with no name. */
    name: name.nullable(),
    /** The user's calendar day; the card's `date` is when it was made. */
    loggedOn: z.iso.date(),
    mealType: z.string().max(50).nullable(),
    calories: amount.nullable(),
    protein: amount.nullable(),
    button: composedButtonSchema.optional(),
  }),
]);
export type ComposedListRow = z.infer<typeof listRowSchema>;
const listPart = z.object({
  part: z.literal("list"),
  rows: z.array(listRowSchema).min(1).max(COMPOSED_LIST_MAX_ROWS),
});

/** Does the pantry hold it: yes, no, or there but the amount can't be told. */
export const COMPOSED_NEED_STATES = ["have", "need", "check"] as const;
export const composedNeedsSchema = z.object({
  part: z.literal("needs"),
  recipe: namedRecipe,
  /** The people the recipe's amounts are for; null when it doesn't say. */
  servings: z.number().positive().nullable(),
  /** The people `state` was worked out for; null with no servings. */
  people: z.number().positive().nullable(),
  rows: z
    .array(
      z.object({
        name,
        /** As the recipe has it; null when it gives no amount. */
        quantity: amount.nullable(),
        unit: z.string().max(50).nullable(),
        state: z.enum(COMPOSED_NEED_STATES),
      }),
    )
    .min(1)
    .max(COMPOSED_LIST_MAX_ROWS),
});

export const COMPOSED_FACTS = [
  "calories",
  "protein",
  "minutes",
  "to_buy",
] as const;
export type ComposedFact = (typeof COMPOSED_FACTS)[number];
/** Two or three recipes as picture cards, to pick one. */
const choicePart = z.object({
  part: z.literal("choice"),
  facts: z.array(z.enum(COMPOSED_FACTS)).max(COMPOSED_FACTS.length),
  options: z
    .array(
      recipeFactsSchema.extend({
        /** Ingredients the pantry lacks, and those it may not hold enough of;
         *  null when the recipe lists none. */
        toBuy: z.number().int().nonnegative().nullable(),
        toCheck: z.number().int().nonnegative().nullable(),
      }),
    )
    .min(2)
    .max(COMPOSED_MAX_ACROSS),
});
const choiceChipsPart = z.object({
  part: z.literal("choice_chips"),
  question: z.string().min(1).max(COMPOSED_TEXT_MAX.title),
  options: z
    .array(z.string().min(1).max(COMPOSED_TEXT_MAX.chip))
    .min(2)
    .max(COMPOSED_MAX_CHIPS),
});

// Parts small enough to stand beside another.
const SMALL = [
  textPart,
  daysPart,
  statPart,
  ringPart,
  chipPart,
  imagePart,
  stepperPart,
] as const;
const LEAVES = [
  ...SMALL,
  macroBarPart,
  chartPart,
  listPart,
  composedNeedsSchema,
  choicePart,
  choiceChipsPart,
] as const;
const leaf = z.discriminatedUnion("part", LEAVES);
const small = z.discriminatedUnion("part", SMALL);

/*
 * The levels, written out rather than recursive, so a tree that is too deep
 * can't be typed or parsed: the card, a section, a row or stack, a part. A row
 * or stack straight on the card may hold the other once.
 */
const parts = <T extends z.ZodType>(of: T) =>
  z.array(of).min(1).max(COMPOSED_MAX_PARTS);
const across = <T extends z.ZodType>(of: T) =>
  z.array(of).min(1).max(COMPOSED_MAX_ACROSS);

const innerRow = z.object({ part: z.literal("row"), parts: across(small) });
const innerStack = z.object({ part: z.literal("stack"), parts: parts(leaf) });
const sideStack = z.object({ part: z.literal("stack"), parts: parts(small) });

const rowPart = z.object({
  part: z.literal("row"),
  parts: across(z.discriminatedUnion("part", [...SMALL, sideStack])),
});
const stackPart = z.object({
  part: z.literal("stack"),
  parts: parts(z.discriminatedUnion("part", [...LEAVES, innerRow])),
});
const sectionPart = z.object({
  part: z.literal("section"),
  title: z.string().min(1).max(COMPOSED_TEXT_MAX.title).optional(),
  parts: parts(z.discriminatedUnion("part", [...LEAVES, innerRow, innerStack])),
});

export const composedPartSchema = z.discriminatedUnion("part", [
  ...LEAVES,
  rowPart,
  stackPart,
  sectionPart,
]);
export type ComposedPart = z.infer<typeof composedPartSchema>;
export type ComposedLeaf = z.infer<typeof leaf>;

/** A saving button that was used, and what it did. */
export const composedUsedSchema = z.object({
  buttonId,
  /** 0 for a button that does the same whatever is picked. */
  choice: z.number().int().nonnegative(),
  /** The save's own id, which Undo names. */
  cardId: z.uuid(),
  receipt: z.string().min(1),
  canUndo: z.boolean(),
});
export type ComposedUsed = z.infer<typeof composedUsedSchema>;

export const composedCardBlockSchema = z.object({
  type: z.literal("composed_card"),
  title: z.string().min(1).max(COMPOSED_TEXT_MAX.title),
  /** The user's calendar day the numbers were read on. */
  date: z.iso.date(),
  parts: parts(composedPartSchema),
  /** The main button, then the second one. */
  buttons: z.array(composedButtonSchema).max(2),
  /** Added when a saved card is read back, never stored with it. */
  used: z.array(composedUsedSchema).optional(),
});
export type ComposedCardBlock = z.infer<typeof composedCardBlockSchema>;
