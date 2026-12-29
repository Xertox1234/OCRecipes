import { pendingCardOutline } from "@/constants/animations";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { isFinderBlockType } from "@shared/schemas/recipe-finder";
import { saveCardStart } from "./write-cards/save-card-parts";

/** The heights an outline comes in. */
export type OutlineSize = keyof typeof pendingCardOutline;

/**
 * What holds a block's place while the reply is still typing (Coach roadmap
 * C4): a card outline, a one-line spacer for the trail (so the card under it
 * does not land a line below its outline), or nothing.
 */
export type PendingSlot = OutlineSize | "trail" | null;

/** Its words grow with the phone's text size; the space around them doesn't. */
export function outlineHeight(size: OutlineSize, fontScale: number): number {
  const { base, words, picture } = pendingCardOutline[size];
  return base + Math.max(picture, words * fontScale);
}

/** One caption line and the space under it (`CheckedTrail`). */
export const trailHeight = (fontScale: number) => 18 * fontScale + 4;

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
    case "recipe_card":
    case "my_recipe":
      return block.recipe.imageUrl ? "pictureRow" : "row";
    case "day_log":
      return "ringRow";
    // On the newest reply each of these comes closed, as its row.
    case "action_card":
    case "week_plan":
    case "week_progress":
    case "grocery_list":
      return "row";
    // Saved at once (a small food log) it is a line without an outline, so
    // the Coach's line has no box to become.
    case "write_card":
      if (block.status !== "live") return null;
      return saveCardStart(block).start === "row" ? "row" : "tall";
    case "day_progress":
    case "suggestion_list":
    case "meal_plan_card":
    case "weekly_report":
    case "layout_panel":
    case "composed_card":
      return "tall";
    default:
      return "medium";
  }
}

/** The outline held for a block, or null: what its card lands in. */
export function outlineFor(block: CoachBlock): OutlineSize | null {
  if (isFinderBlockType(block.type)) return null;
  const slot = slotFor(block);
  return slot === "trail" ? null : slot;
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
