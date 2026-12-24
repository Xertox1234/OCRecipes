import {
  getPickWarning,
  pickNeedsCheck,
  type PickedMeal,
  type PickWarning,
} from "@shared/lib/meal-plan/pick-allergens";
import { ALLERGENS_NOT_CHECKED } from "@/components/meal-plan/family-utils";
import type { PlanFamily } from "@/hooks/useFamily";
import type { PlanAudienceChoice } from "@/lib/plan-audience";

// The check itself lives in shared code so the web planner runs the same one.
export {
  UNCHECKED_MEAL,
  getPickWarning,
  pickNeedsCheck,
  pickedFromIngredientNames,
  pickedFromRecipe,
  type PickedMeal,
  type PickWarning,
} from "@shared/lib/meal-plan/pick-allergens";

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
 * clash asks first, and the same list then names each meal that could not be
 * checked; with no clash those meals only get the "not checked" note.
 */
export function getBatchWarning(
  meals: BatchMeal[],
  family: PlanFamily,
): PickWarning {
  if (!pickNeedsCheck(SELF_CHOICE, family)) return null;
  const lines: string[] = [];
  const unchecked: string[] = [];
  for (const { title, meal } of meals) {
    const w = getPickWarning(meal, SELF_CHOICE, family);
    if (w?.kind === "clash") {
      for (const line of w.lines) lines.push(`${title}: ${line}`);
    } else if (w?.kind === "unchecked") {
      unchecked.push(`${title}: ${ALLERGENS_NOT_CHECKED}`);
    }
  }
  if (lines.length > 0) {
    return { kind: "clash", lines: [...lines, ...unchecked] };
  }
  return unchecked.length > 0 ? { kind: "unchecked" } : null;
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
