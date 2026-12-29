/**
 * Line stage 4: what a save card's row says, and when Save may show. The
 * row's own words count as seen, so a card whose row can name everything it
 * would save arrives closed; any other starts open at what has to be seen.
 * Pure, so Vitest covers it. Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 5.
 */
import { COMMON_ALLERGENS } from "@/constants/dietary-options";
import type { SlideToLogState } from "@/components/kit/SlideToLog";
import {
  foodCounts,
  foodTotal,
  goalsSummary,
  groceryKept,
  pantryKept,
  pantryRowAmount,
  planKept,
  planNoun,
  planShoppingOn,
  remindersSummary,
} from "@shared/lib/coach-write-card-math";
import { mealEstimateRange } from "@shared/lib/meal-estimate";
import type {
  AllergyCardEdits,
  FamilyCardEdits,
  FamilyCardPayload,
  FoodCardEdits,
  FoodCardPayload,
  GoalsCardEdits,
  GoalsCardPayload,
  GroceryCardEdits,
  GroceryCardPayload,
  PantryCardEdits,
  PantryCardPayload,
  PlanCardEdits,
  PlanCardPayload,
  RemindersCardEdits,
  RemindersCardPayload,
  WriteCardBlock,
  WriteCardEdits,
  WriteCardKind,
} from "@shared/schemas/coach-write-cards";
import { saveCardTitle, type SaveCardView } from "./save-card-utils";
import { dayChipLabel, mealChipLabel, planDayLabel } from "./write-card-utils";

/** The most the row's title can hold and still be read at a glance. */
const ROW_MAX = 44;

/** Each kind's part that shows everything it saves. */
export const MAIN_PART: Record<WriteCardKind, { id: string; title: string }> = {
  food: { id: "foods", title: "Foods" },
  grocery: { id: "items", title: "Items" },
  plan: { id: "meals", title: "Meals" },
  pantry: { id: "changes", title: "Changes" },
  goals: { id: "goals", title: "Daily goals" },
  allergy: { id: "severity", title: "How severe is it?" },
  family: { id: "severity", title: "How severe is it?" },
  reminders: { id: "reminders", title: "Which ones" },
};

/** "1,200" on every phone: the row reads the number back out of its words. */
const bigNumber = (n: number) => n.toLocaleString("en-US");

const NOTHING = "Nothing selected";

const withAmount = (name: string, amount: string) =>
  amount ? `${name} (${amount})` : name;

const upperFirst = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** What the card would save, one by one; null for a kind with a heading. */
function rowNames(
  block: WriteCardBlock,
  edits: WriteCardEdits,
): string[] | null {
  switch (block.kind) {
    case "food": {
      const p = block.payload as FoodCardPayload;
      return foodCounts(p, edits as FoodCardEdits).flatMap((n, i) =>
        n === 0
          ? []
          : // A photo's foods are portions, not counted pieces.
            [
              p.fromPhoto && n === 1
                ? p.items[i].name
                : `${n} ${p.items[i].name}`,
            ],
      );
    }
    case "grocery":
      return groceryKept(
        block.payload as GroceryCardPayload,
        edits as GroceryCardEdits,
      ).map((it) =>
        withAmount(it.name, [it.quantity, it.unit].filter(Boolean).join(" ")),
      );
    case "plan":
      return planKept(
        block.payload as PlanCardPayload,
        edits as PlanCardEdits,
      ).map((row) => row.recipe.title);
    case "pantry":
      return pantryKept(
        block.payload as PantryCardPayload,
        edits as PantryCardEdits,
      ).map((row, i) => {
        const words = withAmount(
          `${row.action} ${row.name}`,
          pantryRowAmount(row),
        );
        return i === 0 ? upperFirst(words) : words;
      });
    case "goals":
    case "allergy":
    case "family":
    case "reminders":
      return null;
  }
}

/** As many names as fit, always whole, then how many are left. */
function nameList(names: string[]): string {
  if (names.length === 0) return NOTHING;
  const all = names.join(", ");
  if (all.length <= ROW_MAX) return all;
  let shown = 1;
  while (names.slice(0, shown + 1).join(", ").length <= ROW_MAX) shown++;
  const left = names.length - shown;
  const words = names.slice(0, shown).join(", ");
  return left > 0 ? `${words} and ${left} more` : words;
}

function rowDetail(block: WriteCardBlock, edits: WriteCardEdits): string {
  switch (block.kind) {
    case "food": {
      const p = block.payload as FoodCardPayload;
      const e = edits as FoodCardEdits;
      const when = `${mealChipLabel(e.mealType ?? p.mealType)} · ${dayChipLabel(e.day ?? p.day)}`;
      if (!p.fromPhoto) return `${bigNumber(foodTotal(p, e))} cal · ${when}`;
      const { low, high } = mealEstimateRange(p, e);
      const nothing = foodCounts(p, e).every((n) => n === 0);
      return `${nothing ? "" : `About ${bigNumber(low)} to ${bigNumber(high)} cal · `}${when}\nEstimated from your photo`;
    }
    case "grocery": {
      const p = block.payload as GroceryCardPayload;
      return `To ${listName((edits as GroceryCardEdits).listId, p)}`;
    }
    case "plan": {
      const p = block.payload as PlanCardPayload;
      const e = edits as PlanCardEdits;
      const kept = planKept(p, e);
      if (kept.length === 0) return "";
      const meals = fits(rowNames(block, edits) ?? [])
        ? kept.map(
            (r) =>
              `${mealChipLabel(r.mealType)} ${planDayLabel(r.plannedDate)}`,
          )
        : [planNoun(kept)];
      if (!planShoppingOn(p, e)) return meals.join(" · ");
      const list = p.shopping
        ? `, to ${listName(e.shoppingListId, p.shopping)}`
        : "";
      return [...meals, `Adds the shopping too${list}`].join(" · ");
    }
    case "pantry":
      return "For your pantry";
    case "goals":
      return goalsSummary(
        block.payload as GoalsCardPayload,
        edits as GoalsCardEdits,
      );
    case "allergy": {
      const { severity } = edits as AllergyCardEdits;
      return severity ? upperFirst(severity) : "Choose how severe";
    }
    case "family": {
      const { allergens } = block.payload as FamilyCardPayload;
      const { severities } = edits as FamilyCardEdits;
      if (allergens.length === 0) return "No allergies listed";
      return allergens
        .map((id, i) =>
          withAmount(
            COMMON_ALLERGENS.find((a) => a.id === id)?.name ?? id,
            severities?.[i] ?? "",
          ),
        )
        .join(", ");
    }
    case "reminders":
      return remindersSummary(
        block.payload as RemindersCardPayload,
        edits as RemindersCardEdits,
      );
  }
}

/** The list picked, or the one the card came with. */
function listName(
  picked: number | "new" | undefined,
  card: {
    lists: { id: number; title: string }[];
    defaultListId: number | null;
    newListName: string;
  },
): string {
  const id = picked ?? card.defaultListId;
  return (
    card.lists.find((l) => l.id === id)?.title ??
    `a new list, ${card.newListName}`
  );
}

const fits = (names: string[]) =>
  names.length > 0 && names.join(", ").length <= ROW_MAX;

/** What the card would save, in words, with today's edits. */
export function saveCardRow(
  block: WriteCardBlock,
  edits: WriteCardEdits,
): { title: string; detail: string } {
  const names = rowNames(block, edits);
  return {
    title: names
      ? nameList(names)
      : saveCardTitle(block.kind, block.payload, edits),
    detail: rowDetail(block, edits),
  };
}

/** Whether the row alone shows everything Save would do. */
export function rowSaysItAll(
  block: WriteCardBlock,
  edits: WriteCardEdits,
): boolean {
  const names = rowNames(block, edits);
  if (names === null) {
    // A person with no allergies has nothing to choose.
    return (
      block.kind === "family" &&
      (block.payload as FamilyCardPayload).allergens.length === 0
    );
  }
  if (!fits(names)) return false;
  if (block.kind === "pantry") {
    return pantryKept(
      block.payload as PantryCardPayload,
      edits as PantryCardEdits,
    ).every((row) => row.action !== "remove" && !row.all);
  }
  if (block.kind === "plan") {
    return planKept(
      block.payload as PlanCardPayload,
      edits as PlanCardEdits,
    ).every((row) => !row.alreadyPlanned);
  }
  return true;
}

/**
 * Where it starts, and what has to be seen before Save. From the card as it
 * came, so an edit never moves it.
 */
export function saveCardStart(block: WriteCardBlock): {
  start: "row" | { part: string };
  needsSeen: string[];
} {
  if (rowSaysItAll(block, {})) return { start: "row", needsSeen: [] };
  const { id } = MAIN_PART[block.kind];
  return { start: { part: id }, needsSeen: [id] };
}

/** The handle: at the end while it saves and while its tick shows, else home. */
export function slideState(s: {
  view: SaveCardView;
  saving: boolean;
  holding: boolean;
}): SlideToLogState {
  if (s.holding) return "logged";
  return s.view === "open" && s.saving ? "saving" : "ready";
}
