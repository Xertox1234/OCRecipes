/** Pure helpers for ComposedCard.tsx: its words, amounts and button labels. */
import type { ChartPoint } from "@/components/kit";
import { formatStat } from "@/components/kit/display-utils";
import { ownAmount, scaleIngredientQuantity } from "@/lib/serving-scale";
import { unitLabel } from "@shared/lib/grocery-amount";
import type {
  ComposedButton,
  ComposedCardBlock,
  ComposedFact,
  ComposedLeaf,
  ComposedListRow,
  ComposedNamedRecipe,
  ComposedPart,
  ComposedRecipeRef,
} from "@shared/schemas/composed-card";
import type { ComposedNeedsNow } from "@shared/schemas/composed-tap";

type Leaf<P extends ComposedLeaf["part"]> = Extract<ComposedLeaf, { part: P }>;
export type NeedsPart = Leaf<"needs">;
type NeedRow = NeedsPart["rows"][number];
type ChoiceOption = Leaf<"choice">["options"][number];

/** A server list shows this many rows, then "Show all". */
export const LIST_ROWS_SHOWN = 8;

export const UNITS = {
  kcal: { shown: "cal", spoken: "calories" },
  g: { shown: "g", spoken: "grams" },
  min: { shown: "min", spoken: "minutes" },
  days: { shown: "days", spoken: "days" },
} as const;

// ── Days ────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

/** Civil dates in UTC math, so no zone shifts them. */
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const daysBetween = (from: string, to: string) =>
  Math.round((at(to) - at(from)) / DAY_MS);
const addDays = (iso: string, days: number) =>
  new Date(at(iso) + days * DAY_MS).toISOString().slice(0, 10);
const inWords = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(at(iso)).toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  });

/** "Saturday" within a week of today, else "Jan 3". */
const plainDay = (iso: string, today: string) =>
  Math.abs(daysBetween(today, iso)) < 7
    ? inWords(iso, { weekday: "long" })
    : inWords(iso, { month: "short", day: "numeric" });

/** "Today", "Tomorrow", "Yesterday", "Saturday", "Jan 3". */
export function dayName(iso: string, today: string): string {
  const near = { "0": "Today", "1": "Tomorrow", "-1": "Yesterday" }[
    String(daysBetween(today, iso))
  ];
  return near ?? plainDay(iso, today);
}

/** For what was still to come: "Saturday" is never one that has passed. */
const comingDay = (iso: string, today: string) =>
  daysBetween(today, iso) < -1
    ? inWords(iso, { month: "short", day: "numeric" })
    : dayName(iso, today);

/** "As of Tuesday" once the card's day is over: its numbers stay as they were. */
export function asOf(date: string, today: string): string | null {
  return date === today ? null : `As of ${plainDay(date, today)}`;
}

export function chartPoints(part: Leaf<"chart">): ChartPoint[] {
  // Past a week a weekday comes twice.
  const week = part.points.length <= 7;
  return part.points.map((value, i) => {
    const day = addDays(part.startDate, i);
    return {
      label: inWords(
        day,
        week ? { weekday: "short" } : { month: "short", day: "numeric" },
      ),
      spoken: inWords(
        day,
        week ? { weekday: "long" } : { month: "long", day: "numeric" },
      ),
      value,
    };
  });
}

// ── Rows ────────────────────────────────────────────────────────────

export interface RowWords {
  title: string;
  detail?: string;
  value?: string;
  spoken?: string;
}

const both = (facts: (readonly [string, string] | null | false)[]) => {
  const said = facts.filter((f): f is readonly [string, string] => !!f);
  return {
    shown: said.map(([shown]) => shown).join(" · "),
    spoken: said.map(([, spoken]) => spoken).join(", "),
  };
};

const calories = (v: number | null, after = "") =>
  v !== null &&
  ([
    `${formatStat(v)} cal${after}`,
    `${formatStat(v)} calories${after}`,
  ] as const);

const sentence = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);

export function listRowWords(row: ComposedListRow, today: string): RowWords {
  const withDetail = (title: string, facts: Parameters<typeof both>[0]) => {
    const { shown, spoken } = both(facts);
    return shown
      ? { title, detail: shown, spoken: `${title}, ${spoken}` }
      : { title };
  };
  switch (row.kind) {
    case "recipe": {
      const { title, minutes, calories: cal } = row.recipe;
      return withDetail(title, [
        minutes !== null && [`${minutes} min`, `${minutes} minutes`],
        calories(cal, " a serving"),
      ]);
    }
    case "pantry": {
      const day = comingDay(row.expiresOn, today);
      return {
        title: sentence(row.name),
        value: day,
        spoken: `${row.name}, use by ${day}`,
      };
    }
    case "planned": {
      const day = `${comingDay(row.plannedDate, today)}, ${row.mealType}`;
      return withDetail(row.name, [[day, day], calories(row.calories)]);
    }
    case "logged": {
      const day = [dayName(row.loggedOn, today), row.mealType]
        .filter(Boolean)
        .join(", ");
      const { protein } = row;
      return withDetail(row.name ?? "Logged item", [
        [day, day],
        calories(row.calories),
        protein !== null && [
          `${formatStat(protein)} g protein`,
          `${formatStat(protein)} grams of protein`,
        ],
      ]);
    }
  }
}

const NEED_WORDS = {
  have: "Have it",
  need: "Need it",
  check: "Check",
} as const;
const NEED_SPOKEN = {
  have: "have it",
  need: "need it",
  check: "check if you have enough",
} as const;

/** One ingredient, its amount for `people`. */
export function needRowWords(
  row: NeedRow,
  part: NeedsPart,
  people: number | null,
): RowWords {
  const title = [amountFor(row, part, people), row.name]
    .filter(Boolean)
    .join(" ");
  // The server worked the word out for its own number of people.
  return people === part.people
    ? {
        title,
        value: NEED_WORDS[row.state],
        spoken: `${title}, ${NEED_SPOKEN[row.state]}`,
      }
    : { title };
}

function amountFor(row: NeedRow, part: NeedsPart, people: number | null) {
  if (row.quantity === null) return row.unit;
  const ratio = people && part.servings ? people / part.servings : 1;
  const { scaled: rounded } = scaleIngredientQuantity(row.quantity, ratio);
  // Rounded to "0", it would say to leave the ingredient out.
  const scaled = rounded === "0" && row.quantity > 0 ? "under 1/8" : rounded;
  const amount =
    ratio === 1 || scaled === null
      ? ownAmount(row.quantity, scaled ?? "")
      : scaled;
  return row.unit
    ? // One or many goes by the amount shown: 1.005 cups reads "1 cup".
      `${amount} ${unitLabel(row.unit, amount === "1" ? 1 : Math.max(row.quantity * ratio, 1))}`
    : amount;
}

// ── Choices ─────────────────────────────────────────────────────────

const FACT_LABELS: Record<ComposedFact, string> = {
  calories: "Calories",
  protein: "Protein",
  minutes: "Time",
  to_buy: "To buy",
};

export function choiceFacts(option: ChoiceOption, facts: ComposedFact[]) {
  return facts.map((fact) => {
    const label = FACT_LABELS[fact];
    const [value, spoken] = factWords(option, fact) ?? [
      "–",
      `${label} not known`,
    ];
    return { label, value, spoken };
  });
}

function factWords(
  o: ChoiceOption,
  fact: ComposedFact,
): [string, string] | null {
  switch (fact) {
    case "calories":
      return o.calories === null
        ? null
        : [formatStat(o.calories), `${formatStat(o.calories)} calories`];
    case "protein":
      return o.protein === null
        ? null
        : [
            `${formatStat(o.protein)} g`,
            `${formatStat(o.protein)} grams of protein`,
          ];
    case "minutes":
      return o.minutes === null
        ? null
        : [`${o.minutes} min`, `${o.minutes} minutes`];
    case "to_buy":
      return toBuyWords(o.toBuy, o.toCheck ?? 0);
  }
}

function toBuyWords(
  buy: number | null,
  check: number,
): [string, string] | null {
  if (buy === null) return null;
  const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;
  if (check === 0) {
    return buy === 0
      ? ["Nothing", "nothing to buy"]
      : [items(buy), `${items(buy)} to buy`];
  }
  // Some the pantry may not hold enough of: between the two.
  return [
    `${buy}–${items(buy + check)}`,
    `${buy === 0 ? "nothing" : items(buy)} to buy, ${items(check)} to check`,
  ];
}

// ── Buttons ─────────────────────────────────────────────────────────

/** What the card as it stands now changes about a button. */
export interface CardNow {
  card: ComposedCardBlock;
  today: string;
  /** Which choice is picked. */
  choice: number;
  /** The counter; null on a card without one. */
  people: number | null;
  /** The ingredients read again for `people`. */
  needsNow?: ComposedNeedsNow;
}

/** What a tap names; the server looks the rest up in the saved card. */
export interface ComposedTap {
  buttonId: ComposedButton["id"];
  choice: number;
  people: number | null;
}

/** Which of a button's entries the pick means; the server counts the same. */
export const optionNow = (button: ComposedButton, choice: number): number =>
  button.options.length > 1 ? choice : 0;

/** Every part that isn't there only to hold others. */
export function leavesOf(parts: readonly ComposedPart[]): ComposedLeaf[] {
  return parts.flatMap((p) => ("parts" in p ? leavesOf(p.parts) : [p]));
}

const sameRecipe = (a: ComposedRecipeRef, b: ComposedRecipeRef) =>
  a.id === b.id && a.source === b.source;

/** What the server counted for this recipe was for other people than now. */
export function peopleMoved(
  card: ComposedCardBlock,
  people: number | null,
  recipe: ComposedRecipeRef,
): boolean {
  if (people === null) return false;
  return leavesOf(card.parts).some(
    (p) =>
      p.part === "needs" && sameRecipe(p.recipe, recipe) && people !== p.people,
  );
}

/** The ingredients the people counter scales; undefined without both. */
export function countedNeeds(card: ComposedCardBlock): NeedsPart | undefined {
  const leaves = leavesOf(card.parts);
  if (!leaves.some((p) => p.part === "stepper")) return undefined;
  return leaves.find((p) => p.part === "needs");
}

/**
 * The chat's own action for a button that opens or cooks a recipe; null for
 * any other button.
 */
export function recipeAction(
  button: ComposedButton,
  { card, choice, people }: CardNow,
): Record<string, unknown> | null {
  if (button.action !== "open_recipe" && button.action !== "start_cooking") {
    return null;
  }
  const { recipe } = button.options[optionNow(button, choice)].target;
  const params = {
    recipeId: recipe.id,
    recipeType: recipe.source === "mine" ? "mealPlan" : "community",
  };
  if (button.action === "open_recipe") {
    return { type: "navigate", screen: "FeaturedRecipeDetail", params };
  }
  const counted = countedNeeds(card);
  return {
    type: "navigate",
    screen: "CookMode",
    params: {
      ...params,
      title: recipesOn(card).find((r) => sameRecipe(r, recipe))?.title ?? "",
      // The counter is this recipe's; another one keeps its own amounts.
      servings: counted && sameRecipe(counted.recipe, recipe) ? people : null,
    },
  };
}

/** Every recipe the card's parts name. */
const recipesOn = (card: ComposedCardBlock): ComposedNamedRecipe[] =>
  leavesOf(card.parts).flatMap((p) => {
    if (p.part === "choice") return p.options;
    if (p.part === "list") {
      return p.rows.flatMap((r) => (r.kind === "recipe" ? [r.recipe] : []));
    }
    return "recipe" in p && p.recipe ? [p.recipe] : [];
  });

/**
 * The card is about one recipe and shows its name, so a figure need not
 * repeat it on screen. Screen readers still hear whose it is.
 */
export function namedOnCard(card: ComposedCardBlock): boolean {
  const leaves = leavesOf(card.parts);
  const [first, ...rest] = recipesOn(card);
  return (
    first !== undefined &&
    rest.every((r) => sameRecipe(r, first)) &&
    (card.title === first.title ||
      leaves.some((p) => p.part !== "stat" && "recipe" in p && !!p.recipe))
  );
}

/** A button's words and whether it can be used, as the card stands. */
export function buttonNow(
  button: ComposedButton,
  now: CardNow,
): { label: string; off: boolean } {
  // One set of words for each choice, or one for all of them.
  const index = optionNow(button, now.choice);
  const option = button.options[index];
  if (!option) return { label: "", off: true };
  const { needsNow } = now;
  if (
    button.action === "add_to_groceries" &&
    peopleMoved(now.card, now.people, button.options[index].target.recipe)
  ) {
    return needsNow
      ? { label: needsNow.groceries.label, off: !!needsNow.groceries.off }
      : // The count in the card's words was for another number of people.
        { label: "Add to groceries", off: false };
  }
  const past =
    button.action === "plan_recipe" &&
    button.options[index].target.date < now.today;
  return {
    label: dayMoved(button, option.label, now),
    off: !!option.off || past,
  };
}

const NEAR = { yesterday: -1, today: 0, tomorrow: 1 } as const;
const WEEKDAYS = "Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday";
/** The day a label ends in, as the server writes it. */
const LAST_DAY = new RegExp(
  `(?:\\bon )?\\b(yesterday|today|tomorrow|${WEEKDAYS})( again)?$`,
);

/** The day a word meant when the card was made. */
function dayMeant(button: ComposedButton, word: string, made: string): string {
  if (button.action === "open_day") return button.options[0].target.date;
  if (button.action === "plan_recipe") return button.options[0].target.date;
  if (word in NEAR) return addDays(made, NEAR[word as keyof typeof NEAR]);
  // A meal logged in the week before the card.
  const back =
    [1, 2, 3, 4, 5, 6].find(
      (n) => inWords(addDays(made, -n), { weekday: "long" }) === word,
    ) ?? 0;
  return addDays(made, -back);
}

/**
 * The server's "for dinner today" is wrong once the card's day is over, and
 * "Tuesday" is another one a week later: the same day, named from today.
 */
function dayMoved(button: ComposedButton, label: string, now: CardNow): string {
  if (!["plan_recipe", "open_day", "log_again"].includes(button.action)) {
    return label;
  }
  return label.replace(LAST_DAY, (_all, word: string, again = "") => {
    const date = dayMeant(button, word, now.card.date);
    const planned = button.action === "plan_recipe";
    const day = (planned ? comingDay : dayName)(date, now.today);
    const near = day.toLowerCase();
    const said = near in NEAR ? near : planned ? `on ${day}` : day;
    return `${said}${again}`;
  });
}
