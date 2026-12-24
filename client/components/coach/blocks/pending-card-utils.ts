import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { isFinderBlockType } from "@shared/schemas/recipe-finder";

/** The three heights an outline comes in (`pendingCardOutline.heights`). */
export type OutlineSize = "short" | "medium" | "tall";

/**
 * What holds a block's place while the reply is still typing (Coach roadmap
 * C4): a card outline, a one-line spacer for the trail (so the card under it
 * does not land a line below its outline), or nothing.
 */
export type PendingSlot = OutlineSize | "trail" | null;

/** The one empty list, so a store write of "nothing pending" is a no-op. */
export const NO_PENDING_SLOTS: readonly PendingSlot[] = Object.freeze([]);

function slotFor(block: CoachBlock): PendingSlot {
  switch (block.type) {
    // CheckedTrail draws nothing for an empty list.
    case "checked_trail":
      return block.items.length > 0 ? "trail" : null;
    case "quick_replies":
    case "memory_refs":
      return null;
    case "action_card":
    case "commitment_card":
    case "recipe_card":
    case "my_recipe":
      return "short";
    // Waiting for Save it is a full form; saved at once (a small food log)
    // it arrives folded to its one-line receipt.
    case "write_card":
      return block.status === "live" ? "tall" : "short";
    case "day_progress":
    case "day_log":
    case "grocery_list":
    case "suggestion_list":
    case "meal_plan_card":
    case "week_plan":
    case "week_progress":
    case "weekly_report":
    case "layout_panel":
    case "composed_card":
      return "tall";
    default:
      return "medium";
  }
}

/**
 * One slot per block the footer will show, in the footer's order: the
 * reply's blocks without the recipe finder's, which the saved message draws
 * (`onDone` in CoachChat drops them the same way). Empty when no card is
 * among them: a reply with only a trail or quick replies gets no outline.
 */
export function pendingSlots(
  blocks: readonly CoachBlock[],
): readonly PendingSlot[] {
  const slots = blocks.filter((b) => !isFinderBlockType(b.type)).map(slotFor);
  return slots.some((s) => s !== null && s !== "trail")
    ? slots
    : NO_PENDING_SLOTS;
}
