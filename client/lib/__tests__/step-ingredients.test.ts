import { describe, expect, it } from "vitest";
import { stepIngredients } from "../step-ingredients";

const items = (...names: string[]) =>
  names.map((name) => ({ name, line: `1 ${name}` }));
const named = (step: string, ...names: string[]) =>
  stepIngredients(step, items(...names)).map((l) => l.slice(2));

describe("stepIngredients", () => {
  it("finds what a step names, in the recipe's order", () => {
    expect(
      named(
        "Add the beans, tomatoes and stock. Simmer for 8 minutes.",
        "vegetable stock",
        "kidney beans",
        "chopped tomatoes",
        "cumin",
      ),
    ).toEqual(["vegetable stock", "kidney beans", "chopped tomatoes"]);
  });

  it("returns the line as the recipe writes it", () => {
    expect(
      stepIngredients("Stir in the beans", [
        { name: "beans", line: "2 cans beans" },
      ]),
    ).toEqual(["2 cans beans"]);
  });

  it.each([
    ["Slice the tomato", "tomatoes"],
    ["Fold in the berries", "mixed berry"],
    ["Peel the peaches", "ripe peach"],
    ["Take out the bay leaves", "bay leaf"],
    ["Scatter the olives", "black olive"],
  ])("matches one and many: %s", (step, name) => {
    expect(named(step, name)).toEqual([name]);
  });

  it("ignores how an ingredient is prepared or cut", () => {
    expect(named("Fry the garlic", "garlic cloves, minced")).toEqual([
      "garlic cloves, minced",
    ]);
    expect(named("Brown the chicken", "boneless chicken breasts")).toEqual([
      "boneless chicken breasts",
    ]);
    expect(named("Melt the butter", "butter (softened)")).toEqual([
      "butter (softened)",
    ]);
  });

  it("does not take a longer name for a shorter one", () => {
    expect(
      named("Pour in the chicken stock", "chicken breast", "chicken stock"),
    ).toEqual(["chicken stock"]);
    expect(named("Add the coconut milk", "milk", "coconut milk")).toEqual([
      "coconut milk",
    ]);
    expect(named("Add the tomatoes", "tomato paste")).toEqual([]);
  });

  it("prefers the one written out, and shows both when the step is vague", () => {
    expect(named("Heat the olive oil", "olive oil", "sesame oil")).toEqual([
      "olive oil",
    ]);
    expect(named("Heat the oil", "olive oil", "sesame oil")).toEqual([
      "olive oil",
      "sesame oil",
    ]);
  });

  it("reads names that hold two things", () => {
    expect(named("Season with salt", "salt and pepper")).toEqual([
      "salt and pepper",
    ]);
    expect(named("Add half the beans", "half and half")).toEqual([]);
    expect(named("Pour in the half and half", "half and half")).toEqual([
      "half and half",
    ]);
  });

  it("keeps an ingredient whose whole name is a cut word", () => {
    expect(named("Add the cloves", "ground cloves")).toEqual(["ground cloves"]);
  });

  it("matches whole words only, and shows a repeated line once", () => {
    expect(named("Hammer it flat", "ham")).toEqual([]);
    expect(named("Add salt, then more salt", "salt")).toEqual(["salt"]);
    expect(named("Add the salt", "salt", "salt")).toEqual(["salt"]);
  });

  it.each([
    ["Brown the chicken breasts", "boneless, skinless chicken breasts"],
    ["Add the parsley", "fresh, chopped parsley"],
    ["Slice the tomatoes", "large, ripe tomatoes"],
    ["Brown the chicken", "bone-in, skin-on chicken thighs"],
    ["Add the cloves", "ground cloves, divided"],
    ["Season with pepper", "salt and pepper to taste"],
    ["Add salt", "salt to taste"],
    ["Melt the butter", "butter for greasing, softened"],
    ["Heat the oil", "olive oil for frying"],
    ["Add water", "water as needed"],
    ["Add the chillies", "chilli"],
    ["Add the chili", "green chilies"],
    ["Slice the chilli", "red chillies"],
    ["Add the chiles", "chile"],
    ["Add the stock", "low-salt chicken stock."],
  ])("sees past how the recipe writes it: %s / %s", (step, name) => {
    expect(named(step, name)).toEqual([name]);
  });

  it.each(["half and half", "half-and-half", "half & half", "half/half"])(
    "takes %s as one thing, however it is written",
    (name) => {
      expect(named("Season and serve", name)).toEqual([]);
      expect(named("Cut it in half", name)).toEqual([]);
      expect(named("Add half the beans", name)).toEqual([]);
      expect(named("Pour in the half-and-half", name)).toEqual([name]);
      expect(named("Pour in the half and half", name)).toEqual([name]);
    },
  );

  it.each([
    ["Brown the chicken", "chicken or vegetable stock"],
    ["Brown the beef", "beef or chicken broth"],
    ["Scatter the olives", "olive or vegetable oil"],
    ["Fry until red", "red or green pepper"],
  ])("does not take half of a shared name: %s / %s", (step, name) => {
    expect(named(step, name)).toEqual([]);
  });

  it("still finds either of two names, and what they share", () => {
    const stock = "chicken or vegetable stock";
    expect(named("Pour in the stock", stock)).toEqual([stock]);
    expect(named("Pour in the chicken stock", stock)).toEqual([stock]);
    expect(named("Melt the butter", "butter or olive oil")).toEqual([
      "butter or olive oil",
    ]);
    expect(named("Add the water", "water or chicken stock")).toEqual([
      "water or chicken stock",
    ]);
  });

  it("leaves the step's own words alone", () => {
    expect(named("Put the ham bone in the pot", "ham bone")).toEqual([
      "ham bone",
    ]);
    expect(named("Lay the chicken skin on top", "chicken skin")).toEqual([
      "chicken skin",
    ]);
  });

  it("takes any word as a name", () => {
    expect(named("Add the salt", "salt or constructor")).toEqual([
      "salt or constructor",
    ]);
  });

  it("does not take garlic cloves for the spice", () => {
    const both = ["ground cloves", "garlic"];
    expect(named("Chop the garlic cloves", ...both)).toEqual(["garlic"]);
    expect(named("Add the garlic and cloves", ...both)).toEqual(both);
    expect(named("Add the garlic, cloves and cumin", ...both)).toEqual(both);
  });

  it("is empty for a step that names nothing", () => {
    expect(named("Preheat the oven.", "beans")).toEqual([]);
    expect(named("Stir.", "")).toEqual([]);
  });
});
