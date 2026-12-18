import type { CoachWriteCard, CoachWriteCardSavedRefs } from "@shared/schema";
import { COOKING_OIL, oilTeaspoons } from "@shared/lib/meal-estimate";
import {
  WRITE_CARD_EDITS_SCHEMAS,
  type FoodCardPayload,
  type GroceryCardPayload,
  type PlanCardPayload,
  type WriteCardKind,
  type WriteCardPayload,
} from "@shared/schemas/coach-write-cards";
import type { z } from "zod";
import {
  foodCounts,
  groceryKept,
  mealLabel,
  planKept,
  planShoppingOn,
} from "@shared/lib/coach-write-card-math";
import type { WriteCardTx } from "../../storage/coach-write-cards";
import type { AfterCommit } from "../../storage/meal-plan-recipes-crud";
import { buildFoodPayload, performFoodSave, revertFoodSave } from "./food";
import {
  buildGroceryPayload,
  performGrocerySave,
  revertGrocerySave,
} from "./grocery";
import {
  buildPantryPayload,
  describePantry,
  performPantrySave,
  revertPantrySave,
} from "./pantry";
import {
  buildPlanPayload,
  performPlanSave,
  planShoppingList,
  revertPlanSave,
} from "./plan";
import {
  buildAllergyPayload,
  describeAllergy,
  performAllergySave,
  revertAllergySave,
} from "./allergy";
import {
  buildGoalsPayload,
  describeGoals,
  performGoalsSave,
  revertGoalsSave,
} from "./goals";
import {
  buildRemindersPayload,
  describeReminders,
  performRemindersSave,
  revertRemindersSave,
} from "./reminders";
import {
  buildFamilyAllergyPayload,
  buildFamilyPayload,
  describeFamily,
  performFamilySave,
  revertFamilySave,
} from "./family";
import { readCardPayload } from "./payload";
import type { WriteCardProposal } from "./tool-args";

type EditsFor<K extends WriteCardKind> = z.infer<
  (typeof WRITE_CARD_EDITS_SCHEMAS)[K]
>;
type ProposalFor<K extends WriteCardKind> = Extract<
  WriteCardProposal,
  { kind: K }
>;

export interface BuildContext {
  userId: string;
  tz: string;
  now: Date;
}
export interface SaveContext extends BuildContext {
  afterCommit?: AfterCommit;
}

/** Everything the server does per card kind, in one place. */
export interface WriteCardHandlers<K extends WriteCardKind> {
  build(p: ProposalFor<K>, ctx: BuildContext): Promise<WriteCardPayload>;
  /** Receives edits already parsed with the kind's strict schema. */
  save(
    tx: WriteCardTx,
    card: CoachWriteCard,
    edits: EditsFor<K>,
    ctx: SaveContext,
  ): Promise<CoachWriteCardSavedRefs>;
  revert(
    tx: WriteCardTx,
    card: CoachWriteCard,
    afterCommit?: AfterCommit,
  ): Promise<void>;
  /** The prompt line body for the live card; null when its payload no longer parses. */
  describe(card: CoachWriteCard, edits: EditsFor<K>): string | null;
}

const fmt = (n: number) => String(Math.round(n));

export function describeFood(p: FoodCardPayload, e: EditsFor<"food">): string {
  const counts = foodCounts(p, e);
  const items = p.items
    .map(
      (it, i) =>
        `${counts[i]} × ${it.name} (${fmt(it.perUnit.calories)} cal each)`,
    )
    .join(", ");
  // A meal photo's whole-meal portion and cooking oil (Coach v2 estimate).
  const portion =
    e.portion !== undefined && e.portion !== 1
      ? `; ${e.portion} × the whole meal`
      : "";
  const tsp = oilTeaspoons(e.cookingOil);
  const oil =
    tsp > 0
      ? `; plus ${tsp} tsp cooking oil (${fmt(COOKING_OIL.perTeaspoon.calories)} cal each)`
      : "";
  return `${items}${portion}${oil}; ${mealLabel(e.mealType ?? p.mealType)}; ${e.day ?? p.day}`;
}

function describeGrocery(
  p: GroceryCardPayload,
  e: EditsFor<"grocery">,
): string {
  const kept = new Set(groceryKept(p, e));
  const items = p.items
    .map((it) => {
      const amount = [it.quantity, it.unit].filter(Boolean).join(" ");
      return `${it.name}${amount ? ` (${amount})` : ""} — ${kept.has(it) ? "ticked" : "unticked"}`;
    })
    .join("; ");
  const choice = e.listId ?? p.defaultListId ?? "new";
  const list =
    choice === "new"
      ? `a new list "${p.newListName}"`
      : (p.lists.find((l) => l.id === choice)?.title ?? "a list");
  return `${items}; list: ${list}`;
}

function describePlan(p: PlanCardPayload, e: EditsFor<"plan">): string {
  const meals = planKept(p, e)
    .map(
      (r) =>
        `${r.plannedDate} ${r.mealType}: ${r.recipe.title} (${fmt(r.recipe.calories)} cal, ${fmt(r.recipe.protein)} g protein)`,
    )
    .join("; ");
  // A combined card (A1): the model must know the list is already handled.
  const list = planShoppingList(p, e);
  if (list === null) return meals;
  return `${meals}; shopping for these meals: ${
    planShoppingOn(p, e)
      ? `added to ${list} on save`
      : "switched off by the user"
  }`;
}

/**
 * Typed so a kind with no entry fails to compile: add a kind to
 * WRITE_CARD_KINDS and this object stops type-checking until it has handlers.
 */
export const WRITE_CARD_HANDLERS: {
  [K in WriteCardKind]: WriteCardHandlers<K>;
} = {
  food: {
    build: (p, ctx) => buildFoodPayload(p.args, { tz: ctx.tz, now: ctx.now }),
    save: (tx, card, edits, ctx) =>
      performFoodSave(tx, card, edits, {
        userId: ctx.userId,
        tz: ctx.tz,
        now: ctx.now,
      }),
    revert: (tx, card) => revertFoodSave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "food");
      return p && describeFood(p, e);
    },
  },
  grocery: {
    build: (p, ctx) => buildGroceryPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) => performGrocerySave(tx, card, edits, ctx),
    revert: (tx, card) => revertGrocerySave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "grocery");
      return p && describeGrocery(p, e);
    },
  },
  plan: {
    build: (p, ctx) =>
      buildPlanPayload(p.args, ctx.userId, p.pool, { shopping: p.shopping }),
    save: (tx, card, edits, ctx) =>
      performPlanSave(tx, card, edits, {
        userId: ctx.userId,
        afterCommit: ctx.afterCommit,
      }),
    revert: (tx, card, afterCommit) => revertPlanSave(tx, card, afterCommit),
    describe: (card, e) => {
      const p = readCardPayload(card, "plan");
      return p && describePlan(p, e);
    },
  },
  pantry: {
    build: (p, ctx) => buildPantryPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) =>
      performPantrySave(tx, card, edits, { userId: ctx.userId, now: ctx.now }),
    revert: (tx, card) => revertPantrySave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "pantry");
      return p && describePantry(p, e);
    },
  },
  goals: {
    build: (p, ctx) => buildGoalsPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) =>
      performGoalsSave(tx, card, edits, { userId: ctx.userId }),
    revert: (tx, card) => revertGoalsSave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "goals");
      return p && describeGoals(p, e);
    },
  },
  allergy: {
    build: (p, ctx) => buildAllergyPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) =>
      performAllergySave(tx, card, edits, {
        userId: ctx.userId,
        afterCommit: ctx.afterCommit,
      }),
    revert: (tx, card, afterCommit) => revertAllergySave(tx, card, afterCommit),
    describe: (card, e) => {
      const p = readCardPayload(card, "allergy");
      return p && describeAllergy(p, e);
    },
  },
  reminders: {
    build: (p, ctx) => buildRemindersPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) =>
      performRemindersSave(tx, card, edits, { userId: ctx.userId }),
    revert: (tx, card) => revertRemindersSave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "reminders");
      return p && describeReminders(p, e);
    },
  },
  family: {
    build: (p, ctx) =>
      p.existing
        ? buildFamilyAllergyPayload(p.args, ctx.userId)
        : buildFamilyPayload(p.args, ctx.userId),
    save: (tx, card, edits, ctx) =>
      performFamilySave(tx, card, edits, { userId: ctx.userId }),
    revert: (tx, card) => revertFamilySave(tx, card),
    describe: (card, e) => {
      const p = readCardPayload(card, "family");
      return p && describeFamily(p, e);
    },
  },
};

/**
 * The handlers for one runtime kind. The mapped type above proves each entry
 * matches its own kind; indexing by a union kind loses that pairing, so the
 * widening happens here and nowhere else.
 */
export function handlersFor(
  kind: WriteCardKind,
): WriteCardHandlers<WriteCardKind> {
  return WRITE_CARD_HANDLERS[
    kind
  ] as unknown as WriteCardHandlers<WriteCardKind>;
}
