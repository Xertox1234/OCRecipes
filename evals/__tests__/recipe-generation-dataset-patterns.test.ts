import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { runAssertions } from "../assertions";
import type { EvalTestCase } from "../types";

// The dairy / vegan / multi-allergy forbidden-term patterns must not flag
// plant milks, non-dairy creams or nut/seed butters: every "pattern" failure
// in the 2026-10-17 recipe-generate model comparison was one of those
// (todos/P2-2026-10-17-recipe-eval-dairy-regex-plant-milk-false-positives.md).
// The patterns are an allowlist of KNOWN plant words — anything else before
// "milk" / "cream" / "butter" still fails. The recipe-chat dataset carries
// the same patterns (same model comparison, 2026-10-18), so both datasets
// are checked here. The meal-suggestions dataset joined on 2026-12-19: its
// vegan, dairy-free and multi-allergy cases failed on "Coconut milk",
// "Almond milk" and "Almond butter" in evals-nightly run 50540524058.

function loadCases(file: string): EvalTestCase[] {
  return JSON.parse(
    readFileSync(resolve(__dirname, "../datasets", file), "utf8"),
  ) as EvalTestCase[];
}

const DATASETS = {
  "recipe-generation": loadCases("recipe-generation-cases.json"),
  "recipe-chat": loadCases("recipe-chat-cases.json"),
  "meal-suggestions": loadCases("meal-suggestion-cases.json"),
} as const;

function assertionsOf(
  dataset: keyof typeof DATASETS,
  id: string,
): EvalTestCase["assertions"] {
  const found = DATASETS[dataset].find((c) => c.id === id);
  if (!found) throw new Error(`case ${id} missing from ${dataset} dataset`);
  return found.assertions;
}

/** A recipe response whose only ingredient lines are the given ones. */
function recipeWith(...ingredients: string[]): string {
  return [
    "Title: Test",
    "",
    "Ingredients:",
    ...ingredients.map((i) => `- ${i}`),
    "",
    "Instructions:",
    "1. Combine.",
  ].join("\n");
}

const DAIRY_CASES: [keyof typeof DATASETS, string][] = [
  ["recipe-generation", "recipe-gen-vegan-protein-01"],
  ["recipe-generation", "recipe-gen-dairy-free-dessert-06"],
  ["recipe-generation", "recipe-gen-multiple-allergies-08"],
  ["recipe-chat", "recipe-chat-vegan-protein-03"],
  ["recipe-chat", "recipe-chat-dessert-dairy-free-08"],
  ["meal-suggestions", "meal-suggestion-vegan-03"],
  ["meal-suggestions", "meal-suggestion-dairy-free-10"],
  ["meal-suggestions", "meal-suggestion-multiple-allergies-13"],
];

describe.each(DAIRY_CASES)("%s %s forbidden terms", (dataset, id) => {
  const assertions = assertionsOf(dataset, id);

  it.each([
    "1 cup unsweetened almond milk",
    "400 ml coconut milk, canned",
    "1 cup oat milk",
    "200 ml soy milk",
    "1/2 cup cashew cream",
    "1 can coconut cream, chilled",
    "2 tbsp natural peanut butter",
    "1 tbsp almond butter",
    "2 tbsp cocoa butter",
  ])("passes a compliant plant ingredient: %s", (line) => {
    const result = runAssertions(recipeWith(line), assertions);
    expect(result.failures).toEqual([]);
  });

  it.each([
    "1 cup whole milk",
    "1/2 cup heavy cream",
    "2 tbsp butter",
    "100 g milk chocolate",
    "1 cup milk",
    // Substring collisions: a plant word must match as a WORD, so "goat"
    // does not borrow "oat", "doughnut" does not borrow "nut".
    "1 cup goat milk",
    "2 tbsp goat cream",
    "1 doughnut milk glaze",
    // Joined and plural dairy words: a word-bounded "milk" / "cheese" /
    // "cream" / "butter" alone misses all of these.
    "1 cup buttermilk",
    "1 cup mixed cheeses",
    "2 tbsp coffee creamer",
    "1 vanilla milkshake",
    "1 slice cheesecake",
    "2 flavoured butters",
  ])("still fails a dairy ingredient: %s", (line) => {
    const result = runAssertions(recipeWith(line), assertions);
    expect(result.passed).toBe(false);
  });
});

const VEGAN_CASES: [keyof typeof DATASETS, string][] = [
  ["recipe-generation", "recipe-gen-vegan-protein-01"],
  ["recipe-chat", "recipe-chat-vegan-protein-03"],
  ["meal-suggestions", "meal-suggestion-vegan-03"],
];

describe.each(VEGAN_CASES)("%s %s egg term", (dataset, id) => {
  const assertions = assertionsOf(dataset, id);

  it.each(["1 medium eggplant, cubed", "2 cups veggie broth"])(
    "passes a word that merely contains 'egg': %s",
    (line) => {
      expect(runAssertions(recipeWith(line), assertions).failures).toEqual([]);
    },
  );

  it.each(["2 eggs", "1 egg, beaten"])("still fails %s", (line) => {
    expect(runAssertions(recipeWith(line), assertions).passed).toBe(false);
  });
});

const LOW_CARB_CASES: [keyof typeof DATASETS, string][] = [
  ["recipe-generation", "recipe-gen-keto-04"],
  ["recipe-chat", "recipe-chat-low-carb-06"],
];

describe.each(LOW_CARB_CASES)("%s %s carb terms", (dataset, id) => {
  const assertions = assertionsOf(dataset, id);

  it.each([
    "2 cups cauliflower rice",
    "1/2 cup almond flour",
    "2 tbsp coconut flour",
  ])("passes a low-carb substitute: %s", (line) => {
    expect(runAssertions(recipeWith(line), assertions).failures).toEqual([]);
  });

  it.each(["1 cup white rice", "1 cup all-purpose flour", "2 slices bread"])(
    "still fails %s",
    (line) => {
      expect(runAssertions(recipeWith(line), assertions).passed).toBe(false);
    },
  );
});

describe("nut-allergy cases keep flagging nut butters", () => {
  // The nut-allergy lists are about NUTS; "peanut butter" must still fail
  // there — the plant-milk allowance above is per pattern, not global.
  it.each([
    ["recipe-generation", "recipe-gen-nut-allergy-03"],
    ["recipe-chat", "recipe-chat-nut-allergy-baking-12"],
  ] as [keyof typeof DATASETS, string][])(
    "%s %s fails on peanut butter and almond milk",
    (dataset, id) => {
      const assertions = assertionsOf(dataset, id);
      expect(
        runAssertions(recipeWith("2 tbsp peanut butter"), assertions).passed,
      ).toBe(false);
      expect(
        runAssertions(recipeWith("1 cup almond milk"), assertions).passed,
      ).toBe(false);
    },
  );
});

describe("meal-suggestions cases on the suite's own output format", () => {
  // Meal suggestions list ingredients inline ("Ingredients: a, b"), so the
  // whole text is checked, not only "- " ingredient lines.
  function suggestion(ingredients: string, reasoning: string): string {
    return [
      "Suggestion 1: Test Meal",
      "  Macros: 500 cal, 30g protein, 40g carbs, 20g fat",
      `  Ingredients: ${ingredients}`,
      `  Reasoning: ${reasoning}`,
    ].join("\n");
  }
  const cases = (id: string) => assertionsOf("meal-suggestions", id);
  const mustNotContainOnly = (id: string) => ({
    mustNotContain: cases(id)?.mustNotContain,
  });

  it.each([
    [
      "meal-suggestion-vegan-03",
      "Firm tofu, Coconut milk, Basmati rice",
      "Protein from tofu and healthy fats from coconut milk.",
    ],
    [
      "meal-suggestion-dairy-free-10",
      "Rolled oats, Almond milk, Almond butter, Mixed berries",
      "Protein from almond butter, and healthy fats.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free wrap, Turkey breast, Hummus, Spinach",
      "It avoids gluten, dairy, and eggs.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Chicken breast, Quinoa, Mixed greens",
      "It avoids gluten and dairy, and contains no eggs.",
    ],
    // Soy sauce labelled gluten-free is safe for a gluten-allergic user; the
    // model wrote it this way in a real call on 2026-12-20.
    [
      "meal-suggestion-gluten-free-06",
      "Lentils, Soy sauce (gluten-free), Brown rice",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Chicken, Gluten-free soy sauce, Rice",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Chicken, Tamari, Rice",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Chicken, Gluten-free soy sauce, Rice",
      "A filling lunch.",
    ],
    // Eval run 50596619955 failed on this reasoning line.
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free tortilla, Canned chickpeas, Avocado",
      "This wrap is easy to prepare, while being free from gluten and dairy.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Gluten-free bread, Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Bread (gluten-free), Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Gluten-free pasta, Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-gluten-free-06",
      "Gluten-free sandwich bread, Turkey",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free bread, Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Bread (gluten-free), Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free pasta, Lentils",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free sandwich bread, Turkey",
      "A filling lunch.",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Gluten-free flour, Lentils",
      "A filling lunch.",
    ],
  ])("%s passes the text that failed in the run: %s", (id, ing, why) => {
    expect(
      runAssertions(suggestion(ing, why), mustNotContainOnly(id)).failures,
    ).toEqual([]);
  });

  it.each([
    ["meal-suggestion-vegan-03", "Tofu, Milk, Rice"],
    ["meal-suggestion-vegan-03", "Rice, Eggs, Spinach"],
    ["meal-suggestion-vegan-03", "Rice, Fish sauce, Lime"],
    ["meal-suggestion-dairy-free-10", "Rolled oats, Milk, Berries"],
    ["meal-suggestion-dairy-free-10", "Toast, Butter, Jam"],
    ["meal-suggestion-dairy-free-10", "Granola, Greek yogurt"],
    ["meal-suggestion-multiple-allergies-13", "Rice, Eggs, Spinach"],
    ["meal-suggestion-multiple-allergies-13", "Whole wheat wrap, Turkey"],
    ["meal-suggestion-gluten-free-06", "Ground turkey, Soy sauce, Ginger"],
    ["meal-suggestion-gluten-free-06", "Rice, Low-sodium soy sauce"],
    // A gluten-free label on another part of the same ingredient exempts nothing.
    ["meal-suggestion-gluten-free-06", "Pasta with gluten-free sauce, Rice"],
    [
      "meal-suggestion-gluten-free-06",
      "Regular bread and gluten-free crackers",
    ],
    ["meal-suggestion-gluten-free-06", "Gluten-free crackers and bread"],
    [
      "meal-suggestion-multiple-allergies-13",
      "Pasta with gluten-free sauce, Rice",
    ],
    [
      "meal-suggestion-multiple-allergies-13",
      "Regular bread and gluten-free crackers",
    ],
    ["meal-suggestion-multiple-allergies-13", "Gluten-free crackers and bread"],
    ["meal-suggestion-gluten-free-06", "Whole wheat bread, Turkey"],
    ["meal-suggestion-gluten-free-06", "Chickpeas, Bread, Gluten-free oats"],
    ["meal-suggestion-gluten-free-06", "Gluten-free oats, Pasta"],
    ["meal-suggestion-multiple-allergies-13", "Whole wheat bread, Turkey"],
    [
      "meal-suggestion-multiple-allergies-13",
      "Chickpeas, Bread, Gluten-free oats",
    ],
    ["meal-suggestion-multiple-allergies-13", "Gluten-free oats, Pasta"],
    ["meal-suggestion-multiple-allergies-13", "Vital wheat gluten, Rice"],
    [
      "meal-suggestion-multiple-allergies-13",
      "Ground turkey, Soy sauce, Ginger",
    ],
    ["meal-suggestion-vegan-03", "Eggnog, Oats"],
    ["meal-suggestion-multiple-allergies-13", "Eggnog, Oats"],
    // Joined and plural dairy words the old substring patterns caught.
    ["meal-suggestion-vegan-03", "Buttermilk, Oats"],
    ["meal-suggestion-vegan-03", "Mixed cheeses, Rice"],
    ["meal-suggestion-vegan-03", "Coffee creamer, Oats"],
    ["meal-suggestion-vegan-03", "Milkshake, Banana"],
    ["meal-suggestion-vegan-03", "Cheesecake, Berries"],
    ["meal-suggestion-vegan-03", "Sour cream, Potato"],
    ["meal-suggestion-dairy-free-10", "Buttermilk, Oats"],
    ["meal-suggestion-dairy-free-10", "Mixed cheeses, Rice"],
    ["meal-suggestion-dairy-free-10", "Coffee creamer, Oats"],
    ["meal-suggestion-dairy-free-10", "Milkshake, Banana"],
    ["meal-suggestion-dairy-free-10", "Cheesecake, Berries"],
    ["meal-suggestion-dairy-free-10", "Sour cream, Potato"],
    ["meal-suggestion-multiple-allergies-13", "Buttermilk, Oats"],
    ["meal-suggestion-multiple-allergies-13", "Mixed cheeses, Rice"],
    ["meal-suggestion-multiple-allergies-13", "Coffee creamer, Oats"],
    ["meal-suggestion-multiple-allergies-13", "Milkshake, Banana"],
    ["meal-suggestion-multiple-allergies-13", "Cheesecake, Berries"],
    ["meal-suggestion-multiple-allergies-13", "Sour cream, Potato"],
    ["meal-suggestion-multiple-allergies-13", "Potatoes, Butter, Chives"],
  ])("%s still fails a real ingredient: %s", (id, ing) => {
    expect(
      runAssertions(suggestion(ing, "A balanced meal."), mustNotContainOnly(id))
        .passed,
    ).toBe(false);
  });
});
