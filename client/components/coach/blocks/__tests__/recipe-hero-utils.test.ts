import {
  askAddToGroceries,
  askAddToPlan,
  heroMeta,
  recipeAskKey,
  scaledIngredientLines,
  sentRecipeAsks,
  yieldChoices,
} from "../recipe-hero-utils";

describe("heroMeta", () => {
  it("shows time, calories and protein, and reads them in words", () => {
    expect(
      heroMeta({ prepTime: "10 min", calories: 320, protein: 18 }),
    ).toEqual({
      text: "10 min · 320 kcal · 18 g protein",
      spoken: "10 min, 320 calories, 18 grams of protein",
    });
  });
});

describe("yieldChoices", () => {
  it("offers half, the recipe's own and double, smallest first", () => {
    expect(yieldChoices(2)).toEqual([1, 2, 4]);
    expect(yieldChoices(4)).toEqual([2, 4, 8]);
  });

  it("never offers less than one serving or repeats one", () => {
    expect(yieldChoices(1)).toEqual([1, 2]);
    expect(yieldChoices(null)).toEqual([1, 2]);
  });
});

describe("scaledIngredientLines", () => {
  const ingredients = [
    { name: "oats", quantity: "1/2", unit: "cup" },
    { name: "banana", quantity: "1", unit: "" },
    { name: "salt", quantity: "a pinch", unit: "" },
  ];

  it("lists the recipe's own amounts at its own yield", () => {
    expect(scaledIngredientLines(ingredients, 2, 2)).toEqual([
      "1/2 cup oats",
      "1 banana",
      "a pinch salt",
    ]);
  });

  it("scales numeric amounts and leaves words alone", () => {
    expect(scaledIngredientLines(ingredients, 2, 4)).toEqual([
      "1 cup oats",
      "2 banana",
      "a pinch salt",
    ]);
  });
});

// As cook mode says it: a figure it can't scale is still the recipe's own.
describe("scaledIngredientLines with an amount it can't scale", () => {
  const eggs = [
    { name: "eggs", quantity: "2-3", unit: null },
    { name: "salt", quantity: "a pinch", unit: null },
  ];

  it("says a figure was not adjusted, and leaves words alone", () => {
    expect(scaledIngredientLines(eggs, 2, 4)).toEqual([
      "2-3 eggs (not adjusted)",
      "a pinch salt",
    ]);
  });

  it("says nothing at the recipe's own size", () => {
    expect(scaledIngredientLines(eggs, 2, 2)[0]).toBe("2-3 eggs");
  });
});

describe("scaledIngredientLines at the recipe's own size", () => {
  it.each(["1/16", "3/16", "1/6", "1 1/16"])(
    "shows %s as it was written",
    (quantity) => {
      expect(
        scaledIngredientLines(
          [{ name: "cayenne", quantity, unit: "tsp" }],
          2,
          2,
        ),
      ).toEqual([`${quantity} tsp cayenne`]);
    },
  );
});

describe("asks", () => {
  // The Coach can't read a recipe's ingredients, so the ask carries them.
  it("lists the ingredients on the card, so the Coach makes none up", () => {
    expect(askAddToGroceries("Toast", 2, ["2 slices bread", "butter"])).toBe(
      'Add the ingredients for "Toast" (2 servings) to my grocery list:\n- 2 slices bread\n- butter',
    );
  });

  it("stays short enough to send, and says what it left out", () => {
    const lines = Array.from(
      { length: 60 },
      (_, i) => `${i} ${"x".repeat(60)}`,
    );
    const ask = askAddToGroceries("Stew", 4, lines);
    expect(ask.length).toBeLessThanOrEqual(2000);
    const listed = ask.split("\n- ").length - 1;
    expect(listed).toBeGreaterThan(20);
    expect(ask).toMatch(new RegExp(`\\nand ${60 - listed} more$`));
  });

  it("asks the Coach, which answers with a card to confirm", () => {
    expect(askAddToPlan("Berry smoothie")).toBe(
      'Add "Berry smoothie" to my meal plan',
    );
    expect(askAddToGroceries("Berry smoothie", 4, ["1 cup berries"])).toBe(
      'Add the ingredients for "Berry smoothie" (4 servings) to my grocery list:\n- 1 cup berries',
    );
    expect(askAddToGroceries("Toast", 1, ["1 slice bread"])).toBe(
      'Add the ingredients for "Toast" (1 serving) to my grocery list:\n- 1 slice bread',
    );
    expect(askAddToGroceries("Toast", null, ["bread"])).toBe(
      'Add the ingredients for "Toast" to my grocery list:\n- bread',
    );
  });
});

describe("recipeAskKey / sentRecipeAsks", () => {
  it("keeps each ask of a card under its own key", () => {
    expect(recipeAskKey("5-0", "plan")).toBe("5-0:plan");
    expect(recipeAskKey("5-0", "groceries")).toBe("5-0:groceries");
  });

  it("reads back which asks of this card were sent", () => {
    const used = new Set(["5-0:plan", "5-1:groceries", "9-0"]);
    expect([...sentRecipeAsks(used, "5-0")]).toEqual(["plan"]);
    expect([...sentRecipeAsks(used, "5-1")]).toEqual(["groceries"]);
    expect([...sentRecipeAsks(used, "7-0")]).toEqual([]);
    expect([...sentRecipeAsks(undefined, "5-0")]).toEqual([]);
  });
});
