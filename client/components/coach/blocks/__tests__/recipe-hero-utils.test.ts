import {
  askAddToGroceries,
  askAddToPlan,
  heroMeta,
  scaledIngredientLines,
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

describe("asks", () => {
  it("asks the Coach, which answers with a card to confirm", () => {
    expect(askAddToPlan("Berry smoothie")).toBe(
      'Add "Berry smoothie" to my meal plan',
    );
    expect(askAddToGroceries("Berry smoothie", 4)).toBe(
      'Add the ingredients for "Berry smoothie" (4 servings) to my grocery list',
    );
    expect(askAddToGroceries("Toast", 1)).toBe(
      'Add the ingredients for "Toast" (1 serving) to my grocery list',
    );
    expect(askAddToGroceries("Toast", null)).toBe(
      'Add the ingredients for "Toast" to my grocery list',
    );
  });
});
