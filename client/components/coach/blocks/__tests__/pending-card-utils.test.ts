import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { NO_PENDING_SLOTS, pendingSlots } from "../pending-card-utils";

const trail = { type: "checked_trail", items: ["today's log"] } as CoachBlock;
const quickReplies = {
  type: "quick_replies",
  options: [{ label: "Yes", message: "Yes" }],
} as CoachBlock;
const block = (type: string) => ({ type }) as unknown as CoachBlock;

describe("pendingSlots", () => {
  it("gives one slot per block the footer will show, in order", () => {
    expect(pendingSlots([trail, block("day_progress"), quickReplies])).toEqual([
      "trail",
      "medium",
      null,
    ]);
  });

  it("sizes each card kind", () => {
    expect(
      pendingSlots([
        block("action_card"),
        block("commitment_card"),
        block("recipe_card"),
        block("inline_chart"),
        block("write_card"),
        block("label_compare"),
        block("suggestion_list"),
        block("meal_plan_card"),
        block("week_progress"),
        block("weekly_report"),
      ]),
    ).toEqual([
      "short",
      "short",
      "short",
      "medium",
      "medium",
      "medium",
      "tall",
      "tall",
      "tall",
      "tall",
    ]);
  });

  // The saved message draws finder blocks; onDone drops them from the
  // footer, so a slot for one would shift every slot after it.
  it("leaves the recipe finder's blocks out", () => {
    expect(
      pendingSlots([block("recipe_results"), block("inline_chart")]),
    ).toEqual(["medium"]);
  });

  it("is the one empty list when no card is coming", () => {
    expect(pendingSlots([])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([trail, quickReplies])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([block("memory_refs")])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([block("recipe_offer")])).toBe(NO_PENDING_SLOTS);
  });
});
