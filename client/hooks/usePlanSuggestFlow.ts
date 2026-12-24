import { isDuplicateInFlight } from "@/lib/api-error";
import { useCallback, useState } from "react";
import * as Haptics from "expo-haptics";

import { useAddMealPlanItem } from "@/hooks/useMealPlan";
import { useConfirmPlanPick } from "@/hooks/useConfirmPlanPick";
import {
  pickedFromIngredientNames,
  withAllergenNote,
} from "@/components/meal-plan/pick-allergen-utils";
import { useHaptics } from "@/hooks/useHaptics";
import { useToast } from "@/context/ToastContext";
import {
  suggestionToPlanItem,
  type MealType,
} from "@/components/meal-plan/meal-plan-utils";
import { formatPlanAddSuccess } from "@/components/meal-plan/plan-add-copy";
import type { MealSuggestion } from "@shared/types/meal-suggestions";

interface UsePlanSuggestFlowOptions {
  /** The day a chosen suggestion is added to (YYYY-MM-DD, local). */
  dateStr: string;
  initialMealType: MealType;
  /** The plan includes AI meal suggestions; otherwise a tap upsells. */
  canSuggest: boolean;
}

/**
 * "Suggest a meal" on a meal-plan screen: a tap opens the suggestions modal
 * for that meal (or the upgrade modal when the plan lacks the feature), and a
 * chosen suggestion is added to `dateStr` in one server call. The upgrade
 * modal's setter is returned too, for a screen's other upsells.
 */
export function usePlanSuggestFlow({
  dateStr,
  initialMealType,
  canSuggest,
}: UsePlanSuggestFlowOptions) {
  const haptics = useHaptics();
  const toast = useToast();
  const { mutateAsync: addMealPlanItem } = useAddMealPlanItem();
  const confirmPick = useConfirmPlanPick();
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [suggestModalVisible, setSuggestModalVisible] = useState(false);
  const [suggestMealType, setSuggestMealType] =
    useState<MealType>(initialMealType);

  const handleSuggest = useCallback(
    (mealType: MealType) => {
      if (!canSuggest) {
        haptics.notification(Haptics.NotificationFeedbackType.Warning);
        setShowUpgradeModal(true);
        return;
      }
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      setSuggestMealType(mealType);
      setSuggestModalVisible(true);
    },
    [canSuggest, haptics],
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: MealSuggestion) => {
      // The allergen check comes first. The recipe is not saved yet, so its
      // ingredients get the derivation the server runs on save. Worked out
      // before the try: React Compiler bails on `??` or an early return in one.
      const meal = pickedFromIngredientNames(
        (suggestion.ingredients ?? []).map((i) => i.name),
      );
      try {
        const pick = await confirmPick({
          slot: { plannedDate: dateStr, mealType: suggestMealType },
          meal,
        });
        if (pick.proceed) {
          // One server call: the recipe and its plan item are created in a
          // single transaction, so a failure leaves nothing behind.
          await addMealPlanItem(
            suggestionToPlanItem(suggestion, dateStr, suggestMealType),
          );
          // The modal closes, so confirm with a toast (fires its own Success).
          toast.success(
            withAllergenNote(
              formatPlanAddSuccess(dateStr, suggestMealType),
              pick.note,
            ),
          );
          setSuggestModalVisible(false);
        }
      } catch (error) {
        if (!isDuplicateInFlight(error)) {
          toast.error(
            "Couldn't add the suggestion to your plan. Please try again.",
          );
        }
      }
    },
    [addMealPlanItem, confirmPick, dateStr, suggestMealType, toast],
  );

  const closeSuggest = useCallback(() => setSuggestModalVisible(false), []);

  return {
    suggestModalVisible,
    suggestMealType,
    handleSuggest,
    handleSelectSuggestion,
    closeSuggest,
    showUpgradeModal,
    setShowUpgradeModal,
  };
}
