/**
 * Coach v2 home: what the recipe search cards need from the screen (Phase 4,
 * step 8). The same rules as today's Coach: a tap sends its visible words
 * with the action, a button the plan lacks offers the upgrade, and an
 * unknown plan is checked again instead of locked (owner ruling 2026-11-02).
 * Kept by the screen, because the list unmounts rows it scrolls past.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import * as Haptics from "expo-haptics";

import type { FinderContext } from "@/components/coach/blocks";
import {
  finderActionNeedsPlan,
  finderItemNavParams,
  lockedFinderButtons,
} from "@/components/recipe-finder/recipe-finder-utils";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import { useHaptics } from "@/hooks/useHaptics";
import { useMakeSuggestionFlow } from "@/hooks/useMakeSuggestionFlow";
import { usePlanCheck } from "@/hooks/usePlanCheck";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import type { CoachChatNavigationProp } from "@/types/navigation";
import type { FinderAction, FinderItem } from "@shared/schemas/recipe-finder";

export function useCoachHomeFinder({
  send,
  onUpgrade,
}: {
  /** Sends the tap; false when it could not go. */
  send: (action: FinderAction, label: string) => Promise<boolean>;
  onUpgrade: () => void;
}): { finder: FinderContext; adjustChoices: AdjustChoicesStore } {
  const navigation = useNavigation<CoachChatNavigationProp>();
  const haptics = useHaptics();
  const canSearchOnline = usePremiumFeature("catalogSave");
  const canGenerate = usePremiumFeature("recipeGeneration");
  const { planUnknown, recheckPlan } = usePlanCheck();
  const { make, makingId } = useMakeSuggestionFlow();
  // Searches whose ideas came back expired (410).
  const [expiredFlowIds, setExpiredFlowIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // The adjust card's choices by search, for a row that remounts.
  const [adjustChoices] = useState<AdjustChoicesStore>(() => new Map());

  // The newest of what a tap calls, so the cards' handlers stay the same
  // object and a render of the screen does not redraw their rows.
  const latest = useRef({ send, onUpgrade, haptics, recheckPlan, make });
  useEffect(() => {
    latest.current = { send, onUpgrade, haptics, recheckPlan, make };
  });

  const lockedButtons = useMemo(
    () => lockedFinderButtons({ canSearchOnline, canGenerate, planUnknown }),
    [canSearchOnline, canGenerate, planUnknown],
  );
  const onAction = useCallback(
    (action: FinderAction, label: string) => {
      const {
        send: sendTap,
        haptics: feel,
        recheckPlan: check,
      } = latest.current;
      if (planUnknown && finderActionNeedsPlan(action.type)) {
        check();
        return;
      }
      void sendTap(action, label).then((sent) => {
        if (sent) feel.impact(Haptics.ImpactFeedbackStyle.Light);
      });
    },
    [planUnknown],
  );
  const onLockedButton = useCallback(() => latest.current.onUpgrade(), []);
  const onOpenItem = useCallback(
    (item: FinderItem) => {
      // Ideas have no page: they are made ("Make this mine").
      const params = finderItemNavParams(item);
      if (params) navigation.navigate("FeaturedRecipeDetail", params);
    },
    [navigation],
  );
  const onMakeItem = useCallback(
    (item: FinderItem, flowId: string) =>
      latest.current.make(item.id, () =>
        setExpiredFlowIds((prev) => new Set(prev).add(flowId)),
      ),
    [],
  );

  const finder = useMemo<FinderContext>(
    () => ({
      lockedButtons,
      onAction,
      onLockedButton,
      onOpenItem,
      onMakeItem,
      makingItemId: makingId,
      expiredFlowIds,
    }),
    [
      lockedButtons,
      onAction,
      onLockedButton,
      onOpenItem,
      onMakeItem,
      makingId,
      expiredFlowIds,
    ],
  );
  return { finder, adjustChoices };
}
