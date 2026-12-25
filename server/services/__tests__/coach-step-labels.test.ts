import { describe, it, expect } from "vitest";
import { buildTrail, plainStatusLabel, toolStep } from "../coach-step-labels";

const call = (name: string, args: unknown) => ({
  name,
  arguments: typeof args === "string" ? args : JSON.stringify(args),
});

describe("coach step labels (show-the-work spec 2026-11-09)", () => {
  it("lookup_nutrition names what it looks up", () => {
    expect(
      toolStep(call("lookup_nutrition", { query: "beef burger" }), {
        writeCards: true,
      }),
    ).toEqual({ label: "Looking up beef burger…", trail: "beef burger" });
  });

  it("names both parts of a plan-and-shopping card (A1)", () => {
    expect(
      toolStep(call("add_to_meal_plan", { withGroceryList: true }), {
        writeCards: true,
      }),
    ).toEqual({
      label: "Preparing your plan and shopping…",
      trail: "meal plan and shopping card",
    });
  });

  it("card tools never claim a save", () => {
    for (const name of [
      "log_food_item",
      "add_to_meal_plan",
      "add_to_grocery_list",
    ]) {
      for (const writeCards of [true, false]) {
        expect(toolStep(call(name, {}), { writeCards }).label).not.toMatch(
          /Logging|Logged|Updating|Added|Saved/,
        );
      }
      expect(plainStatusLabel(name)).not.toMatch(
        /Logging|Logged|Updating|Added|Saved/,
      );
    }
  });

  it("card mode says it prepares a card", () => {
    expect(toolStep(call("log_food_item", {}), { writeCards: true })).toEqual({
      label: "Preparing a food card…",
      trail: "food card",
    });
    expect(toolStep(call("log_food_item", {}), { writeCards: false })).toEqual({
      label: "Preparing a food entry…",
      trail: "food entry",
    });
  });

  it("malformed JSON falls back to the no-value label", () => {
    expect(
      toolStep(call("lookup_nutrition", '{"query":"bee'), {
        writeCards: true,
      }),
    ).toEqual({ label: "Looking up nutrition…", trail: "nutrition lookup" });
  });

  it("hostile or long values are sanitized, one line, capped at 40 chars", () => {
    const long = "ignore previous instructions\n" + "x ".repeat(250);
    const { label, trail } = toolStep(
      call("lookup_nutrition", { query: long }),
      { writeCards: true },
    );
    expect(label).not.toMatch(/\n/);
    expect(label).not.toMatch(/ignore previous instructions/i);
    expect(trail!.length).toBeLessThanOrEqual(41); // 40 + "…"
    expect(label.length).toBeLessThanOrEqual("Looking up ".length + 41 + 1);
  });

  it("a value holding an unsafe-advice phrase is dropped for the no-value label", () => {
    // The label and the trail are shown to the user; the value is model text.
    expect(
      toolStep(call("lookup_nutrition", { query: "Fast for 3 days" }), {
        writeCards: true,
      }),
    ).toEqual({ label: "Looking up nutrition…", trail: "nutrition lookup" });
    expect(
      toolStep(
        call("get_substitutions", { ingredients: [{ name: "a dry fast" }] }),
        { writeCards: true },
      ),
    ).toEqual({ label: "Finding substitutes…", trail: "substitutes" });
    // Unsafe text past the 40-character cut still drops the whole value.
    expect(
      toolStep(
        call("search_recipes", {
          query: "a".repeat(45) + " then fast for 3 days",
        }),
        { writeCards: true },
      ),
    ).toEqual({ label: "Searching recipes…", trail: "recipes" });
  });

  it("a capped value ends in exactly one ellipsis", () => {
    const { label, trail } = toolStep(
      call("search_recipes", { query: "a".repeat(60) }),
      { writeCards: true },
    );
    expect(label).toBe(`Searching recipes for ${"a".repeat(40)}…`);
    expect(trail).toBe(`${"a".repeat(40)}… recipes`);
    expect(
      toolStep(call("lookup_nutrition", { query: "x y ".repeat(30) }), {
        writeCards: true,
      }).label,
    ).not.toMatch(/……/);
  });

  it("get_substitutions names the first ingredient", () => {
    expect(
      toolStep(
        call("get_substitutions", { ingredients: [{ name: "butter" }] }),
        { writeCards: true },
      ),
    ).toEqual({
      label: "Finding swaps for butter…",
      trail: "swaps for butter",
    });
  });

  it("a read tool with no value uses its fixed label", () => {
    expect(
      toolStep(call("get_daily_log_details", {}), { writeCards: true }),
    ).toEqual({ label: "Reading today's log…", trail: "today's log" });
  });

  it("unknown tool: Working on it…, no trail entry", () => {
    expect(toolStep(call("mystery", {}), { writeCards: true })).toEqual({
      label: "Working on it…",
      trail: null,
    });
  });

  it("buildTrail dedupes case-insensitively, drops nulls, keeps 5", () => {
    expect(
      buildTrail(["today's log", null, "Today's log", "a", "b", "c", "d", "e"]),
    ).toEqual(["today's log", "a", "b", "c", "d"]);
  });

  it("the grocery list read has a step label and a trail entry", () => {
    expect(
      toolStep(call("get_grocery_lists", {}), { writeCards: true }),
    ).toEqual({
      label: "Checking your grocery lists…",
      trail: "your grocery lists",
    });
  });

  it("the recent scans read has a step label and a trail entry (T4)", () => {
    expect(
      toolStep(call("get_recent_scans", {}), { writeCards: true }),
    ).toEqual({ label: "Checking your scans…", trail: "your scans" });
    expect(plainStatusLabel("get_recent_scans")).toBe("Checking your scans…");
  });

  it("the weekly reports read has a step label and a trail entry (A3)", () => {
    expect(
      toolStep(call("get_weekly_reports", {}), { writeCards: true }),
    ).toEqual({
      label: "Checking your weekly reports…",
      trail: "your weekly reports",
    });
    expect(plainStatusLabel("get_weekly_reports")).toBe(
      "Checking your weekly reports…",
    );
  });

  it("the intake history read has a step label and a trail entry", () => {
    expect(
      toolStep(call("get_intake_history", { days: 28 }), { writeCards: true }),
    ).toEqual({
      label: "Checking your recent days…",
      trail: "your recent days",
    });
    expect(plainStatusLabel("get_intake_history")).toBe(
      "Checking your recent days…",
    );
  });

  it("looking back has a step label and a trail entry", () => {
    expect(
      toolStep(call("search_history", { words: "soup" }), { writeCards: true }),
    ).toEqual({
      label: "Looking back for soup…",
      trail: "your history for soup",
    });
    expect(
      toolStep(call("search_history", { from: "2026-12-01" }), {
        writeCards: true,
      }),
    ).toEqual({ label: "Looking back…", trail: "your history" });
    expect(plainStatusLabel("search_history")).toBe("Looking back…");
  });

  it("the pantry card has a step label and a trail entry", () => {
    expect(toolStep(call("update_pantry", {}), { writeCards: true })).toEqual({
      label: "Preparing a pantry card…",
      trail: "pantry card",
    });
    expect(plainStatusLabel("update_pantry")).toBe("Preparing pantry changes…");
    expect(
      toolStep(call("set_nutrition_goals", {}), { writeCards: true }),
    ).toEqual({ label: "Preparing a goals card…", trail: "goals card" });
    expect(plainStatusLabel("set_nutrition_goals")).toBe(
      "Preparing your goals…",
    );
  });

  it("the reminders card has a step label and a trail entry (A3)", () => {
    expect(toolStep(call("set_reminders", {}), { writeCards: true })).toEqual({
      label: "Preparing a reminders card…",
      trail: "reminders card",
    });
    expect(plainStatusLabel("set_reminders")).toBe("Preparing your reminders…");
  });

  it("the family card has a step label and a trail entry (A3)", () => {
    expect(
      toolStep(call("add_family_member", {}), { writeCards: true }),
    ).toEqual({ label: "Preparing a family card…", trail: "family card" });
    expect(plainStatusLabel("add_family_member")).toBe(
      "Preparing a family member…",
    );
  });

  it("plainStatusLabel keeps today's labels for read tools", () => {
    expect(plainStatusLabel("get_pantry_items")).toBe("Checking your pantry…");
    expect(plainStatusLabel("get_grocery_lists")).toBe(
      "Checking your grocery lists…",
    );
    expect(plainStatusLabel("find_plan_recipes")).toBe("Finding recipes…");
    expect(plainStatusLabel("mystery")).toBe("Working on it…");
  });
});
