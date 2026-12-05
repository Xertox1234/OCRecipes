import { deriveRecipeAllergens } from "@shared/constants/allergens";
import {
  UNCHECKED_MEAL,
  getPickWarning,
  pickNeedsCheck,
  type PickedMeal,
  type PickWarning,
} from "@shared/lib/meal-plan/pick-allergens";
import type { PlanFamily } from "@/hooks/useFamily";
import type { PlanAudienceChoice } from "@/lib/plan-audience";

// The check itself lives in shared code so the web planner runs the same one.
export {
  UNCHECKED_MEAL,
  getPickWarning,
  pickNeedsCheck,
  pickedFromRecipe,
  type PickedMeal,
  type PickWarning,
} from "@shared/lib/meal-plan/pick-allergens";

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

/** The confirm step for a clash: the add goes ahead only on "Add anyway". */
export function pickClashPrompt(lines: string[]): {
  title: string;
  message: string;
  confirm: string;
  cancel: string;
} {
  return {
    title: "Allergy check",
    message: `${lines.join("\n")}\n\nAdd it to the plan anyway?`,
    confirm: "Add anyway",
    cancel: "Cancel",
  };
}

/** A meal in a plan saved in one go (the pantry-generated plan). */
export interface BatchMeal {
  title: string;
  meal: PickedMeal;
}

const SELF_CHOICE: PlanAudienceChoice = {
  audience: "self",
  familyProfileId: null,
};

/**
 * The allergen check before a whole generated plan is saved (owner decision
 * 2026-11-28): one summary of every clashing meal, not one confirm per meal.
 * The plan's meals are the user's own, so only the user's allergies count. A
 * clash outranks a meal that cannot be checked.
 */
export function getBatchWarning(
  meals: BatchMeal[],
  family: PlanFamily,
): PickWarning {
  if (!pickNeedsCheck(SELF_CHOICE, family)) return null;
  const lines: string[] = [];
  let unchecked = false;
  for (const { title, meal } of meals) {
    const w = getPickWarning(meal, SELF_CHOICE, family);
    if (w?.kind === "clash") {
      for (const line of w.lines) lines.push(`${title}: ${line}`);
    } else if (w?.kind === "unchecked") {
      unchecked = true;
    }
  }
  if (lines.length > 0) return { kind: "clash", lines };
  return unchecked ? { kind: "unchecked" } : null;
}

/** The confirm step before saving a plan with a clash. */
export function batchClashPrompt(lines: string[]): {
  title: string;
  message: string;
  confirm: string;
  cancel: string;
} {
  return {
    title: "Allergy check",
    message: `${lines.join("\n")}\n\nSave the plan anyway?`,
    confirm: "Save anyway",
    cancel: "Cancel",
  };
}

/** The success toast, with the "not checked" note when there is one. */
export function withAllergenNote(message: string, note: string | null): string {
  return note ? `${message}. ${note}.` : message;
}
