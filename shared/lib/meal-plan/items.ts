import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
import { countsTowardUser } from "./family";
import type { MealSuggestion } from "@shared/types/meal-suggestions";
import type { MealTypeId } from "@shared/constants/meal-types";

/** The four meals, from the one shared list. */
export type MealType = MealTypeId;

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

export type ItemMacros = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

/**
 * Returns the meal type that should be auto-expanded based on current hour.
 * <11 → breakfast, 11-14 → lunch, 14-17 → snack, >=17 → dinner
 */
export function getAutoExpandedMealType(hour?: number): MealType {
  const h = hour ?? new Date().getHours();
  if (h < 11) return "breakfast";
  if (h < 14) return "lunch";
  if (h < 17) return "snack";
  return "dinner";
}

/**
 * The meal sections a day opens with: every meal that has something planned,
 * so the dishes show without a tap, and on today also the meal for this hour.
 * Another day ignores the clock.
 */
export function getInitialExpandedMealTypes(
  plannedMealTypes: Iterable<MealType>,
  isToday: boolean,
  hour?: number,
): Set<MealType> {
  const open = new Set<MealType>(plannedMealTypes);
  if (isToday) open.add(getAutoExpandedMealType(hour));
  return open;
}

/**
 * Extracts macros from a meal plan item's recipe or scannedItem, multiplied by servings.
 * Returns null for orphaned items (no recipe or scannedItem).
 */
export function computeItemMacros(
  item: MealPlanItemWithRelations,
): ItemMacros | null {
  const servings = parseFloat(item.servings || "1");
  const recipe = item.recipe;
  const scannedItem = item.scannedItem;

  if (recipe) {
    return {
      calories: Math.round(
        parseFloat(recipe.caloriesPerServing || "0") * servings,
      ),
      protein: Math.round(
        parseFloat(recipe.proteinPerServing || "0") * servings,
      ),
      carbs: Math.round(parseFloat(recipe.carbsPerServing || "0") * servings),
      fat: Math.round(parseFloat(recipe.fatPerServing || "0") * servings),
    };
  }

  if (scannedItem) {
    return {
      calories: Math.round(parseFloat(scannedItem.calories || "0") * servings),
      protein: Math.round(parseFloat(scannedItem.protein || "0") * servings),
      carbs: Math.round(parseFloat(scannedItem.carbs || "0") * servings),
      fat: Math.round(parseFloat(scannedItem.fat || "0") * servings),
    };
  }

  return null;
}

/**
 * Computes item count and total calories for a meal section (used in collapsed header).
 */
export function computeMealSectionSummary(items: MealPlanItemWithRelations[]): {
  itemCount: number;
  totalCalories: number;
} {
  let totalCalories = 0;
  for (const item of items) {
    // A profile's own meal is not the user's nutrition.
    if (!countsTowardUser(item)) continue;
    const macros = computeItemMacros(item);
    if (macros) {
      totalCalories += macros.calories;
    }
  }
  return { itemCount: items.length, totalCalories };
}

/**
 * The name a plan item shows: its recipe's title or scanned product's name,
 * "Item removed" once both are gone.
 */
export function getPlanItemName(item: MealPlanItemWithRelations): string {
  const isOrphaned =
    !item.recipe && !item.scannedItem && !item.recipeId && !item.scannedItemId;
  if (isOrphaned) return "Item removed";
  return item.recipe?.title || item.scannedItem?.productName || "Unknown item";
}

/** A closed meal's dishes on one line: "Lemon Chicken, Greek Yogurt". */
export function formatDishList(items: MealPlanItemWithRelations[]): string {
  return items.map(getPlanItemName).join(", ");
}

/**
 * Formats macros into a compact string: "350 cal · 12g P · 45g C · 8g F"
 */
export function formatMacroLine(macros: ItemMacros): string {
  return `${macros.calories} cal \u00B7 ${macros.protein}g P \u00B7 ${macros.carbs}g C \u00B7 ${macros.fat}g F`;
}

/**
 * The single add request for an AI meal suggestion: the recipe travels inline
 * so the server creates it and its plan item in one transaction, and a
 * failure leaves nothing behind.
 */
export function suggestionToPlanItem(
  suggestion: MealSuggestion,
  plannedDate: string,
  mealType: MealType,
) {
  return {
    recipe: {
      title: suggestion.title,
      description: suggestion.description,
      difficulty: suggestion.difficulty,
      prepTimeMinutes: suggestion.prepTimeMinutes,
      instructions: suggestion.instructions,
      dietTags: suggestion.dietTags,
      sourceType: "ai_suggestion" as const,
      caloriesPerServing: suggestion.calories,
      proteinPerServing: suggestion.protein,
      carbsPerServing: suggestion.carbs,
      fatPerServing: suggestion.fat,
      ingredients: suggestion.ingredients?.map((ing) => ({
        name: ing.name,
        quantity: ing.quantity,
        unit: ing.unit,
      })),
    },
    plannedDate,
    mealType,
  };
}
