import {
  coachBlockSchema,
  type CoachBlock,
} from "@shared/schemas/coach-blocks";
import { sanitizeSingleLineField } from "../../lib/ai-safety";
import { createServiceLogger } from "../../lib/logger";
import { CARD_RECORD_OPENER } from "../coach-reply-text";

/*
 * The Coach sees its cards (Coach roadmap C1, spec
 * docs/superpowers/specs/2026-12-04-coach-sees-its-cards-design.md).
 *
 * A reply is stored as its text plus its cards, and a later turn used to send
 * the model only the text. This turns a stored card into one line of plain
 * text for the history the reply's model call reads. Every line is built
 * from the stored block and the server's own rows: the app supplies nothing.
 */

const log = createServiceLogger("coach-pro-chat");

/** The longest line one card gets; a seven-day meal plan fits whole. */
export const CARD_LINE_MAX = 1200;

/** One piece of card text (a title, a name) in a line. */
const FIELD_MAX = 200;

const OPENER = new RegExp(
  CARD_RECORD_OPENER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  "gi",
);

/**
 * Card text for a line: on one line, sanitised, and without the record's
 * opener, so a title cannot start what reads as a second record. Card text
 * was written by a model or read from a scan: it is data.
 */
function clean(text: string, max = FIELD_MAX): string {
  return sanitizeSingleLineField(text.replace(OPENER, ""), max);
}

/** A number as a person would read it: at most one decimal. */
const num = (n: number) => String(Math.round(n * 10) / 10);
/** A label's number, which the label may not have had. */
const maybe = (n: number | null) => (n === null ? "?" : num(n));

const numbered = (items: string[]) =>
  items.map((item, i) => `${i + 1}. ${item}`).join("; ");

function cutLine(line: string): string {
  return line.length <= CARD_LINE_MAX
    ? line
    : `${line.slice(0, CARD_LINE_MAX - 1)}…`;
}

function lineFor(block: CoachBlock): string | null {
  switch (block.type) {
    case "suggestion_list":
      if (block.items.length === 0) return null;
      return `Suggestions: ${numbered(
        block.items.map((i) => `${clean(i.title)} (${clean(i.subtitle)})`),
      )}`;
    case "recipe_card": {
      const r = block.recipe;
      return `Recipe card: ${clean(r.title)}, ${num(r.calories)} cal, ${num(r.protein)}g protein, ${clean(r.prepTime, 40)} (recipe id ${r.recipeId})`;
    }
    case "meal_plan_card":
      return `Meal plan "${clean(block.title)}": ${block.days
        .map(
          (d) =>
            `${clean(d.label, 40)}: ${d.meals.map((m) => clean(m.title, 80)).join(", ")}`,
        )
        .join("; ")}`;
    case "action_card":
      return `Button "${clean(block.actionLabel, 60)}": ${clean(block.title)} (${clean(block.subtitle)})`;
    case "inline_chart":
      return `Chart "${clean(block.title)}" (${block.chartType}): ${block.data
        .map(
          (d) =>
            `${clean(d.label, 40)} ${num(d.value)}${d.target === undefined ? "" : ` of ${num(d.target)}`}`,
        )
        .join("; ")}`;
    case "commitment_card":
      return `Commitment: ${clean(block.title)}, follow up ${clean(block.followUpDate, 10)}: ${clean(block.followUpText)}`;
    case "day_progress": {
      const { totals: t, goals: g } = block.snapshot;
      return `Day progress for ${block.date}, as shown then: ${num(t.calories)} of ${num(g.calories)} cal, protein ${num(t.protein)} of ${num(g.protein)}g, carbs ${num(t.carbs)} of ${num(g.carbs)}g, fat ${num(t.fat)} of ${num(g.fat)}g`;
    }
    case "week_progress":
      return `Week progress to ${block.endDate}, as shown then: calories by day ${block.snapshot.calories.map(num).join(", ")}, goal ${num(block.snapshot.calorieGoal)}`;
    case "label_compare":
      return `Label compare: ${numbered(
        block.items.map(
          (i) =>
            `${clean(i.name)}${i.brand ? ` (${clean(i.brand, 80)})` : ""}, per ${i.servingSize ? clean(i.servingSize, 40) : "serving"}: ${maybe(i.calories)} cal, ${maybe(i.protein)}g protein, ${maybe(i.carbs)}g carbs, ${maybe(i.fat)}g fat`,
        ),
      )}`;
    case "weekly_report":
      return `Weekly report ${block.weekStart} to ${block.weekEnd}: ${clean(block.headline)}; ${block.daysActive} days logged, ${block.mealsLogged} meals`;
    case "recipe_results":
      if (block.items.length === 0) return null;
      return `Recipes found: ${numbered(block.items.map((i) => clean(i.title)))}`;
    // A write card's line needs its row (describeWriteCard). The user's
    // answer to quick replies or a form arrives as their own message. The
    // rest are not cards the user reads as content.
    default:
      return null;
  }
}

/** One line for a stored block, or null when it gets none. */
export function describeShownBlock(block: CoachBlock): string | null {
  const line = lineFor(block);
  return line === null ? null : cutLine(line);
}

/**
 * Parses one stored `metadata.blocks` entry. A block saved under an older
 * schema may no longer parse: it gets no line, and the turn goes on.
 */
export function readStoredBlock(raw: unknown): CoachBlock | null {
  const parsed = coachBlockSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const type =
    typeof raw === "object" && raw !== null && "type" in raw
      ? String((raw as { type: unknown }).type).slice(0, 40)
      : typeof raw;
  // The type only: a block's contents can be the user's food or family.
  log.warn({ type }, "coach card record: stored block does not parse");
  return null;
}
