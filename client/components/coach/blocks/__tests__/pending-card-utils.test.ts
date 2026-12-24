import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { NO_PENDING_SLOTS, pendingSlots } from "../pending-card-utils";

const trail = { type: "checked_trail", items: ["today's log"] } as CoachBlock;
const quickReplies = {
  type: "quick_replies",
  options: [{ label: "Yes", message: "Yes" }],
} as CoachBlock;
const block = (type: string) => ({ type }) as unknown as CoachBlock;

it.each(["day_log", "week_plan", "grocery_list", "composed_card"])(
  "holds a tall place for %s",
  (type) => {
    expect(pendingSlots([{ type } as unknown as CoachBlock])).toEqual(["tall"]);
  },
);

it("holds a recipe's place for the user's own recipe", () => {
  expect(pendingSlots([block("my_recipe")])).toEqual(["short"]);
});

describe("pendingSlots", () => {
  it("gives one slot per block the footer will show, in order", () => {
    expect(pendingSlots([trail, block("inline_chart"), quickReplies])).toEqual([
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
        block("label_compare"),
        block("day_progress"),
        block("suggestion_list"),
        block("meal_plan_card"),
        block("week_progress"),
        block("weekly_report"),
        block("layout_panel"),
      ]),
    ).toEqual([
      "short",
      "short",
      "short",
      "medium",
      "medium",
      "tall",
      "tall",
      "tall",
      "tall",
      "tall",
      "tall",
    ]);
  });

  // A card waiting for Save is a full form; one the Coach saved at once
  // (a small food log) arrives already folded to its one-line receipt.
  it("sizes a write card by whether it is still waiting for Save", () => {
    const card = (status: string) =>
      ({ type: "write_card", status }) as unknown as CoachBlock;
    expect(pendingSlots([card("live"), card("saved")])).toEqual([
      "tall",
      "short",
    ]);
  });

  // The saved message draws finder blocks; onDone drops them from the
  // footer, so a slot for one would shift every slot after it.
  it("leaves the recipe finder's blocks out", () => {
    expect(
      pendingSlots([block("recipe_results"), block("inline_chart")]),
    ).toEqual(["medium"]);
  });

  // CheckedTrail draws nothing for an empty list: no line to hold a place for.
  it("gives an empty trail no spacer", () => {
    const empty = { type: "checked_trail", items: [] } as unknown as CoachBlock;
    expect(pendingSlots([empty, block("inline_chart")])).toEqual([
      null,
      "medium",
    ]);
  });

  it("is the one empty list when no card is coming", () => {
    expect(pendingSlots([])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([trail, quickReplies])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([block("memory_refs")])).toBe(NO_PENDING_SLOTS);
    expect(pendingSlots([block("recipe_offer")])).toBe(NO_PENDING_SLOTS);
  });
});
