import { z } from "zod";

export const photoIntents = [
  "log",
  "identify",
  "recipe",
  "calories",
  "menu",
  "label",
] as const;
export const photoIntentSchema = z.enum(photoIntents);
export type PhotoIntent = z.infer<typeof photoIntentSchema>;

export const foodCategories = [
  "protein",
  "vegetable",
  "grain",
  "fruit",
  "dairy",
  "beverage",
  "other",
] as const;
export const foodCategorySchema = z.enum(foodCategories);
export type FoodCategory = z.infer<typeof foodCategorySchema>;

/**
 * Preparation options per food category.
 * Every category includes "As Served" as the default.
 */
export const PREPARATION_OPTIONS: Record<FoodCategory, string[]> = {
  protein: [
    "As Served",
    "Raw",
    "Grilled",
    "Pan-Fried",
    "Deep-Fried",
    "Baked",
    "Roasted",
    "Steamed",
    "Boiled",
    "Sautéed",
  ],
  vegetable: [
    "As Served",
    "Raw",
    "Steamed",
    "Sautéed",
    "Roasted",
    "Boiled",
    "Grilled",
    "Stir-Fried",
  ],
  grain: ["As Served", "Steamed", "Boiled", "Fried", "Baked"],
  fruit: ["As Served", "Raw", "Baked", "Grilled"],
  dairy: ["As Served"],
  beverage: ["As Served"],
  other: ["As Served", "Raw", "Cooked"],
};

/** "Sautéed" → "sauteed", "Pan-Fried" → "pan fried". */
const normalizePrep = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/-/g, " ")
    .trim()
    .toLowerCase();

/** What a lookup name says about cooking: the picker's methods and more. */
const PREP_WORDS = new Set(
  [
    ...Object.values(PREPARATION_OPTIONS).flat(),
    "Braised",
    "Broiled",
    "Drained",
    "Poached",
    "Scrambled",
    "Stewed",
    "Toasted",
  ].map(normalizePrep),
);

/**
 * The text to look a food up by after a new preparation is picked:
 * "chicken, breast, grilled" picked as Roasted → "chicken, breast, roasted".
 * The old preparation must go: the food databases match on every word, so
 * "chicken, breast, grilled, roasted" finds nothing.
 */
export function prepLookupName(
  food: { name: string; lookupName?: string },
  method: string,
): string {
  const [head, ...details] = (food.lookupName ?? food.name).split(",");
  const kept = details.filter((part) => !PREP_WORDS.has(normalizePrep(part)));
  return [head, ...kept, method.toLowerCase()].map((p) => p.trim()).join(", ");
}

/**
 * Per-intent configuration describing what each intent requires.
 */
export const INTENT_CONFIG: Record<
  PhotoIntent,
  {
    needsNutrition: boolean;
    needsSession: boolean;
    canLog: boolean;
    label: string;
  }
> = {
  log: {
    needsNutrition: true,
    needsSession: true,
    canLog: true,
    label: "Log this meal",
  },
  identify: {
    needsNutrition: false,
    needsSession: false,
    canLog: false,
    label: "Just identify",
  },
  recipe: {
    needsNutrition: false,
    needsSession: false,
    canLog: false,
    label: "Find recipes",
  },
  calories: {
    needsNutrition: true,
    needsSession: false,
    canLog: false,
    label: "Quick calorie check",
  },
  menu: {
    needsNutrition: false,
    needsSession: false,
    canLog: false,
    label: "Scan restaurant menu",
  },
  label: {
    needsNutrition: false,
    needsSession: true,
    canLog: true,
    label: "Scan nutrition label",
  },
};

/** Schema for preparation methods stored in scannedItems JSONB */
export const preparationMethodSchema = z.object({
  name: z.string(),
  method: z.string(),
});
export type PreparationMethod = z.infer<typeof preparationMethodSchema>;
