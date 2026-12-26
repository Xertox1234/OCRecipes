import React, { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import CoachHomeScreen from "@/screens/CoachHomeScreen";
import { useCoachV2 } from "@/hooks/useCoachV2";
import CoachProScreen from "@/screens/CoachProScreen";
import FavouriteRecipesScreen from "@/screens/FavouriteRecipesScreen";
import GroceryListsScreen from "@/screens/meal-plan/GroceryListsScreen";
import GroceryListScreen from "@/screens/meal-plan/GroceryListScreen";
import PantryScreen from "@/screens/meal-plan/PantryScreen";
import CookbookListScreen from "@/screens/meal-plan/CookbookListScreen";
import CookbookDetailScreen from "@/screens/meal-plan/CookbookDetailScreen";
import CookbookCreateScreen from "@/screens/meal-plan/CookbookCreateScreen";
import RecipeBrowserScreen from "@/screens/meal-plan/RecipeBrowserScreen";
import CoachRemindersScreen from "@/screens/CoachRemindersScreen";
import { HeaderTitle } from "@/components/HeaderTitle";
import {
  LIBRARY_SCREEN_OPTIONS,
  cookbookCreateOptions,
} from "@/navigation/library-screen-options";
import { useScreenOptions } from "@/hooks/useScreenOptions";
import { contentWidthScreenLayout } from "@/navigation/ContentWidthLayout";
import { usePremiumContext } from "@/context/PremiumContext";
import { useTheme } from "@/hooks/useTheme";
import type { MealPlanStackParamList } from "./MealPlanStackNavigator";
import { FontFamily } from "@/constants/theme";

// The Coach's links (CoachChat, hosted by CoachPro) open these Plan-stack
// screens INSIDE the Coach stack, the same way the Profile library tiles do
// (see ProfileStackNavigator): a root-modal copy can't reach their
// Plan-stack-only detail routes, so tapping a list or cookbook was silently
// dropped. Every route these screens navigate to must be registered here or
// in an ancestor — enforced by
// scripts/__tests__/navigation-route-reachability.test.ts.
type LibraryRoutes = Pick<
  MealPlanStackParamList,
  | "GroceryLists"
  | "GroceryList"
  | "Pantry"
  | "CookbookList"
  | "CookbookDetail"
  | "CookbookCreate"
  | "FavouriteRecipes"
  | "RecipeBrowser"
>;

export type ChatStackParamList = LibraryRoutes & {
  CoachPro:
    | {
        selectedConversationId?: number;
        initialMessage?: string;
        /** New Coach only: opens the chat at this message, once. */
        messageId?: number;
      }
    | undefined;
  /** Also in the Profile stack; opened here from the Coach menu so back
   * returns to the chat with the sheet still up. */
  CoachReminders: undefined;
};

const Stack = createNativeStackNavigator<ChatStackParamList>();

export default function ChatStackNavigator() {
  const screenOptions = useScreenOptions();
  const { isPremiumResolved, isPremiumStatusError, refreshSubscription } =
    usePremiumContext();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { enabled: coachV2 } = useCoachV2();

  // The error replaces the whole screen with no live region, so say it
  // (both platforms), once each time the error state is entered.
  const wasErrorRef = useRef(false);
  useEffect(() => {
    if (isPremiumStatusError && !wasErrorRef.current) {
      AccessibilityInfo.announceForAccessibility(SUBSCRIPTION_ERROR_TEXT);
    }
    wasErrorRef.current = isPremiumStatusError;
  }, [isPremiumStatusError]);

  const safeAreaStyle = {
    backgroundColor: theme.backgroundDefault,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
  };

  // Don't mount the Coach screen until premium status is genuinely resolved.
  // CoachPro is the first screen for every plan (one Coach chat, owner
  // decision 2026-11-30), but it reads the plan through usePremiumFeature,
  // which reads the free defaults until the subscription resolves: mounting
  // early would show a Coach Pro user the free layout (no camera, hands-free
  // or write cards) until it does.
  //
  // We gate on isPremiumResolved (subscriptionData !== undefined) rather than
  // !isLoading, because a hard query error leaves isLoading=false while
  // features still default to free — a Coach Pro user would be stuck in the
  // free layout. The error branch below lets users manually retry; automatic
  // recovery happens when the app goes offline→online (NetInfo wires
  // refetchOnReconnect).
  // isPremiumStatusError, not isError: isError also covers the scan-count
  // query, which would show this screen while the subscription still loads.
  if (isPremiumStatusError) {
    return (
      <View style={[styles.loadingContainer, safeAreaStyle]}>
        <Text style={[styles.errorText, { color: theme.textSecondary }]}>
          {SUBSCRIPTION_ERROR_TEXT}
        </Text>
        <Pressable
          onPress={refreshSubscription}
          style={styles.retryButton}
          accessibilityRole="button"
          accessibilityLabel="Retry loading Coach"
        >
          <Text style={[styles.retryText, { color: theme.link }]}>
            Tap to retry
          </Text>
        </Pressable>
      </View>
    );
  }

  if (!isPremiumResolved) {
    return (
      <View style={[styles.loadingContainer, safeAreaStyle]}>
        <ActivityIndicator
          size="large"
          color={theme.textSecondary}
          accessibilityLabel="Loading Coach"
        />
      </View>
    );
  }

  return (
    // CoachPro is registered first, so it is the stack's root for every plan.
    <Stack.Navigator
      screenOptions={screenOptions}
      screenLayout={contentWidthScreenLayout}
    >
      <Stack.Screen
        name="CoachPro"
        // Coach v2 (Phase 2): the new home takes the same route and params,
        // so every link that opens the Coach still lands here.
        component={coachV2 ? CoachHomeScreen : CoachProScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="GroceryLists"
        component={GroceryListsScreen}
        options={LIBRARY_SCREEN_OPTIONS.GroceryLists}
      />
      <Stack.Screen
        name="GroceryList"
        component={GroceryListScreen}
        options={LIBRARY_SCREEN_OPTIONS.GroceryList}
      />
      <Stack.Screen
        name="Pantry"
        component={PantryScreen}
        options={LIBRARY_SCREEN_OPTIONS.Pantry}
      />
      <Stack.Screen
        name="CookbookList"
        component={CookbookListScreen}
        options={LIBRARY_SCREEN_OPTIONS.CookbookList}
      />
      <Stack.Screen
        name="CookbookDetail"
        component={CookbookDetailScreen}
        options={LIBRARY_SCREEN_OPTIONS.CookbookDetail}
      />
      <Stack.Screen
        name="CookbookCreate"
        component={CookbookCreateScreen}
        options={cookbookCreateOptions}
      />
      <Stack.Screen
        name="FavouriteRecipes"
        component={FavouriteRecipesScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Favourites" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="CoachReminders"
        component={CoachRemindersScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Coach Reminders" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="RecipeBrowser"
        component={RecipeBrowserScreen}
        initialParams={{}}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Browse Recipes" showIcon={false} />
          ),
        }}
      />
    </Stack.Navigator>
  );
}

const SUBSCRIPTION_ERROR_TEXT = "Could not load your subscription status.";

const styles = StyleSheet.create({
  // A real 44pt box, not hitSlop around the text.
  retryButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    fontSize: 15,
    marginBottom: 12,
    textAlign: "center",
  },
  retryText: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
});
