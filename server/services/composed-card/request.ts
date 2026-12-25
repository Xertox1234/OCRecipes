/**
 * The model's request for a composed card (Coach v2 Phase 5): it names parts,
 * figures, recipes and days, and no figure's value. Kept apart from the code
 * that reads storage, so the block parser stays storage-free.
 *
 * Unlike the layout panel's reader this one is strict: anything off the list,
 * over a limit or worded with a number refuses the whole card, and the reply's
 * text stands alone. Extra keys (a number the model added) are only dropped, as
 * is a stepper's starting count that is out of range.
 */
import { z } from "zod";
import {
  LAYOUT_WINDOWS,
  type LayoutFigure,
} from "@shared/schemas/coach-blocks";
import {
  COMPOSED_FACTS,
  COMPOSED_MAX_ACROSS,
  COMPOSED_MAX_CHIPS,
  COMPOSED_MAX_LEVELS,
  COMPOSED_MAX_PARTS,
  COMPOSED_MAX_PEOPLE,
  COMPOSED_TEXT_MAX,
  COMPOSED_VIEWS,
} from "@shared/schemas/composed-card";
import { mealTypeSchema } from "@shared/constants/meal-types";
import { isValidCalendarDate } from "../../utils/date-validation";

/** Why a card was left out: the log line's only detail. */
export type ComposedRefusal =
  | "malformed"
  | "unknown_part"
  | "unknown_action"
  | "too_deep"
  | "too_many_parts"
  | "too_many_buttons"
  | "bad_text"
  | "amount_in_words"
  | "two_controls"
  | "unused_choice"
  | "unused_stepper"
  | "no_choice"
  // Found while filling (fill.ts).
  | "bad_day"
  | "empty_section"
  | "choice_gone"
  | "button_gone"
  | "unsafe_words"
  | "nothing_to_show"
  | "over_schema";

/** Where the user's pick goes in a button's words. */
export const CHOICE_SLOT = "{choice}";

// ── The model's own words ───────────────────────────────────────────

const NUMBER_WORDS =
  "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|half|third|quarter|dozens?|double|twice|triple";
const MEASURES =
  "(?:kilo)?calories?|kcals?|cals?|kilojoules?|kj|(?:kilo|milli)?gram(?:me)?s?|kilos?|kgs?|mgs?|g|percent|pounds?|lbs?|ounces?|oz|protein|carbs?|fat|sugars?|sodium|fib(?:er|re)";
/** "five hundred calories", "half the fat", "twice as much protein". */
const AMOUNT_IN_WORDS = new RegExp(
  `\\b(?:${NUMBER_WORDS})\\b(?:[\\s-]+(?:${NUMBER_WORDS}|and|a|as|of|the|your|much|many|more|less|fewer|extra)\\b)*[\\s-]+(?:${MEASURES})\\b`,
  "i",
);

/** A text as a person sees it: nothing invisible, every dash a hyphen. */
const seen = (s: string) =>
  s
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, "")
    .replace(/\p{Pd}/gu, "-");

/**
 * Words on a card hold no digit, none of the usual ways to write an amount out,
 * and nothing unseen but the two marks emoji are built with. `slot` is the one
 * piece in braces they may hold: anywhere else a brace would show as it is.
 */
const words = (max: number, slot = "") =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .refine(
      (s) =>
        s.length <= max &&
        seen(s).trim() !== "" &&
        !/[\p{N}\p{Cc}\u2800]/u.test(s) &&
        !/[\p{Default_Ignorable_Code_Point}\p{Cf}]/u.test(
          s.replace(/[\u200D\uFE0F]/g, ""),
        ) &&
        // A name from the code ("protein_avg") is no word for a person.
        !/\p{L}_\p{L}/u.test(s) &&
        !/[{}]/.test(s.replaceAll(slot, "")),
      { params: { reason: "bad_text" satisfies ComposedRefusal } },
    )
    // Its own reason: "one protein swap" is refused too, so count these apart.
    // Refused above when too long, which this search would be slow on. (Not
    // `abort`: the union of parts then hides the reason.)
    .refine((s) => s.length > max || !AMOUNT_IN_WORDS.test(seen(s)), {
      params: { reason: "amount_in_words" satisfies ComposedRefusal },
    });

const optionalLabel = words(COMPOSED_TEXT_MAX.label).optional();

// ── What it may name ────────────────────────────────────────────────

const recipeRef = z.object({
  source: z.enum(["mine", "community"]),
  // Both ids are 32-bit serials: a bigger number would fail the read.
  id: z.number().int().positive().max(2147483647),
});
const recipeOrChoice = z.union([z.literal("choice"), recipeRef]);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidCalendarDate);
// The layout panel's figures, by the parts that can draw them.
const VS_GOAL = [
  "calories_vs_goal",
  "protein_vs_goal",
  "carbs_vs_goal",
  "fat_vs_goal",
] as const satisfies readonly LayoutFigure[];
const BY_DAY = [
  "calories_by_day",
  "protein_by_day",
  "carbs_by_day",
  "fat_by_day",
] as const satisfies readonly LayoutFigure[];
const STATS = [
  ...VS_GOAL,
  "days_logged",
  "calories_avg",
  "protein_avg",
  "carbs_avg",
  "fat_avg",
  "protein_days_met",
  "calorie_days_met",
] as const satisfies readonly LayoutFigure[];

// ── Parts ───────────────────────────────────────────────────────────

const daysFigure = z.enum(["missed_days", "best_day"]);
/** The model sometimes writes a days figure's name where the words go. */
const daysAsText = z.looseObject({ text: daysFigure });
function daysNamedAsText(raw: unknown): unknown {
  const named = daysAsText.safeParse(raw);
  // Two figures in one part: the schema refuses it, rather than pick one.
  if (!named.success || named.data.figure != null) return raw;
  const { text: figure, ...rest } = named.data;
  return { ...rest, figure };
}
const text = z.object({
  part: z.literal("text"),
  text: words(COMPOSED_TEXT_MAX.text).optional(),
  /** Days by name (missed_days, best_day), in place of words. */
  figure: daysFigure.optional(),
  label: optionalLabel,
});
const stat = z.object({
  part: z.literal("stat"),
  figure: z.enum(STATS).optional(),
  recipe: recipeRef.optional(),
  fact: z.enum(["calories", "protein", "minutes"]).optional(),
  label: optionalLabel,
});
const ring = z.object({
  part: z.literal("ring"),
  figure: z.enum(VS_GOAL),
  label: optionalLabel,
});
const chip = z.object({
  part: z.literal("chip"),
  text: words(COMPOSED_TEXT_MAX.chip),
});
const image = z.object({ part: z.literal("image"), recipe: recipeRef });
const stepper = z.object({
  part: z.literal("stepper"),
  /**
   * Where the counter starts. The one number the model may pass: it is the
   * user's own ("six people"), on a control they can change. Out of range it
   * starts at the recipe's servings.
   */
  people: z
    .number()
    .int()
    .min(1)
    .max(COMPOSED_MAX_PEOPLE)
    .optional()
    .catch(undefined),
});
const macroBar = z.object({
  part: z.literal("macro_bar"),
  /** Absent: the window's daily average. */
  recipe: recipeRef.optional(),
});
const chart = z.object({
  part: z.literal("chart"),
  figure: z.enum(BY_DAY),
  label: optionalLabel,
});
const list = z.discriminatedUnion("of", [
  z.object({ part: z.literal("list"), of: z.literal("expiring_pantry") }),
  z.object({
    part: z.literal("list"),
    of: z.literal("recipes"),
    recipes: z.array(recipeRef).min(1).max(COMPOSED_MAX_PARTS),
    button: z.enum(["open_recipe", "start_cooking"]).optional(),
  }),
  z.object({
    part: z.literal("list"),
    of: z.literal("planned"),
    ids: z
      .array(z.number().int().positive().max(2147483647))
      .min(1)
      .max(COMPOSED_MAX_PARTS),
    button: z.enum(["open_recipe", "start_cooking"]).optional(),
  }),
  z.object({
    part: z.literal("list"),
    of: z.literal("logged"),
    date: isoDate,
    mealType: mealTypeSchema.optional(),
    button: z.literal("log_again").optional(),
  }),
  z.object({
    part: z.literal("list"),
    of: z.literal("needs"),
    recipe: recipeRef,
  }),
]);
const choice = z.object({
  part: z.literal("choice"),
  recipes: z.array(recipeRef).min(2).max(COMPOSED_MAX_ACROSS),
  facts: z
    .array(z.enum(COMPOSED_FACTS))
    .max(COMPOSED_FACTS.length)
    .default(["calories", "protein", "minutes"]),
});
const choiceChips = z.object({
  part: z.literal("choice_chips"),
  question: words(COMPOSED_TEXT_MAX.title),
  options: z
    .array(words(COMPOSED_TEXT_MAX.chip))
    .min(2)
    .max(COMPOSED_MAX_CHIPS),
});

const leaf = z.union([
  z.discriminatedUnion("part", [
    text,
    stat,
    ring,
    chip,
    image,
    stepper,
    macroBar,
    chart,
    choice,
    choiceChips,
  ]),
  list,
]);
export type ComposedLeafRequest = z.infer<typeof leaf>;

export interface ComposedGroupRequest {
  part: "row" | "stack" | "section";
  title?: string;
  parts: ComposedPartRequest[];
}
export type ComposedPartRequest = ComposedLeafRequest | ComposedGroupRequest;

// ── Buttons ─────────────────────────────────────────────────────────

const button = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open_recipe"), recipe: recipeOrChoice }),
  z.object({ action: z.literal("start_cooking"), recipe: recipeOrChoice }),
  z.object({ action: z.literal("open_view"), view: z.enum(COMPOSED_VIEWS) }),
  z.object({ action: z.literal("open_day"), date: isoDate }),
  z.object({
    action: z.literal("plan_recipe"),
    recipe: recipeOrChoice,
    date: isoDate,
    mealType: mealTypeSchema,
  }),
  z.object({ action: z.literal("add_to_groceries"), recipe: recipeOrChoice }),
  z.object({
    action: z.literal("log_again"),
    date: isoDate,
    mealType: mealTypeSchema,
  }),
  z.object({
    action: z.literal("ask_coach"),
    text: words(COMPOSED_TEXT_MAX.ask, CHOICE_SLOT),
  }),
]);
export type ComposedButtonRequest = z.infer<typeof button>;

export interface ComposedRequest {
  title: string;
  window: (typeof LAYOUT_WINDOWS)[number];
  parts: ComposedPartRequest[];
  buttons: ComposedButtonRequest[];
}
export type ComposedRead =
  | { request: ComposedRequest }
  | { refused: ComposedRefusal };

const shell = z.object({
  type: z.literal("composed_card"),
  title: words(COMPOSED_TEXT_MAX.title),
  window: z.enum(LAYOUT_WINDOWS).default("7d"),
  parts: z.array(z.unknown()).min(1),
  buttons: z.array(z.unknown()).optional(),
});

/** Carries a refusal out of the walk; never leaves this file. */
class Refused extends Error {
  constructor(readonly reason: ComposedRefusal) {
    super(reason);
  }
}

/** Models write null for a field they mean to leave out. */
const withoutNulls = (raw: unknown): unknown =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== null))
    : raw;

/** Parses, turning the first issue that names a reason into that refusal. */
function read<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(withoutNulls(raw));
  if (parsed.success) return parsed.data;
  const named = (["bad_text", "amount_in_words"] as const).find((reason) =>
    parsed.error.issues.some(
      (i) => i.code === "custom" && i.params?.reason === reason,
    ),
  );
  throw new Refused(named ?? "malformed");
}

const GROUPS = ["row", "stack", "section"] as const;
const LEAF_NAMES = new Set([
  "text",
  "stat",
  "ring",
  "chip",
  "image",
  "stepper",
  "macro_bar",
  "chart",
  "list",
  "choice",
  "choice_chips",
]);
const ACTIONS = new Set<unknown>(
  button.options.map((o) => o.shape.action.value),
);
/** What may stand beside another part; the rest needs the card's width. */
const SMALL_NAMES = new Set([
  "text",
  "stat",
  "ring",
  "chip",
  "image",
  "stepper",
]);

const field = (raw: unknown, key: string): unknown =>
  typeof raw === "object" && raw !== null
    ? (raw as Record<string, unknown>)[key]
    : undefined;

const isGroup = (part: unknown): part is ComposedGroupRequest["part"] =>
  GROUPS.some((g) => g === part);

/** Where a group may stand: a section on the card only, no group in its own kind. */
const MAY_HOLD: Record<ComposedGroupRequest["part"], readonly string[]> = {
  section: ["row", "stack"],
  row: ["stack"],
  stack: ["row"],
};

interface Walk {
  count: number;
  leaves: ComposedLeafRequest[];
}

function countPart(walk: Walk, n = 1): void {
  walk.count += n;
  if (walk.count > COMPOSED_MAX_PARTS) throw new Refused("too_many_parts");
}

/** `level` is the part's own: 2 for one straight on the card. */
function readPart(
  walk: Walk,
  raw: unknown,
  level: number,
  narrow: boolean,
): ComposedPartRequest {
  if (level > COMPOSED_MAX_LEVELS) throw new Refused("too_deep");
  countPart(walk);
  const part = field(raw, "part");
  if (isGroup(part)) {
    const inner = field(raw, "parts");
    if (!Array.isArray(inner) || inner.length === 0) {
      throw new Refused("malformed");
    }
    if (part === "row" && inner.length > COMPOSED_MAX_ACROSS) {
      throw new Refused("malformed");
    }
    const within = narrow || part === "row";
    const title =
      part === "section" && field(raw, "title") != null
        ? read(words(COMPOSED_TEXT_MAX.title), field(raw, "title"))
        : undefined;
    const children = inner.map((child) =>
      readPart(walk, child, level + 1, within),
    );
    if (
      children.some((c) => isGroup(c.part) && !MAY_HOLD[part].includes(c.part))
    ) {
      throw new Refused("malformed");
    }
    return { part, ...(title && { title }), parts: children };
  }
  if (typeof part !== "string" || !LEAF_NAMES.has(part)) {
    throw new Refused("unknown_part");
  }
  if (narrow && !SMALL_NAMES.has(part)) throw new Refused("malformed");
  const one = read(leaf, part === "text" ? daysNamedAsText(raw) : raw);
  // Rows and choices the model listed are parts it put on the card.
  if (one.part === "list" && one.of === "recipes") {
    countPart(walk, one.recipes.length);
  } else if (one.part === "list" && one.of === "planned") {
    countPart(walk, one.ids.length);
  } else if (one.part === "choice") {
    countPart(walk, one.recipes.length);
  } else if (one.part === "choice_chips") {
    countPart(walk, one.options.length);
  }
  if (one.part === "text" && !one.text === !one.figure) {
    throw new Refused("malformed");
  }
  // A stat is one of the figures, or one fact of one recipe.
  if (one.part === "stat") {
    const { figure, recipe, fact } = one;
    if (figure ? recipe || fact : !(recipe && fact)) {
      throw new Refused("malformed");
    }
  }
  walk.leaves.push(one);
  return one;
}

/** The checks between the parts and the buttons. */
function checkControls(
  leaves: ComposedLeafRequest[],
  buttons: ComposedButtonRequest[],
): void {
  const choices = leaves.filter(
    (l) => l.part === "choice" || l.part === "choice_chips",
  );
  const steppers = leaves.filter((l) => l.part === "stepper");
  const needs = leaves.filter((l) => l.part === "list" && l.of === "needs");
  // One counter, so one list of amounts for it to change.
  if (choices.length > 1 || steppers.length > 1 || needs.length > 1) {
    throw new Refused("two_controls");
  }
  if (steppers.length > 0 && needs.length === 0) {
    throw new Refused("unused_stepper");
  }
  const [picker] = choices;
  let used = false;
  for (const b of buttons) {
    if ("recipe" in b && b.recipe === "choice") {
      if (picker?.part !== "choice") throw new Refused("no_choice");
      used = true;
    }
    if (b.action === "ask_coach") {
      if (b.text.includes(CHOICE_SLOT) && !picker) {
        throw new Refused("no_choice");
      }
      // Its words go out with the pick, named in them or not.
      used ||= !!picker;
    }
  }
  if (picker && !used) throw new Refused("unused_choice");
}

/**
 * The composed card a model-authored block asks for, or why it can't be one.
 * Undefined when the block isn't a composed card at all.
 */
export function readComposedRequest(raw: unknown): ComposedRead | undefined {
  if (field(raw, "type") !== "composed_card") return undefined;
  try {
    const { title, window, parts, buttons = [] } = read(shell, raw);
    if (buttons.length > 2) throw new Refused("too_many_buttons");
    const walk: Walk = { count: 0, leaves: [] };
    const readParts = parts.map((p) => readPart(walk, p, 2, false));
    countPart(walk, buttons.length);
    const readButtons = buttons.map((b) => {
      if (!ACTIONS.has(field(b, "action"))) throw new Refused("unknown_action");
      return read(button, b);
    });
    checkControls(walk.leaves, readButtons);
    return {
      request: { title, window, parts: readParts, buttons: readButtons },
    };
  } catch (err) {
    if (err instanceof Refused) return { refused: err.reason };
    throw err;
  }
}
