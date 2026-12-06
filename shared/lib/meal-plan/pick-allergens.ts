// The allergen check for a meal about to be added to the plan. Shared so the
// phone and the web planner decide "clash", "not checked" or "nothing to say"
// by the same rule (the phone re-exports these from pick-allergen-utils.ts).
import {
  deriveRecipeAllergens,
  type DerivedRecipeAllergen,
} from "@shared/constants/allergens";
import type { Allergy, FamilyProfile } from "@shared/schema";
import type { MealAudience } from "@shared/types/family";

import { describeClash, getEaters, getMealClashes } from "./family";

/** Who the picked meal is for. */
export interface PickAudience {
  audience: MealAudience;
  familyProfileId: number | null;
}

/** The people whose allergies count: the user and the family profiles. */
export interface PickFamily {
  profiles: FamilyProfile[];
  userAllergies: Allergy[];
}

/**
 * What is known about a meal at the moment it is picked: its allergens, or
 * null when they cannot be checked (not derived yet, no ingredients stored,
 * or the recipe could not be read).
 */
export interface PickedMeal {
  allergens: DerivedRecipeAllergen[] | null;
}

export const UNCHECKED_MEAL: PickedMeal = { allergens: null };

/**
 * A saved recipe. A recipe with no ingredients is stored with an empty
 * allergen list, which reads as "none found": it was never analysed, so it
 * is not checked, never safe.
 */
export function pickedFromRecipe(recipe: {
  allergens: DerivedRecipeAllergen[] | null;
  ingredients: readonly unknown[];
}): PickedMeal {
  return recipe.ingredients.length > 0
    ? { allergens: recipe.allergens }
    : UNCHECKED_MEAL;
}

/**
 * A recipe not saved yet: the same derivation the server runs on save. The
 * server first collapses runs of whitespace (`normalizeTitle`), and the
 * allergen keywords match multi-word text, so a pasted "monkey\u00a0nut" must
 * be read as "monkey nut" here too or it would miss a clash the server finds.
 */
export function pickedFromIngredientNames(names: string[]): PickedMeal {
  const tidy = names
    .map((n) => n.trim().split(/\s+/).join(" "))
    .filter(Boolean);
  return tidy.length > 0
    ? { allergens: deriveRecipeAllergens(tidy) }
    : UNCHECKED_MEAL;
}

/** A clash to confirm, a meal that could not be checked, or nothing to say. */
export type PickWarning =
  | { kind: "clash"; lines: string[] }
  | { kind: "unchecked" }
  | null;

function isMissingProfile(choice: PickAudience, family: PickFamily): boolean {
  return (
    choice.audience === "profile" &&
    !family.profiles.some((p) => p.id === choice.familyProfileId)
  );
}

/** Whether anyone the meal is for has an allergy: otherwise nothing to check. */
export function pickNeedsCheck(
  choice: PickAudience,
  family: PickFamily,
): boolean {
  // A profile missing from the list may still exist on the server: its
  // allergies are unknown, so it is checked (and comes out "not checked").
  if (isMissingProfile(choice, family)) return true;
  return getEaters(
    choice,
    { allergies: family.userAllergies },
    family.profiles,
  ).some((e) => e.allergies.length > 0);
}

/**
 * The allergen check for a meal about to be added to the plan, against
 * whoever it is for (owner decision 2026-11-20). The day screen's clash rule;
 * a possible allergen warns too. Unknown allergens are never passed as safe.
 */
export function getPickWarning(
  meal: PickedMeal,
  choice: PickAudience,
  family: PickFamily,
): PickWarning {
  if (isMissingProfile(choice, family)) return { kind: "unchecked" };
  const eaters = getEaters(
    choice,
    { allergies: family.userAllergies },
    family.profiles,
  );
  const clashes = getMealClashes(
    { recipe: { allergens: meal.allergens }, scannedItem: null },
    eaters,
  );
  if (clashes === "unknown") return { kind: "unchecked" };
  return clashes.length > 0
    ? { kind: "clash", lines: clashes.map(describeClash) }
    : null;
}
