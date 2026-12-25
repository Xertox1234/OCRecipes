import { describe, it, expect, vi } from "vitest";

import { AI_LOOKED_UP_KINDS } from "@shared/lib/ai-sends";
import {
  executeToolCall,
  getToolDefinitions,
  lookedUpBy,
} from "../coach-tools";

vi.mock("../../storage", () => ({ storage: {} }));
vi.mock("../nutrition-lookup", () => ({ lookupNutrition: vi.fn() }));
vi.mock("../recipe-finder/find-community", () => ({ findCommunity: vi.fn() }));
vi.mock("../ingredient-substitution", () => ({ getSubstitutions: vi.fn() }));
vi.mock("../../lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const OPTION_SETS = [
  {},
  { writeCards: true },
  { pantryCard: true },
  { writeCards: true, pantryCard: true },
  { goalsCard: true },
  { writeCards: true, goalsCard: true },
  { writeCards: true, pantryCard: true, goalsCard: true },
  { remindersCard: true },
  { writeCards: true, remindersCard: true },
  { writeCards: true, pantryCard: true, goalsCard: true, remindersCard: true },
  { familyCard: true },
  { writeCards: true, familyCard: true },
  { historySearch: true },
  { writeCards: true, historySearch: true },
];

const ALL_TOOL_NAMES = [
  "lookup_nutrition",
  "search_recipes",
  "get_daily_log_details",
  "log_food_item",
  "get_pantry_items",
  "get_grocery_lists",
  "get_meal_plan",
  "add_to_meal_plan",
  "add_to_grocery_list",
  "get_substitutions",
  "get_my_recipes",
  "find_plan_recipes",
  "get_recent_scans",
  "get_weekly_reports",
  "get_intake_history",
  "update_pantry",
  "set_nutrition_goals",
  "set_reminders",
  "add_family_member",
  "search_history",
];

function offeredNames(opts: {
  writeCards?: boolean;
  pantryCard?: boolean;
  goalsCard?: boolean;
  remindersCard?: boolean;
  familyCard?: boolean;
  familyAllergyCard?: boolean;
  familyRead?: boolean;
  historySearch?: boolean;
}) {
  return getToolDefinitions(opts).map((t) =>
    "function" in t ? t.function.name : "",
  );
}

describe("what each tool lets the AI see, for the log of AI sends", () => {
  // Read from each tool's result, so a change here means its result changed.
  it.each([
    ["lookup_nutrition", ["food_facts"]],
    ["search_recipes", ["shared_recipes"]],
    ["get_daily_log_details", ["food_log"]],
    ["log_food_item", []],
    ["get_pantry_items", ["pantry"]],
    ["get_grocery_lists", ["groceries"]],
    ["get_meal_plan", ["meal_plan"]],
    ["add_to_meal_plan", ["my_recipes", "shared_recipes"]],
    ["add_to_grocery_list", ["pantry"]],
    ["get_substitutions", ["allergies", "diet", "goals"]],
    ["get_my_recipes", ["my_recipes"]],
    ["find_plan_recipes", ["shared_recipes"]],
    ["get_recent_scans", ["scans"]],
    ["get_weekly_reports", ["weekly_reports"]],
    ["get_intake_history", ["food_log", "goals"]],
    ["update_pantry", ["pantry"]],
    ["set_nutrition_goals", ["goals"]],
    ["set_reminders", ["reminders"]],
    ["add_family_member", ["family"]],
    ["get_family", ["family"]],
    ["add_family_allergy", ["family"]],
    ["search_history", ["earlier_messages", "food_log"]],
  ])("%s", (name, kinds) => {
    expect(lookedUpBy(name)).toEqual(kinds);
    for (const kind of kinds) expect(AI_LOOKED_UP_KINDS).toContain(kind);
  });

  it("covers every tool the Coach can be offered", () => {
    const all = offeredNames({
      writeCards: true,
      pantryCard: true,
      goalsCard: true,
      remindersCard: true,
      familyCard: true,
      familyAllergyCard: true,
      familyRead: true,
      historySearch: true,
    });
    expect(all).toHaveLength(22);
  });

  it("is nothing for a tool that does not exist", () => {
    expect(lookedUpBy("made_up")).toEqual([]);
  });
});

describe("coach tool registry: offered and executable are one rule", () => {
  it.each(OPTION_SETS)(
    "a tool is executable exactly when it is offered (%j)",
    async (opts) => {
      const offered = new Set(offeredNames(opts));
      for (const name of ALL_TOOL_NAMES) {
        // An unavailable tool throws "Unknown tool" before any arg parsing;
        // an available one never does (bad args come back as a result).
        const outcome = await executeToolCall(
          name,
          { __invalid__: true },
          "user-1",
          opts,
        ).then(
          () => "ran",
          (err: Error) => err.message,
        );
        if (offered.has(name)) {
          expect(outcome, name).not.toBe(`Unknown tool: ${name}`);
        } else {
          expect(outcome, name).toBe(`Unknown tool: ${name}`);
        }
      }
    },
  );

  it("offers the original ten without write cards, in a stable order", () => {
    expect(offeredNames({})).toEqual(ALL_TOOL_NAMES.slice(0, 10));
  });

  it("adds the recipe-id tools, get_recent_scans, get_weekly_reports and get_intake_history with write cards, and update_pantry only with the pantry card", () => {
    expect(offeredNames({ writeCards: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 15),
    );
    expect(offeredNames({ writeCards: true, pantryCard: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 16),
    );
    expect(
      offeredNames({ writeCards: true, pantryCard: true, goalsCard: true }),
    ).toEqual(ALL_TOOL_NAMES.slice(0, 17));
    expect(
      offeredNames({
        writeCards: true,
        pantryCard: true,
        goalsCard: true,
        remindersCard: true,
      }),
    ).toEqual(ALL_TOOL_NAMES.slice(0, 18));
    expect(
      offeredNames({
        writeCards: true,
        pantryCard: true,
        goalsCard: true,
        remindersCard: true,
        familyCard: true,
      }),
    ).toEqual(ALL_TOOL_NAMES.slice(0, 19));
    expect(offeredNames({ historySearch: true })).toEqual([
      ...ALL_TOOL_NAMES.slice(0, 10),
      "search_history",
    ]);
    expect(offeredNames({ writeCards: true, familyCard: true })).toEqual([
      ...ALL_TOOL_NAMES.slice(0, 15),
      "add_family_member",
    ]);
    expect(offeredNames({ familyCard: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 10),
    );
    expect(offeredNames({ writeCards: true, remindersCard: true })).toEqual([
      ...ALL_TOOL_NAMES.slice(0, 15),
      "set_reminders",
    ]);
    expect(offeredNames({ remindersCard: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 10),
    );
    expect(offeredNames({ writeCards: true, goalsCard: true })).toEqual([
      ...ALL_TOOL_NAMES.slice(0, 15),
      "set_nutrition_goals",
    ]);
    expect(offeredNames({ goalsCard: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 10),
    );
    // pantryCard alone never enables write-card-only tools.
    expect(offeredNames({ pantryCard: true })).toEqual(
      ALL_TOOL_NAMES.slice(0, 10),
    );
  });

  it("rejects an unregistered tool name", async () => {
    await expect(executeToolCall("nope", {}, "user-1")).rejects.toThrow(
      "Unknown tool: nope",
    );
  });
});
