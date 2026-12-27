import React, { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createSheetTabNavigator } from "@/navigation/SheetTabNavigator";
import { StyleSheet, View } from "react-native";
import type { NavigatorScreenParams } from "@react-navigation/native";

import HomeStackNavigator from "@/navigation/HomeStackNavigator";
import MealPlanStackNavigator from "@/navigation/MealPlanStackNavigator";
import ChatStackNavigator from "@/navigation/ChatStackNavigator";
import ProfileStackNavigator from "@/navigation/ProfileStackNavigator";
import { ScanFAB } from "@/components/ScanFAB";
import { useToast } from "@/context/ToastContext";
import { useAccessibility } from "@/hooks/useAccessibility";
import { subscribeToCoachReplyReady } from "@/hooks/useCoachUnreadReplies";
import {
  subscribeToGeneratedRecipeReady,
  subscribeToRecipeDraftReady,
} from "@/hooks/useGeneratedRecipeNotices";
import { openRecipeCreate } from "@/navigation/openRecipeCreate";
import { openCoachConversation } from "@/navigation/openCoachConversation";
import { navigationRef } from "@/navigation/navigationRef";
import { getTabContentA11y } from "@/navigation/MainTabNavigator-utils";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { ChatStackParamList } from "@/navigation/ChatStackNavigator";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";
import { WeeklyReportPopupHost } from "@/components/weekly-report/WeeklyReportSheet";

export type MainTabParamList = {
  HomeTab: undefined;
  MealPlanTab: NavigatorScreenParams<MealPlanStackParamList> | undefined;
  CoachTab: NavigatorScreenParams<ChatStackParamList> | undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// The app's areas, with no tab bar: the Coach is the home, the others open from
// its side menu (see SheetTabNavigator.tsx).
const Tab = createSheetTabNavigator<MainTabParamList>();

/**
 * Turns "a Coach reply landed while you were elsewhere" into a toast whose
 * action opens that conversation. The reply finishes inside a streaming XHR
 * callback outside the React tree (`useCoachStream`), so it publishes to a
 * module-level emitter and this component, inside the toast provider, listens
 * — the bridge pattern from
 * docs/solutions/design-patterns/module-level-emitter-bridge-out-of-tree-to-toast-2026-05-28.md.
 * It lives in the tab navigator rather than beside the app-wide bridges in
 * App.tsx because a reply only matters inside the signed-in tree: this unmounts
 * on logout, so the subscription goes with it. The unread dot is the durable
 * signal — a toast is one replaceable slot and any other toast displaces it.
 *
 * Renders nothing.
 */
function CoachReplyToastBridge(): null {
  const toast = useToast();

  useEffect(
    () =>
      subscribeToCoachReplyReady((conversationId) => {
        toast.info("Coach replied — tap to open", {
          action: {
            label: "Open",
            // CoachPro for every plan (one Coach chat, 2026-11-30).
            onPress: () => openCoachConversation(conversationId),
          },
        });
      }),
    [toast],
  );

  return null;
}

/**
 * Open a generated recipe from anywhere. `FeaturedRecipeDetail` is a
 * ROOT-stack screen, so the bare form reaches it from the tabs and from
 * under the photo-analysis modal alike (a generated recipe is a community
 * recipe — the same route Saved items uses).
 */
export function openGeneratedRecipe(recipeId: number): void {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate("FeaturedRecipeDetail", {
    recipeId,
    recipeType: "community",
  });
}

/**
 * Turns "a recipe you asked for is ready" into a toast whose action opens
 * it. The generation sheet closes as soon as Generate is tapped and the
 * request completes in `useGenerateRecipeInBackground` after the sheet is
 * gone, so it publishes to a module-level emitter and this component, inside
 * the toast provider, listens — the same bridge pattern as
 * `CoachReplyToastBridge` above. The dot on the Coach's menu is the durable signal;
 * the toast is one replaceable slot.
 *
 * Renders nothing.
 */
function GeneratedRecipeToastBridge(): null {
  const toast = useToast();

  useEffect(
    () =>
      subscribeToGeneratedRecipeReady((recipeId) => {
        toast.info("Recipe ready — tap to open", {
          action: {
            label: "Open",
            onPress: () => openGeneratedRecipe(recipeId),
          },
        });
      }),
    [toast],
  );

  return null;
}

/**
 * "Your meal-plan draft is ready" → toast with a Review action. The draft is
 * held on the device (nothing is saved server-side), so a missed toast is
 * covered by the banner on RecipeAIGenerateScreen. Renders nothing.
 */
function RecipeDraftToastBridge(): null {
  const toast = useToast();
  const queryClient = useQueryClient();

  useEffect(
    () =>
      subscribeToRecipeDraftReady((draft) => {
        toast.info("Recipe draft ready — tap to review", {
          action: {
            label: "Review",
            onPress: () => openRecipeCreate(queryClient, draft),
          },
        });
      }),
    [toast, queryClient],
  );

  return null;
}

export default function MainTabNavigator() {
  const { reducedMotion } = useAccessibility();
  const [menuOpen, setMenuOpen] = useState(false);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <View style={styles.container}>
      {/* `Tab.Navigator` has no prop that reaches `importantForAccessibility` (verified
          against @react-navigation/bottom-tabs' createBottomTabNavigator.d.ts / types.d.ts —
          `screenOptions.sceneStyle` exists but is scene-scoped, ViewStyle-typed, and
          doesn't cover the Coach button this pattern also needs hidden), so some View must
          carry it to mirror ScanFAB/SpeedDial's iOS `accessibilityViewIsModal` trap on
          Android (SpeedDial mounts as a SIBLING of this whole Tab.Navigator, not
          inside it). This wrapper is paint-safe: it's non-positioned with no
          zIndex and doesn't reparent ScanFAB (still a same-level sibling
          below), so it can't flip paint order the way merging multiple
          zIndex'd siblings under one new wrapper would. */}
      <View
        testID="tab-content-a11y-wrapper"
        style={styles.tabContent}
        importantForAccessibility={getTabContentA11y(menuOpen)}
      >
        <Tab.Navigator
          initialRouteName="CoachTab"
          screenOptions={{
            // Cross-fade between areas instead of instant swap. Trade-off (owner
            // ruling 2026-10-19): on iOS 26.1+ this fade stops UIKit from drawing
            // the Liquid Glass pill behind native-stack back buttons, so they
            // render as plain "‹ Back" text; "none" restores the pill. See
            // docs/solutions/logic-errors/tab-fade-strips-ios26-glass-from-back-button-2026-10-19.md
            animation: reducedMotion ? "none" : "fade",
          }}
        >
          <Tab.Screen name="HomeTab" component={HomeStackNavigator} />
          <Tab.Screen name="MealPlanTab" component={MealPlanStackNavigator} />
          <Tab.Screen name="CoachTab" component={ChatStackNavigator} />
          <Tab.Screen name="ProfileTab" component={ProfileStackNavigator} />
        </Tab.Navigator>
      </View>
      <CoachReplyToastBridge />
      <GeneratedRecipeToastBridge />
      <RecipeDraftToastBridge />
      <ScanFAB menuOpen={menuOpen} onOpen={openMenu} onClose={closeMenu} />
      <WeeklyReportPopupHost />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabContent: {
    flex: 1,
  },
});
