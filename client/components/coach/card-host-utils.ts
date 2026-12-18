/**
 * Coach v2 card host (Phase 2, PR 5): the cards of the newest Coach reply
 * are drawn in full; older ones fold into a one-line receipt that opens the
 * card again on tap. One-time controls (quick replies, forms) are dropped
 * from older replies: they belong to a moment that has passed.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { ReceiptParts } from "@/components/kit/receipt-utils";
import type { TimelineRow } from "./timeline-utils";

const WRITE_CARD_NAMES: Record<string, string> = {
  food: "Food",
  grocery: "Grocery",
  plan: "Meal plan",
  pantry: "Pantry",
  goals: "Goals",
  allergy: "Allergy",
  reminders: "Reminders",
  family: "Family",
};

const WRITE_CARD_SAVED: Record<string, string> = {
  food: "Logged food",
  grocery: "Added to groceries",
  plan: "Added to the plan",
  pantry: "Updated the pantry",
  goals: "Updated goals",
  allergy: "Updated allergies",
  reminders: "Set reminders",
  family: "Updated the family",
};

const BLOCK_NAMES: Record<string, string> = {
  action_card: "Suggestion",
  commitment_card: "Commitment",
  day_progress: "Day progress",
  week_progress: "Week progress",
  inline_chart: "Chart",
  label_compare: "Label comparison",
  layout_panel: "Summary",
  meal_plan_card: "Meal plan",
  recipe_offer: "Recipe idea",
  recipe_results: "Recipes found",
  recipe_adjust: "Recipe changes",
  recipe_questions: "Recipe questions",
  suggestion_list: "Suggestions",
  weekly_report: "Weekly report",
  memory_refs: "What I remembered",
  checked_trail: "What I checked",
};

/** The receipt line a folded card shows. */
export function blockReceipt(block: CoachBlock): ReceiptParts {
  const b = block as { type: string } & Record<string, unknown>;
  if (b.type === "recipe_card") {
    const r = b.recipe as { title: string; calories: number };
    return {
      action: "Recipe",
      subject: r.title,
      detail: `${Math.round(r.calories)} kcal`,
      spokenDetail: `${Math.round(r.calories)} calories`,
    };
  }
  if (b.type === "write_card") {
    const kind = String(b.kind);
    const name = WRITE_CARD_NAMES[kind] ?? "Card";
    switch (b.status) {
      case "saved":
        return { action: WRITE_CARD_SAVED[kind] ?? `${name} saved` };
      case "replaced":
        return { action: `${name} card, replaced by a newer one` };
      case "expired":
        return { action: `${name} card, expired` };
      default:
        return { action: `${name} card, not saved` };
    }
  }
  if (b.type === "meal_plan_card" && typeof b.title === "string") {
    return { action: "Meal plan", subject: b.title };
  }
  return { action: BLOCK_NAMES[b.type] ?? "Card" };
}

const ONE_TIME = new Set(["quick_replies", "form"]);

/** Kept (as a receipt) once its reply is no longer the newest. */
export function shownWhenFolded(block: CoachBlock): boolean {
  return !ONE_TIME.has(block.type);
}

/** The newest Coach reply in the timeline: its cards stay open. */
export function latestAssistantId(rows: readonly TimelineRow[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.kind === "message" && row.message.role === "assistant") {
      return row.message.id;
    }
  }
  return null;
}

// Finder cards need the recipe finder's handlers, which the new home does
// not have yet: they show as receipts even on the newest reply.
const NEEDS_FINDER = new Set([
  "recipe_results",
  "recipe_questions",
  "recipe_offer",
  "recipe_adjust",
]);

/** Drawn in full on the newest reply (else a receipt there too). */
export function openWhenLive(block: CoachBlock): boolean {
  return !NEEDS_FINDER.has(block.type);
}
