import { useCallback, useState } from "react";
import { Alert, Share } from "react-native";
import { useNavigation } from "@react-navigation/native";
import * as Haptics from "expo-haptics";

import { useHaptics } from "@/hooks/useHaptics";
import { useToast } from "@/context/ToastContext";
import { usePremiumContext } from "@/context/PremiumContext";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useDiscardItem } from "@/hooks/useDiscardItem";
import type { ScanHistoryNavigationProp } from "@/types/navigation";
import type { ScannedItemResponse } from "@/types/api";

/**
 * The actions a scanned item offers, shared by the History row and the item
 * detail page: Log again, Grocery, Recipe, Share and Discard, plus the state
 * of the two sheets they open (the grocery list picker and the upgrade
 * screen). The screen renders those sheets.
 */
export function useScannedItemActions(options?: {
  /** Runs once the user confirms a discard, before the item is removed. */
  onDiscardConfirmed?: (item: ScannedItemResponse) => void;
}) {
  const onDiscardConfirmed = options?.onDiscardConfirmed;
  const navigation = useNavigation<ScanHistoryNavigationProp>();
  const haptics = useHaptics();
  const toast = useToast();
  const { isPremium, isPremiumResolved, refreshSubscription } =
    usePremiumContext();
  // The Recipe action shows its Premium lock only for a user known to be free.
  const isRecipeLocked = isPremiumResolved && !isPremium;
  // Quick Log is Premium. A free user's Log again would only open the
  // upgrade screen, so screens hide it; same rule as Home's Quick Log lock.
  const canQuickLog = usePremiumFeature("textFoodParsing");
  const isQuickLogLocked = isPremiumResolved && !canQuickLog;
  const {
    mutate: discardItem,
    isPending: isDiscardPending,
    variables: discardVariables,
  } = useDiscardItem();
  // The item whose discard is in flight, so its row can show a spinner.
  const discardPendingItemId = isDiscardPending ? discardVariables : undefined;

  const [upgradeModalVisible, setUpgradeModalVisible] = useState(false);
  const [groceryPickerVisible, setGroceryPickerVisible] = useState(false);
  const [groceryItemName, setGroceryItemName] = useState("");

  // Quick Log opens with the name filled in, so the amount can change before
  // anything is logged.
  const handleQuickLog = useCallback(
    (item: ScannedItemResponse) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      navigation.navigate("QuickLog", { initialText: item.productName });
    },
    [navigation, haptics],
  );

  const handleGroceryList = useCallback(
    (item: ScannedItemResponse) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      setGroceryItemName(item.productName);
      setGroceryPickerVisible(true);
    },
    [haptics],
  );

  const handleGenerateRecipe = useCallback(
    (_item: ScannedItemResponse) => {
      // Status unknown (loading or failed): re-check instead of walling a
      // user who may be paying (audit 2026-10-29 M-crel-6).
      if (!isPremiumResolved) {
        void refreshSubscription();
        toast.info("Checking your plan. Try again in a moment.");
        return;
      }
      if (!isPremium) {
        haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
        setUpgradeModalVisible(true);
        return;
      }
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      navigation.navigate("MealPlanTab");
    },
    [
      isPremium,
      isPremiumResolved,
      refreshSubscription,
      toast,
      haptics,
      navigation,
    ],
  );

  const handleShare = useCallback(
    async (item: ScannedItemResponse) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      const calories = item.calories
        ? `${Math.round(parseFloat(item.calories))} kcal`
        : "";
      const brand =
        item.brandName && item.brandName !== "null" ? item.brandName : "";
      const content = [item.productName, brand, calories]
        .filter(Boolean)
        .join(" - ");

      try {
        await Share.share({ message: content, title: item.productName });
      } catch {
        // User cancelled
      }
    },
    [haptics],
  );

  const handleDiscard = useCallback(
    (item: ScannedItemResponse) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      Alert.alert(
        "Discard Item",
        `Remove "${item.productName}" from your history?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Discard",
            style: "destructive",
            onPress: () => {
              onDiscardConfirmed?.(item);
              discardItem(item.id, {
                onSuccess: () => {
                  toast.success("Item removed");
                },
              });
            },
          },
        ],
      );
    },
    [haptics, discardItem, toast, onDiscardConfirmed],
  );

  return {
    isRecipeLocked,
    isQuickLogLocked,
    discardPendingItemId,
    upgradeModalVisible,
    setUpgradeModalVisible,
    groceryPickerVisible,
    setGroceryPickerVisible,
    groceryItemName,
    handleQuickLog,
    handleGroceryList,
    handleGenerateRecipe,
    handleShare,
    handleDiscard,
  };
}
