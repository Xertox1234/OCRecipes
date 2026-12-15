import { describe, it, expect } from "vitest";
import { categorizeIngredient } from "../grocery-categories";

describe("categorizeIngredient", () => {
  it("files common typed shopping words", () => {
    const rows: [string, string][] = [
      ["Milk", "dairy"],
      ["Eggs", "dairy"],
      ["Apples", "produce"],
      ["Mince", "meat"],
      ["Chopped tomatoes", "produce"],
      ["Bread", "bakery"],
      ["Coffee", "beverages"],
      ["Cereal", "grains"],
      ["Champagne", "beverages"],
      ["Bob's Red Sauce", "other"],
    ];
    for (const [name, category] of rows) {
      expect(categorizeIngredient(name), name).toBe(category);
    }
  });

  it("files 'mince' as meat without pulling minced things into meat", () => {
    expect(categorizeIngredient("mince")).toBe("meat");
    expect(categorizeIngredient("minced mint")).toBe("produce");
    expect(categorizeIngredient("minced lime")).toBe("produce");
    expect(categorizeIngredient("minced fish")).toBe("seafood");
    expect(categorizeIngredient("minced beef")).toBe("meat");
  });

  it("files a name ending in the word 'mince' as meat", () => {
    expect(categorizeIngredient("Lean mince")).toBe("meat");
    expect(categorizeIngredient("extra lean  mince ")).toBe("meat");
    expect(categorizeIngredient("Turkey mince")).toBe("meat");
    // A whole word only: "mincemeat" stays out of meat.
    expect(categorizeIngredient("Jar of mincemeat")).not.toBe("meat");
  });

  it("keeps meat-free mince out of meat", () => {
    for (const name of [
      "fruit mince",
      "soy mince",
      "veggie mince",
      "Vegan mince",
      "vegetarian mince",
      "plant-based mince",
      "Quorn mince",
      "meat-free mince",
    ]) {
      expect(categorizeIngredient(name), name).not.toBe("meat");
    }
  });

  it("does not file household items under a food aisle", () => {
    // Each of these contains a food keyword ("ham" in shampoo, "roll").
    for (const name of [
      "Shampoo",
      "Kitchen roll",
      "Toilet roll",
      "Toilet paper",
      "Paper towels",
      "Dish soap",
      "Toothpaste",
      "Foil",
      "Bin bags",
      "Laundry detergent",
    ]) {
      expect(categorizeIngredient(name), name).toBe("other");
    }
  });
});
