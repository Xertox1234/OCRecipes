/**
 * Fills a composed card's request from what was read for it. Pure.
 *
 * A figure or row with no value is dropped. The card is left out when that
 * empties a section, leaves one choice, leaves a button with nothing to act
 * on, or leaves nothing but words.
 */
import {
  COMPOSED_LIST_MAX_ROWS,
  COMPOSED_MAX_PEOPLE,
  composedCardBlockSchema,
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedLeaf,
  type ComposedListRow,
  type ComposedNamedRecipe,
  type ComposedPart,
  type ComposedRecipeRef,
} from "@shared/schemas/composed-card";
import type { LayoutFigure } from "@shared/schemas/coach-blocks";
import { containsUnsafeCoachAdvice } from "../../lib/ai-safety";
import { addCivilDays } from "../../lib/civil-date";
import { cutText } from "../../lib/cut-text";
import { roundQuantity } from "../grocery-generation";
import { readFigure } from "../layout-panel";
import { matchKey, pantryVerdict } from "../pantry-deduction";
import {
  CHOICE_SLOT,
  type ComposedButtonRequest,
  type ComposedLeafRequest,
  type ComposedPartRequest,
  type ComposedRefusal,
  type ComposedRequest,
} from "./request";
import {
  cardName,
  leavesOf,
  recipeKey,
  wholeOrNull,
  type ComposedSources,
  type RecipeSource,
} from "./sources";

/** How far ahead a button may plan a meal, as far as a plan is made. */
const PLAN_AHEAD_DAYS = 28;
/** A recipe's name inside a button's words. */
const LABEL_NAME_MAX = 60;

export type ComposedResult =
  | { block: ComposedCardBlock }
  | { refused: ComposedRefusal };

/** Carries a refusal out of the fill; never leaves this file. */
class Refused extends Error {
  constructor(readonly reason: ComposedRefusal) {
    super(reason);
  }
}

// ── Days in words ───────────────────────────────────────────────────

/** A civil date in words; UTC math, so no zone shifts it. */
const inWords = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  });

/** "today", "tomorrow", "yesterday", "Saturday", "Jan 3". */
function dayWords(date: string, today: string): string {
  if (date === today) return "today";
  if (date === addCivilDays(today, 1)) return "tomorrow";
  if (date === addCivilDays(today, -1)) return "yesterday";
  return date > addCivilDays(today, -7) && date < addCivilDays(today, 7)
    ? inWords(date, { weekday: "long" })
    : inWords(date, { month: "short", day: "numeric" });
}

// ── The fill ────────────────────────────────────────────────────────

interface Picked {
  /** The pick in a button's words. */
  words: string;
  /** Set for a recipe; chips are words only. */
  source?: RecipeSource;
}

interface Fill {
  request: ComposedRequest;
  from: ComposedSources;
  /** The recipe the amounts list shows, and the people it is worked out for. */
  needsKey: string | null;
  people: number | null;
  picks: Picked[];
  rowButtons: number;
}

const refOf = ({ recipe }: RecipeSource): ComposedRecipeRef => ({
  source: recipe.source,
  id: recipe.id,
});

/** For a part that shows the recipe's numbers: they need its name beside them. */
const namedOf = (source: RecipeSource): ComposedNamedRecipe => ({
  ...refOf(source),
  title: source.recipe.title,
});

const shortTitle = (source: RecipeSource) => {
  const { title } = source.recipe;
  return title.length <= LABEL_NAME_MAX
    ? title
    : `${cutText(title, LABEL_NAME_MAX - 1).trimEnd()}…`;
};

/** The first copy of each: a list shows a recipe once. */
const unique = <T>(items: readonly T[], key: (item: T) => unknown): T[] => [
  ...new Map(items.map((i) => [key(i), i])).values(),
];

const STATE = { covered: "have", unsure: "check", buy: "need" } as const;

/** The recipe's ingredients against the pantry, for the people it is for. */
function needsRows(f: Fill, source: RecipeSource) {
  const people = peopleFor(f, source);
  const scale = people && source.servings ? people / source.servings : 1;
  return (source.ingredients ?? []).map((item) => ({
    name: cardName(item.name),
    quantity: item.quantity,
    unit: item.unit && cutText(item.unit, 50),
    state:
      STATE[
        pantryVerdict(
          {
            quantity:
              item.quantity === null
                ? null
                : String(roundQuantity(item.quantity * scale)),
            unit: item.unit,
          },
          f.from.pantry.get(matchKey(item.name)) ?? [],
        )
      ],
  }));
}

/** The people a recipe is worked out for: the counter's, or its own servings. */
const peopleFor = (f: Fill, source: RecipeSource) =>
  (recipeKey(source.recipe) === f.needsKey ? f.people : null) ??
  source.servings;

function countNeeds(f: Fill, source: RecipeSource) {
  if (!source.ingredients) return null;
  const rows = needsRows(f, source);
  return {
    need: rows.filter((r) => r.state === "need").length,
    check: rows.filter((r) => r.state === "check").length,
  };
}

const figureUnit = (figure: LayoutFigure) =>
  figure.startsWith("calories") ? ("kcal" as const) : ("g" as const);

function readFigureFor(f: Fill, figure: LayoutFigure) {
  const { intake, today } = f.from;
  return intake && readFigure(figure, f.request.window, intake, today);
}

function rowButton(
  f: Fill,
  make: (id: string) => ComposedButton,
): ComposedButton {
  f.rowButtons += 1;
  return make(`row-${f.rowButtons}`);
}

function recipeRowButton(
  f: Fill,
  action: "open_recipe" | "start_cooking",
  recipe: ComposedRecipeRef,
): ComposedButton {
  const label = action === "open_recipe" ? "Open" : "Cook";
  return rowButton(f, (id) => ({
    id,
    action,
    options: [{ label, target: { recipe } }],
  }));
}

/** What a row's button can do; nothing without the recipe, or its steps. */
const rowAction = (
  action: "open_recipe" | "start_cooking" | undefined,
  source: RecipeSource | undefined,
) =>
  !action || !source || (action === "start_cooking" && !source.hasSteps)
    ? null
    : { action, recipe: refOf(source) };

function listRows(
  f: Fill,
  list: Exclude<
    Extract<ComposedLeafRequest, { part: "list" }>,
    { of: "needs" }
  >,
): ComposedListRow[] {
  const { from } = f;
  switch (list.of) {
    case "expiring_pantry":
      return from.expiring.map((item) => ({ kind: "pantry", ...item }));
    case "recipes":
      return unique(list.recipes, recipeKey).flatMap((ref) => {
        const source = from.recipes.get(recipeKey(ref));
        if (!source) return [];
        const button = rowAction(list.button, source);
        return [
          {
            kind: "recipe" as const,
            recipe: source.recipe,
            ...(button && {
              button: recipeRowButton(f, button.action, button.recipe),
            }),
          },
        ];
      });
    case "planned":
      return unique(list.ids, (id) => id).flatMap((id) => {
        const meal = from.planned.get(id);
        if (!meal) return [];
        const source =
          meal.recipeId === null
            ? undefined
            : from.recipes.get(
                recipeKey({ source: "mine", id: meal.recipeId }),
              );
        const button = rowAction(list.button, source);
        return [
          {
            kind: "planned" as const,
            name: cardName(meal.name),
            plannedDate: meal.plannedDate,
            mealType: meal.mealType,
            calories: wholeOrNull(meal.calories),
            ...(button && {
              button: recipeRowButton(f, button.action, button.recipe),
            }),
          },
        ];
      });
    case "logged":
      return (from.days.get(list.date) ?? [])
        .filter((m) => !list.mealType || m.mealType === list.mealType)
        .map((meal) => ({
          kind: "logged" as const,
          name: meal.name?.trim() ? cardName(meal.name) : null,
          loggedOn: list.date,
          mealType: meal.mealType,
          calories: wholeOrNull(meal.calories),
          protein: wholeOrNull(meal.protein),
          ...(list.button && {
            button: rowButton(f, (id) => ({
              id,
              action: "log_again" as const,
              options: [{ label: "Log again", target: { logIds: [meal.id] } }],
            })),
          }),
        }));
  }
}

function fillStat(
  f: Fill,
  leaf: Extract<ComposedLeafRequest, { part: "stat" }>,
): ComposedLeaf | null {
  if (leaf.recipe && leaf.fact) {
    const source = f.from.recipes.get(recipeKey(leaf.recipe));
    const value = source?.recipe[leaf.fact];
    if (!source || value == null) return null;
    const plain = {
      calories: { label: "Calories", unit: "kcal" },
      protein: { label: "Protein", unit: "g" },
      minutes: { label: "Time", unit: "min" },
    } as const;
    const { label, unit } = plain[leaf.fact];
    return {
      part: "stat",
      label: leaf.label ?? label,
      recipe: namedOf(source),
      value,
      unit,
    };
  }
  const read = leaf.figure && readFigureFor(f, leaf.figure);
  if (!read) return null;
  const label = leaf.label ?? read.label;
  const { value } = read;
  switch (value.kind) {
    case "scalar":
      return { part: "stat", label, value: value.value, unit: value.unit };
    case "ratio":
      return {
        part: "stat",
        label,
        value: value.value,
        goal: value.goal,
        unit: value.unit,
      };
    case "count":
      return {
        part: "stat",
        label,
        value: value.value,
        of: value.of,
        unit: "days",
      };
    default:
      return null;
  }
}

function fillLeaf(f: Fill, leaf: ComposedLeafRequest): ComposedLeaf | null {
  const { recipes, intake } = f.from;
  switch (leaf.part) {
    case "text": {
      if (leaf.text) return { part: "text", text: leaf.text };
      const read = leaf.figure && readFigureFor(f, leaf.figure);
      if (!read || read.value.kind !== "days") return null;
      const { dates, basis } = read.value;
      return {
        part: "days",
        label: leaf.label ?? read.label,
        dates,
        ...(basis && { basis }),
      };
    }
    case "stat":
      return fillStat(f, leaf);
    case "ring": {
      const read = readFigureFor(f, leaf.figure);
      if (read?.value.kind !== "ratio") return null;
      const { value, goal, unit } = read.value;
      return {
        part: "ring",
        label: leaf.label ?? read.label,
        value,
        goal,
        unit,
      };
    }
    case "chip":
      return { part: "chip", text: leaf.text };
    case "image": {
      const recipe = recipes.get(recipeKey(leaf.recipe))?.recipe;
      if (!recipe?.imageUrl) return null;
      return { part: "image", url: recipe.imageUrl, alt: recipe.title };
    }
    case "stepper":
      return f.people === null ? null : { part: "stepper", value: f.people };
    case "macro_bar": {
      if (leaf.recipe) {
        const source = recipes.get(recipeKey(leaf.recipe));
        if (!source?.macros) return null;
        return {
          part: "macro_bar",
          label: source.recipe.title,
          recipe: namedOf(source),
          ...source.macros,
        };
      }
      const [protein, carbs, fat] = (
        ["protein_avg", "carbs_avg", "fat_avg"] as const
      ).map((name) => {
        const value = readFigureFor(f, name)?.value;
        return value?.kind === "scalar" ? value.value : null;
      });
      if (protein === null || carbs === null || fat === null) return null;
      return { part: "macro_bar", label: "Daily average", protein, carbs, fat };
    }
    case "chart": {
      const read = readFigureFor(f, leaf.figure);
      if (!intake || read?.value.kind !== "series") return null;
      const macro = leaf.figure.replace(
        "_by_day",
        "",
      ) as keyof typeof intake.goals;
      return {
        part: "chart",
        label: leaf.label ?? read.label,
        unit: figureUnit(leaf.figure),
        startDate: read.value.startDate,
        points: read.value.points,
        goal: intake.goals[macro],
      };
    }
    case "choice": {
      const options = f.picks.flatMap(({ source }) => {
        if (!source) return [];
        const needs = countNeeds(f, source);
        return [
          {
            ...source.recipe,
            toBuy: needs?.need ?? null,
            toCheck: needs?.check ?? null,
          },
        ];
      });
      return {
        part: "choice",
        // A fact none of them states has nothing to compare.
        facts: [...new Set(leaf.facts)].filter((fact) =>
          options.some((o) => o[fact === "to_buy" ? "toBuy" : fact] !== null),
        ),
        options,
      };
    }
    case "choice_chips":
      return {
        part: "choice_chips",
        question: leaf.question,
        options: f.picks.map((p) => p.words),
      };
    case "list": {
      if (leaf.of === "needs") {
        const source = recipes.get(recipeKey(leaf.recipe));
        if (!source?.ingredients) return null;
        return {
          part: "needs",
          recipe: namedOf(source),
          servings: source.servings,
          people: peopleFor(f, source),
          rows: needsRows(f, source).slice(0, COMPOSED_LIST_MAX_ROWS),
        };
      }
      const rows = listRows(f, leaf).slice(0, COMPOSED_LIST_MAX_ROWS);
      return rows.length > 0 ? { part: "list", rows } : null;
    }
  }
}

/** A part the server fills with the user's data, not words or a control. */
const asksForData = (leaf: ComposedLeafRequest) =>
  !(
    leaf.part === "chip" ||
    leaf.part === "choice_chips" ||
    leaf.part === "stepper" ||
    (leaf.part === "text" && leaf.text)
  );
const HOLDS_NO_DATA = new Set<ComposedPart["part"]>([
  "text",
  "chip",
  "choice_chips",
  "stepper",
]);
const holdsData = (part: ComposedPart): boolean =>
  "parts" in part ? part.parts.some(holdsData) : !HOLDS_NO_DATA.has(part.part);

/** Asked for data and got none of it: the words around it say nothing. */
const cameUpEmpty = (
  asked: readonly ComposedPartRequest[],
  got: readonly ComposedPart[],
) => leavesOf(asked).some(asksForData) && !got.some(holdsData);

function fillPart(f: Fill, part: ComposedPartRequest): ComposedPart | null {
  if (!("parts" in part)) return fillLeaf(f, part);
  const inner = part.parts
    .map((p) => fillPart(f, p))
    .filter((p): p is ComposedPart => p !== null);
  if (part.part === "section") {
    if (inner.length === 0 || cameUpEmpty(part.parts, inner)) {
      throw new Refused("empty_section");
    }
  } else if (inner.length === 0) {
    return null;
  }
  // The reader allowed only the nestings the schema has, and filling changes
  // no part's kind of place; composedCardBlockSchema checks the result.
  return { ...part, parts: inner } as ComposedPart;
}

/** What the user can pick on this card, once what can't be shown is gone. */
function readPicks(request: ComposedRequest, from: ComposedSources): Picked[] {
  const picker = leavesOf(request.parts).find(
    (l) => l.part === "choice" || l.part === "choice_chips",
  );
  if (!picker) return [];
  const picks: Picked[] =
    picker.part === "choice"
      ? unique(picker.recipes, recipeKey).flatMap((ref) => {
          const source = from.recipes.get(recipeKey(ref));
          return source ? [{ words: shortTitle(source), source }] : [];
        })
      : unique(picker.options, (o) => o.toLowerCase()).map((words) => ({
          words,
        }));
  if (picks.length < 2) throw new Refused("choice_gone");
  return picks;
}

// ── Buttons ─────────────────────────────────────────────────────────

const VIEW_LABELS = {
  today: "Open today",
  week: "Open your week",
  groceries: "Open groceries",
  pantry: "Open pantry",
} as const;

/** The recipes a button acts on: the one it names, or every choice. */
function buttonRecipes(
  f: Fill,
  recipe: "choice" | ComposedRecipeRef,
): RecipeSource[] {
  const found =
    recipe === "choice"
      ? f.picks.map((p) => p.source)
      : [f.from.recipes.get(recipeKey(recipe))];
  return found.map((source) => {
    if (!source) throw new Refused("button_gone");
    return source;
  });
}

const MEAL_WORDS = /^(breakfast|lunch|dinner|snack)s?$/i;

function askOption(text: string, pick: Picked | undefined) {
  if (!pick) return { label: text, target: { message: text } };
  if (!text.includes(CHOICE_SLOT)) {
    return { label: text, target: { message: `${text}: ${pick.words}` } };
  }
  // "Breakfast" on a chip is "breakfast" in a sentence. Any other word stays as
  // it is: it may be a name, or letters ("Italian", "BBQ").
  const label = text.replaceAll(CHOICE_SLOT, (_slot, at: number) =>
    at > 0 && MEAL_WORDS.test(pick.words)
      ? pick.words.toLowerCase()
      : pick.words,
  );
  return { label, target: { message: label } };
}

/**
 * One button, its words written here from what was looked up. Null when it
 * has nothing to do and nothing on the card could change that.
 */
function fillButton(
  f: Fill,
  b: ComposedButtonRequest,
  id: "main" | "second",
): ComposedButton | null {
  const { today, days } = f.from;
  switch (b.action) {
    case "open_recipe":
    case "start_cooking": {
      const sources = buttonRecipes(f, b.recipe);
      const cook = b.action === "start_cooking";
      if (cook && sources.some((s) => !s.hasSteps)) {
        throw new Refused("button_gone");
      }
      const plain = cook ? "Start cooking" : "Open recipe";
      const verb = cook ? "Cook" : "Open";
      return {
        id,
        action: b.action,
        options: sources.map((s) => ({
          label: b.recipe === "choice" ? `${verb} ${shortTitle(s)}` : plain,
          target: { recipe: refOf(s) },
        })),
      };
    }
    case "open_view":
      return {
        id,
        action: b.action,
        options: [{ label: VIEW_LABELS[b.view], target: { view: b.view } }],
      };
    case "open_day":
      // The chat has no day to come.
      if (b.date > today) throw new Refused("bad_day");
      return {
        id,
        action: b.action,
        options: [
          {
            label: `Go to ${dayWords(b.date, today)}`,
            target: { date: b.date },
          },
        ],
      };
    case "plan_recipe": {
      const { date, mealType } = b;
      if (date < today || date > addCivilDays(today, PLAN_AHEAD_DAYS)) {
        throw new Refused("bad_day");
      }
      const day = dayWords(date, today);
      const when = `${mealType} ${/^to/.test(day) ? day : `on ${day}`}`;
      return {
        id,
        action: b.action,
        options: buttonRecipes(f, b.recipe).map((s) => ({
          label: `Plan ${shortTitle(s)} for ${when}`,
          target: { recipe: refOf(s), date, mealType },
        })),
      };
    }
    case "add_to_groceries": {
      const sources = buttonRecipes(f, b.recipe);
      const options = sources.map((s) => {
        const needs = countNeeds(f, s);
        if (!needs) throw new Refused("button_gone");
        // As on the plan card, an item the pantry can't be judged on is
        // bought: leaving out one that is needed costs more.
        const buy = needs.need + needs.check;
        const target = { recipe: refOf(s) };
        return buy === 0
          ? { label: "Nothing to buy", off: true as const, target }
          : {
              label: `Add ${buy} ${buy === 1 ? "item" : "items"} to groceries`,
              target,
            };
      });
      // Another pick can give it something to do, or more people for the
      // recipe the counter belongs to.
      const counts =
        f.people !== null &&
        sources.some((s) => recipeKey(s.recipe) === f.needsKey);
      if (!counts && options.every((o) => o.off)) return null;
      return { id, action: b.action, options };
    }
    case "log_again": {
      const logIds = (days.get(b.date) ?? [])
        .filter((m) => m.mealType === b.mealType)
        .map((m) => m.id)
        .slice(0, COMPOSED_LIST_MAX_ROWS);
      if (logIds.length === 0) throw new Refused("button_gone");
      const day = dayWords(b.date, today);
      return {
        id,
        action: b.action,
        options: [
          { label: `Log ${b.mealType} from ${day} again`, target: { logIds } },
        ],
      };
    }
    case "ask_coach":
      return {
        id,
        action: b.action,
        options:
          f.picks.length > 0
            ? f.picks.map((pick) => {
                const option = askOption(b.text, pick);
                // The reply's screen saw the model's sentence and its chips
                // apart. A recipe's title is not the model's.
                if (
                  !pick.source &&
                  // The screen stops at punctuation, so also without it.
                  [
                    option.target.message,
                    option.target.message.replace(/[^\p{L}\p{N}'’]+/gu, " "),
                  ].some(containsUnsafeCoachAdvice)
                ) {
                  throw new Refused("unsafe_words");
                }
                return option;
              })
            : [askOption(b.text, undefined)],
      };
  }
}

// ── The card ────────────────────────────────────────────────────────

/** Where the counter starts; null when the card has none that could work. */
function readPeople(
  request: ComposedRequest,
  needs: RecipeSource | undefined,
): number | null {
  const stepper = leavesOf(request.parts).find((l) => l.part === "stepper");
  // With no servings to scale from, the amounts can't follow it.
  if (!stepper || !needs?.ingredients || !needs.servings) return null;
  return (
    stepper.people ??
    Math.min(Math.max(Math.round(needs.servings), 1), COMPOSED_MAX_PEOPLE)
  );
}

export function fillComposedCard(
  request: ComposedRequest,
  from: ComposedSources,
): ComposedResult {
  try {
    const needsList = leavesOf(request.parts).find(
      (l) => l.part === "list" && l.of === "needs",
    );
    const needsKey =
      needsList?.part === "list" && needsList.of === "needs"
        ? recipeKey(needsList.recipe)
        : null;
    const f: Fill = {
      request,
      from,
      needsKey,
      people: readPeople(
        request,
        needsKey === null ? undefined : from.recipes.get(needsKey),
      ),
      picks: readPicks(request, from),
      rowButtons: 0,
    };
    const parts = request.parts
      .map((p) => fillPart(f, p))
      .filter((p): p is ComposedPart => p !== null);
    // Words alone are the reply's job; a question with chips is a card.
    if (
      cameUpEmpty(request.parts, parts) ||
      !(parts.some(holdsData) || f.picks.length > 0)
    ) {
      throw new Refused("nothing_to_show");
    }
    const buttons = request.buttons.flatMap((b, i) => {
      const button = fillButton(f, b, i === 0 ? "main" : "second");
      return button ? [button] : [];
    });
    const parsed = composedCardBlockSchema.safeParse({
      type: "composed_card",
      title: request.title,
      date: from.today,
      parts,
      buttons,
    });
    // A saved card that doesn't parse is lost whole, so it isn't saved.
    if (!parsed.success) throw new Refused("over_schema");
    return { block: parsed.data };
  } catch (err) {
    if (err instanceof Refused) return { refused: err.reason };
    throw err;
  }
}
