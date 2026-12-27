import { describe, expect, it } from "vitest";
import { plainStatusLabel } from "../../../../server/services/coach-step-labels";
import { waitingShape } from "../waiting-shape-utils";

const SHAPES = {
  jar: ["get_pantry_items", "update_pantry"],
  basket: ["get_grocery_lists", "add_to_grocery_list"],
  pan: ["search_recipes", "find_plan_recipes", "get_my_recipes"],
  bowl: [
    "get_meal_plan",
    "add_to_meal_plan",
    "get_daily_log_details",
    "get_intake_history",
    "log_food_item",
    "lookup_nutrition",
  ],
  flat: ["get_family", "search_history", "set_reminders"],
} as const;
const cases = Object.entries(SHAPES).flatMap(([shape, tools]) =>
  tools.map((tool) => [tool, shape] as const),
);

describe("waitingShape", () => {
  it.each(cases)("%s draws the %s", (tool, shape) => {
    expect(waitingShape(tool)).toBe(shape);
    // The server has a tool by this name.
    expect(plainStatusLabel(tool)).not.toBe(plainStatusLabel("no such tool"));
  });

  it("is a plain line for anything else, whatever its name looks like", () => {
    for (const tool of [
      null,
      "",
      "get_pantry",
      "Checking your pantry",
      "toString",
    ])
      expect(waitingShape(tool)).toBe("flat");
  });
});
