import type { CoachWriteCard, CoachWriteCardSavedRefs } from "@shared/schema";
import {
  WRITE_CARD_EDITS_SCHEMAS,
  type FoodCardEdits,
  type GroceryCardEdits,
  type PantryCardEdits,
  type PlanCardEdits,
  type WriteCardEdits,
  type WriteCardKind,
  type WriteCardPayload,
} from "@shared/schemas/coach-write-cards";
import { writeCardReceipt } from "@shared/lib/coach-write-card-math";
import { logger, toError } from "../../lib/logger";
import type { WriteCardTx } from "../../storage/coach-write-cards";
import type { AfterCommit } from "../../storage/meal-plan-recipes-crud";
import { groceryReceipt } from "./grocery";
import { pantryReceipt } from "./pantry";
import { planReceipt, startPlanImageJobs } from "./plan";
import { assertDayNotOver } from "./day-over";
import { WriteCardEditError } from "./errors";
import { readCardPayload, STALE_CARD_RECEIPT } from "./payload";
import { describeFood, handlersFor } from "./registry";
import type { WriteCardProposal } from "./tool-args";

export { WriteCardEditError };

export type { WriteCardOutcome, WriteCardProposal } from "./tool-args";
export { planGroceryCard, type GroceryCardPlan } from "./grocery";
export { planPantryCard, pantryRowLine, type PantryCardPlan } from "./pantry";
export { buildGoalsPayload, describeGoals } from "./goals";
export { buildRemindersPayload, describeReminders } from "./reminders";
export {
  buildFamilyAllergyPayload,
  buildFamilyPayload,
  describeFamily,
  FamilyCardRefused,
} from "./family";

export async function buildWriteCardPayload(
  p: WriteCardProposal,
  ctx: { userId: string; tz: string; now: Date },
): Promise<WriteCardPayload> {
  // The registry types each handler to its own kind; the proposal's kind
  // picks the pair at runtime.
  return handlersFor(p.kind).build(p as never, ctx);
}

/** The card's stored edits, or none when they no longer parse. */
export function storedEdits(card: CoachWriteCard): WriteCardEdits {
  const parsed = WRITE_CARD_EDITS_SCHEMAS[card.kind].safeParse(card.edits);
  return parsed.success ? parsed.data : {};
}

/**
 * Parses the app's edits with the kind's STRICT schema (anything carrying
 * numbers, titles or ids of its own is refused), then runs the kind's save.
 * A card from an earlier day is refused whatever its kind.
 */
export async function performWriteCardSave(
  tx: WriteCardTx,
  card: CoachWriteCard,
  rawEdits: unknown,
  ctx: { userId: string; tz: string; now: Date; afterCommit?: AfterCommit },
): Promise<CoachWriteCardSavedRefs> {
  assertDayNotOver(card, ctx.tz, ctx.now);
  const parsed = WRITE_CARD_EDITS_SCHEMAS[card.kind].safeParse(rawEdits ?? {});
  if (!parsed.success) {
    throw new WriteCardEditError("These changes can't be saved.");
  }
  return handlersFor(card.kind).save(tx, card, parsed.data as never, ctx);
}

export async function revertWriteCardSave(
  tx: WriteCardTx,
  card: CoachWriteCard,
  afterCommit?: AfterCommit,
): Promise<void> {
  return handlersFor(card.kind).revert(tx, card, afterCommit);
}

/**
 * Run the post-commit steps (search-index writes). The card is already saved,
 * so one failing step must not skip the rest or turn the reply into a 500 —
 * the app would retry and hit "already saved" (reliability audit 2026-11-19,
 * L-obs-1). A best-effort side effect: warn, not error. Shared by the tap's
 * save route and a save by voice.
 */
export function runAfterCommit(steps: (() => void)[]): void {
  for (const step of steps) {
    try {
      step();
    } catch (err) {
      logger.warn(
        { err: toError(err) },
        "coach write card: after-commit step failed",
      );
    }
  }
}

/** Work that must wait for the save to commit (plan covers). */
export async function afterWriteCardSave(card: CoachWriteCard): Promise<void> {
  if (card.kind === "plan") await startPlanImageJobs(card);
}

export function writeCardReceiptFor(card: CoachWriteCard): string {
  const edits = storedEdits(card);
  if (card.kind === "grocery") {
    return groceryReceipt(card, edits as GroceryCardEdits);
  }
  if (card.kind === "pantry") {
    return pantryReceipt(card, edits as PantryCardEdits);
  }
  if (card.kind === "plan") {
    return planReceipt(card, edits as PlanCardEdits);
  }
  const payload = readCardPayload(card, card.kind);
  if (!payload) return STALE_CARD_RECEIPT;
  return writeCardReceipt(card.kind, payload, edits);
}

/** The tool that remakes each kind's card. The allergy card has none: the
 *  server builds it from the Coach's add_allergy action card. */
const TOOL_FOR_KIND: Record<Exclude<WriteCardKind, "allergy">, string> = {
  food: "log_food_item",
  grocery: "add_to_grocery_list",
  plan: "add_to_meal_plan",
  pantry: "update_pantry",
  goals: "set_nutrition_goals",
  reminders: "set_reminders",
  family: "add_family_member",
};

/**
 * Coach roadmap T2: the prompt line for the conversation's latest food log
 * applied at once. It is saved, so a change must go through Undo or the log,
 * never a second log_food_item call.
 */
export function describeLoggedFood(card: CoachWriteCard): string | null {
  const payload = readCardPayload(card, "food");
  if (!payload) return null;
  const body = describeFood(payload, storedEdits(card) as FoodCardEdits);
  return `Already logged in this chat, at once, with no tap: ${body}. To change it, the user taps Undo on its card (open for 5 minutes after it was logged) or edits it in their food log. Call log_food_item only for food not logged yet.`;
}

const KIND_LABEL: Record<WriteCardKind, string> = {
  food: "food",
  grocery: "grocery list",
  plan: "meal plan",
  pantry: "pantry",
  goals: "daily goals",
  allergy: "allergy",
  reminders: "reminders",
  family: "family member",
};

/**
 * The prompt line for the conversation's live card, with the user's edits
 * applied — so "make it three eggs" starts from what is on screen now. Null
 * when the stored payload no longer parses: no line beats a crashed turn.
 */
export function describeLiveCard(card: CoachWriteCard): string | null {
  const body = describeLiveCardBody(card);
  if (body === null) return null;
  const shown = `Card on screen (${KIND_LABEL[card.kind]}, not saved): ${body}.`;
  if (card.kind === "allergy") {
    return `${shown} The user picks the severity and saves it on the card.`;
  }
  if (card.kind === "family") {
    // The add-an-allergy variant (A4) is remade by its own tool.
    if (readCardPayload(card, "family")?.profileId !== undefined) {
      return `${shown} The user picks each severity on the card. To change the person or the allergies, call add_family_allergy again with the full updated contents.`;
    }
    return `${shown} The user picks each severity on the card. To change the name or the allergies, call ${TOOL_FOR_KIND.family} again with the full updated contents.`;
  }
  return `${shown} To change it, call ${TOOL_FOR_KIND[card.kind]} again with the full updated contents.`;
}

function describeLiveCardBody(card: CoachWriteCard): string | null {
  return describeWriteCardBody(card);
}

/**
 * A card's contents in words, with its stored edits applied, whatever its
 * status: the history's card record (coach-pro-chat/card-lines.ts) describes
 * saved and closed cards too. Null when the stored payload no longer parses.
 */
export function describeWriteCardBody(card: CoachWriteCard): string | null {
  return handlersFor(card.kind).describe(card, storedEdits(card) as never);
}

/** The kind as the prompt names it ("meal plan" for `plan`). */
export function writeCardKindLabel(kind: WriteCardKind): string {
  return KIND_LABEL[kind];
}
