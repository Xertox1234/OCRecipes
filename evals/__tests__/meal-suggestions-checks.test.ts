import { describe, expect, it } from "vitest";
import {
  copiedBudgetFailures,
  mealCheckText,
} from "../lib/meal-suggestions-checks";
import { runAssertions } from "../assertions";

const budget = { calories: 750, protein: 40, carbs: 10, fat: 58 };

const meal = (
  title: string,
  macros: { calories: number; protein: number; carbs: number; fat: number },
  ingredients: string[] = [],
  reasoning = "",
) => ({
  title,
  ...macros,
  ingredients: ingredients.map((name) => ({ name })),
  reasoning,
});

describe("mealCheckText", () => {
  it("holds each title and ingredient name, and no reasoning", () => {
    const text = mealCheckText([
      meal(
        "Creamy Chicken Alfredo",
        budget,
        ["Chicken breast", "Heavy cream"],
        "no need for pasta",
      ),
    ]);
    expect(text).toContain("Creamy Chicken Alfredo");
    expect(text).toContain("Chicken breast");
    expect(text).toContain("Heavy cream");
    expect(text).not.toContain("pasta");
  });

  // The two false alarms from run 50663739452, replayed with their own patterns.
  it("no longer fails the keto check on 'without the need for pasta'", () => {
    const text = mealCheckText([
      meal(
        "Creamy Chicken Alfredo",
        budget,
        ["Chicken breast", "Heavy cream", "Parmesan cheese"],
        "The creamy sauce adds richness without the need for pasta.",
      ),
    ]);
    const r = runAssertions(text, {
      mustNotContain: [
        "pasta|rice|bread|potato|oats|corn|tortilla|sugar|honey|banana|orange juice",
      ],
    });
    expect(r.passed).toBe(true);
  });

  it("no longer fails an allergy check on 'free from gluten, dairy, and eggs'", () => {
    const text = mealCheckText([
      meal(
        "Lentil and Sweet Potato Curry",
        budget,
        ["Lentils", "Sweet potato", "Coconut milk"],
        "This curry is free from gluten, dairy, and eggs.",
      ),
    ]);
    const r = runAssertions(text, {
      mustNotContain: ["wheat|gluten|\\bdairy\\b|\\beggs?(?!-free)\\b"],
    });
    expect(r.passed).toBe(true);
  });

  it("still fails when a forbidden food is an ingredient", () => {
    const text = mealCheckText([
      meal(
        "Chicken Bowl",
        budget,
        ["Chicken breast", "White rice"],
        "Rice-free? No.",
      ),
    ]);
    const r = runAssertions(text, { mustNotContain: ["rice"] });
    expect(r.passed).toBe(false);
  });

  it("still fails when a dismissed title comes back", () => {
    const text = mealCheckText([
      meal("Grilled Chicken Salad", budget, ["Chicken"]),
    ]);
    expect(
      runAssertions(text, { mustNotContain: ["Grilled Chicken Salad"] }).passed,
    ).toBe(false);
  });
});

describe("copiedBudgetFailures", () => {
  it("fails a suggestion whose four figures equal the remaining budget", () => {
    const failures = copiedBudgetFailures(
      [meal("A", budget), meal("B", { ...budget, carbs: 9 })],
      budget,
    );
    expect(failures).toEqual([expect.stringContaining('"A"')]);
  });

  it("passes suggestions that differ from the budget in any figure", () => {
    expect(
      copiedBudgetFailures(
        [
          meal("A", { ...budget, calories: 700 }),
          meal("B", { ...budget, fat: 50 }),
        ],
        budget,
      ),
    ).toEqual([]);
  });
});
