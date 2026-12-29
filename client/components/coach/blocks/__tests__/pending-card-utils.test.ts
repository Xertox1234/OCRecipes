import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardBlock } from "@shared/schemas/coach-write-cards";
import {
  NO_PENDING_SLOTS,
  outlineFor,
  outlineHeight,
  pendingSlots,
} from "../pending-card-utils";

const trail = { type: "checked_trail", items: ["today's log"] } as CoachBlock;
const quickReplies = {
  type: "quick_replies",
  options: [{ label: "Yes", message: "Yes" }],
} as CoachBlock;
const block = (type: string) => ({ type }) as unknown as CoachBlock;

const recipe = (type: string, imageUrl: string | null) =>
  ({ type, recipe: { imageUrl } }) as unknown as CoachBlock;
const writeCard = (
  status: string,
  kind: WriteCardBlock["kind"] = "allergy",
  payload: object = { allergen: "milk" },
) => ({ type: "write_card", status, kind, payload }) as unknown as CoachBlock;

// On the newest reply these come closed, as one row.
it.each(["week_plan", "week_progress", "grocery_list"])(
  "holds a row's place for %s",
  (type) => {
    expect(pendingSlots([block(type)])).toEqual(["row"]);
  },
);

it("holds room for the ring in the day's row", () => {
  expect(pendingSlots([block("day_log")])).toEqual(["ringRow"]);
  expect(outlineHeight("ringRow", 1)).toBe(78);
});

it.each(["recipe_card", "my_recipe"])(
  "holds room for the picture in the row of a %s that has one",
  (type) => {
    expect(
      pendingSlots([recipe(type, null), recipe(type, "/lemon.jpg")]),
    ).toEqual(["row", "pictureRow"]);
  },
);

describe("outlineHeight", () => {
  it("grows with the words", () => {
    expect(outlineHeight("row", 1)).toBe(70);
    expect(outlineHeight("row", 2)).toBe(114);
  });

  it("is never less than the picture beside them", () => {
    expect(outlineHeight("pictureRow", 1)).toBe(86);
    expect(outlineHeight("pictureRow", 2)).toBe(114);
  });
});

describe("outlineFor", () => {
  it("is the card's own slot", () => {
    expect(outlineFor(block("grocery_list"))).toBe("row");
  });

  it("is null for what never had one", () => {
    expect(outlineFor(trail)).toBeNull();
    expect(outlineFor(quickReplies)).toBeNull();
    expect(outlineFor(block("recipe_results"))).toBeNull();
  });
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
    const sizes = {
      action_card: "row",
      commitment_card: "medium",
      inline_chart: "medium",
      label_compare: "medium",
      day_progress: "tall",
      suggestion_list: "tall",
      meal_plan_card: "tall",
      weekly_report: "tall",
      layout_panel: "tall",
      composed_card: "tall",
    };
    expect(pendingSlots(Object.keys(sizes).map(block))).toEqual(
      Object.values(sizes),
    );
  });

  // It opens at what has to be seen before Save, unless its row says it all.
  it("sizes a save card by how it starts", () => {
    const eggs = {
      items: [{ name: "Egg", count: 2, calories: 90 }],
      mealType: "breakfast",
      date: "2026-12-29",
    };
    expect(pendingSlots([writeCard("live")])).toEqual(["tall"]);
    expect(pendingSlots([writeCard("live", "food", eggs)])).toEqual(["row"]);
  });

  // Saved at once, it is a line with no outline: the line has no box to become.
  it("holds no place for what is saved already", () => {
    expect(pendingSlots([writeCard("saved")])).toBe(NO_PENDING_SLOTS);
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
