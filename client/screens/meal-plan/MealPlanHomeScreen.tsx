import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  type RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { EmptyState } from "@/components/EmptyState";
import { PressableScale } from "@/components/PressableScale";
import {
  SkeletonBox,
  SkeletonLoadingRegion,
  SkeletonProvider,
} from "@/components/SkeletonLoader";
import { ThemedText } from "@/components/ThemedText";
import { UpgradeModal } from "@/components/UpgradeModal";
import { Button } from "@/components/Button";
import { MealSuggestionsModal } from "@/components/MealSuggestionsModal";
import { usePlanSuggestFlow } from "@/hooks/usePlanSuggestFlow";
import { ADD_ITEM_MENU_WITH_SUGGEST_SNAP_POINTS } from "@/components/meal-plan/AddItemMenuSheet";
import { IMPORT_RECIPE_SNAP_POINTS } from "@/components/meal-plan/ImportRecipeSheet";
import { QUICK_ADD_SNAP_POINTS } from "@/components/meal-plan/QuickAddSheet";
import { SIMPLE_ENTRY_SNAP_POINTS } from "@/components/meal-plan/SimpleEntrySheet";
import { AudienceFilterChips } from "@/components/meal-plan/AudienceFilterChips";
import {
  ACTION_PILL,
  ACTION_PILL_TEXT,
  actionPillTint,
} from "@/components/action-pill";
import { WeekGrid } from "@/components/meal-plan/WeekGrid";
import {
  type AudienceFilter,
  FAMILY_ADD_MENU_WITH_SUGGEST_SNAP_POINTS,
  filterItemsForAudience,
  resolveAudienceFilter,
} from "@/components/meal-plan/family-utils";
import {
  CELL_HEIGHT,
  DAY_HEADER_HEIGHT,
} from "@/components/meal-plan/WeekGridCell";
import { type MealType } from "@/components/meal-plan/meal-plan-utils";
import {
  SLOTS_PER_WEEK,
  addDays,
  buildWeekGrid,
  countPlannedSlots,
  formatSheetDayLabel,
  getPantryPlanStartDate,
  getWeekDates,
  getWeekTitle,
  getWeekTitleLabel,
  isBeyondForwardLimit,
  parseLocalDateString,
} from "@/components/meal-plan/week-grid-utils";
import {
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
  Spacing,
} from "@/constants/theme";
import { usePremiumContext } from "@/context/PremiumContext";
import { useDelayedLoadingAnnouncement } from "@/hooks/useDelayedLoadingAnnouncement";
import { useHaptics } from "@/hooks/useHaptics";
import { invalidateMealPlanItems, useMealPlanItems } from "@/hooks/useMealPlan";
import { useMealPlanSheets } from "@/hooks/useMealPlanSheets";
import { usePlanFamily } from "@/hooks/useFamily";
import { useExpiringPantryItems } from "@/hooks/usePantry";
import { usePlanCheck } from "@/hooks/usePlanCheck";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { useTheme } from "@/hooks/useTheme";
import type {
  MealPlanHomeScreenNavigationProp,
  MealPlanStackParamList,
} from "@/types/navigation";
// Device-LOCAL basis: `planned_date` is the day of the cell the user tapped.
import { toLocalDateString } from "@shared/lib/date";

interface TopAction {
  id: string;
  icon: keyof typeof Feather.glyphMap;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  badgeCount?: number;
}

// Free: 7 days forward, Premium: 90 days forward
const FREE_MAX_DAYS_FORWARD = 7;
const PREMIUM_MAX_DAYS_FORWARD = 90;

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

// The arrows' label never changes, so a screen reader hears nothing when
// the week does; say which week it is now.
function announceWeek(anchor: Date): void {
  const start = getWeekDates(anchor)[0].toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  AccessibilityInfo.announceForAccessibility(`Week of ${start}`);
}

/**
 * The Plan tab's home: the week as a grid, days across and meals down. An
 * empty cell adds a meal to that slot; a filled cell or a day header opens
 * that day (MealPlanDayScreen), which is where the calorie ring, confirm,
 * reorder and remove live.
 */
export default function MealPlanHomeScreen() {
  const navigation = useNavigation<MealPlanHomeScreenNavigationProp>();
  // No navigation bar on this screen (owner, 2026-12-13): the page title is
  // part of the content and scrolls away with it. The scroll view starts
  // below the status bar, so content never runs under the clock and the iOS
  // pull-to-refresh spinner (drawn at the scroll view's top) stays in view.
  const insets = useSafeAreaInsets();
  const contentInset = Spacing.lg;
  const tabBarHeight = useBottomTabBarHeight();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const queryClient = useQueryClient();
  const { features, isPremium } = usePremiumContext();
  const { planUnknown, recheckPlan } = usePlanCheck();
  // Null unless family planning is on and there is a profile; with null, none
  // of the family controls render.
  const family = usePlanFamily();
  const [chosenFilter, setChosenFilter] = useState<AudienceFilter>({
    kind: "all",
  });
  const audienceFilter = resolveAudienceFilter(
    chosenFilter,
    family?.profiles ?? null,
  );

  const sheetHostProps = useSheetHostProps({
    backgroundColor: theme.backgroundDefault,
    backdropOpacity: 0.35,
    backdropPressBehavior: "close",
  });

  const [today, setToday] = useState(startOfToday);

  // Update 'today' when the screen comes into focus (handles midnight crossing)
  useFocusEffect(
    useCallback(() => {
      const d = startOfToday();
      if (d.getTime() !== today.getTime()) {
        setToday(d);
      }
    }, [today]),
  );

  // Any day in the visible week.
  const [weekAnchor, setWeekAnchor] = useState(today);
  // The day screen names the day it ended on; show that day's week. Applied
  // during render each time it changes, so the grid is there when Back lands.
  const route = useRoute<RouteProp<MealPlanStackParamList, "MealPlanHome">>();
  const weekOf = route.params?.weekOf;
  const [appliedWeekOf, setAppliedWeekOf] = useState<string | undefined>();
  if (weekOf !== appliedWeekOf) {
    setAppliedWeekOf(weekOf);
    const day = parseLocalDateString(weekOf);
    if (day) setWeekAnchor(day);
  }
  // The day of the cell whose "+" was tapped last; the four sheets plan onto it.
  const [sheetDateStr, setSheetDateStr] = useState(() =>
    toLocalDateString(today),
  );
  // The add menu's "Suggest a meal" row. Runs after the menu has closed, for
  // the meal of the cell that opened it; the day is `sheetDateStr`.
  const {
    suggestModalVisible,
    suggestMealType,
    handleSuggest,
    handleSelectSuggestion,
    closeSuggest,
    showUpgradeModal,
    setShowUpgradeModal,
  } = usePlanSuggestFlow({
    dateStr: sheetDateStr,
    initialMealType: "dinner",
    canSuggest: features.aiMealSuggestions,
  });

  // BottomSheetModal must be declared directly in this screen component —
  // declaring it inside an imported child silently breaks .present(). The
  // same four sheets are declared in MealPlanDayScreen for the same reason;
  // useMealPlanSheets owns the state, refs and the Android back handler.
  const {
    addItemMenuSheetRef,
    importRecipeSheetRef,
    quickAddSheetRef,
    simpleEntrySheetRef,
    isAnySheetOpen,
    openSheet,
    onSheetChange,
    onSheetAnimate,
    handleAddItemMenuDismiss,
    handleImportRecipeDismiss,
    handleQuickAddDismiss,
    handleSimpleEntryDismiss,
    handleQuickAddSheetChange,
    handleSimpleEntrySheetChange,
    addItemMenuSheetChildren,
    importRecipeSheetChildren,
    quickAddSheetChildren,
    simpleEntrySheetChildren,
  } = useMealPlanSheets({
    navigation,
    selectedDateStr: sheetDateStr,
    // Owner ruling 2026-11-02: no premium-gated control while the plan is
    // unknown. Once it is known, a free user gets the row and the upgrade
    // prompt behind it, as on the day screen's Suggest chip.
    onSuggest: planUnknown ? undefined : handleSuggest,
    dayLabel: formatSheetDayLabel(sheetDateStr),
    family: family
      ? { profiles: family.profiles, filter: audienceFilter }
      : null,
  });

  const { data: expiringItems } = useExpiringPantryItems(
    features.pantryTracking,
  );

  const weekDates = useMemo(() => getWeekDates(weekAnchor), [weekAnchor]);
  const startDate = toLocalDateString(weekDates[0]);
  const endDate = toLocalDateString(weekDates[6]);

  const {
    data: mealPlanItems,
    isLoading,
    isRefetching,
    isLoadingError,
    refetch: refetchMealPlanItems,
  } = useMealPlanItems(startDate, endDate);

  const days = useMemo(
    () =>
      buildWeekGrid(
        family
          ? filterItemsForAudience(mealPlanItems ?? [], audienceFilter)
          : mealPlanItems,
        weekDates,
        today,
        family ?? undefined,
      ),
    [mealPlanItems, weekDates, today, family, audienceFilter],
  );
  const plannedSlots = countPlannedSlots(days);

  // Announce the load error for screen readers: the EmptyState has no live
  // region, so one cross-platform announce carries VoiceOver and TalkBack.
  // Edge-triggered (announce on the rise, re-arm when it clears) and silent
  // when the screen opens already errored — same rule as MealPlanDayScreen.
  const errorAnnouncedRef = useRef(isLoadingError);
  useEffect(() => {
    if (!isLoadingError) {
      errorAnnouncedRef.current = false;
      return;
    }
    if (errorAnnouncedRef.current) return;
    errorAnnouncedRef.current = true;
    AccessibilityInfo.announceForAccessibility(
      "Couldn't load your meal plan. Try again.",
    );
  }, [isLoadingError]);

  useDelayedLoadingAnnouncement(isLoading);

  const maxDaysForward = isPremium
    ? PREMIUM_MAX_DAYS_FORWARD
    : FREE_MAX_DAYS_FORWARD;

  const handlePrevWeek = useCallback(() => {
    haptics.selection();
    const prevAnchor = addDays(weekAnchor, -7);
    setWeekAnchor(prevAnchor);
    announceWeek(prevAnchor);
  }, [haptics, weekAnchor]);

  const handleNextWeek = useCallback(() => {
    const nextAnchor = addDays(weekAnchor, 7);
    if (isBeyondForwardLimit(nextAnchor, today, maxDaysForward)) {
      // Owner ruling 2026-11-02: an unknown plan is neutral. While the
      // subscription is still loading the limit above is the free one, so
      // recheck instead of upselling someone who may already be paying.
      if (planUnknown) {
        recheckPlan();
        return;
      }
      haptics.notification(Haptics.NotificationFeedbackType.Warning);
      setShowUpgradeModal(true);
      return;
    }
    haptics.selection();
    setWeekAnchor(nextAnchor);
    announceWeek(nextAnchor);
  }, [
    haptics,
    weekAnchor,
    today,
    maxDaysForward,
    planUnknown,
    recheckPlan,
    setShowUpgradeModal,
  ]);

  const handleAddPress = useCallback(
    (dateStr: string, mealType: MealType) => {
      haptics.selection();
      // Both updates land in one render, so the sheet's contents are built
      // with this cell's day, never the one a previous sheet was opened for.
      setSheetDateStr(dateStr);
      openSheet("addItemMenu", mealType);
    },
    [haptics, openSheet],
  );

  const handleDayPress = useCallback(
    (dateStr: string) => {
      haptics.selection();
      navigation.navigate("MealPlanDay", { date: dateStr });
    },
    [haptics, navigation],
  );

  const handleAddProfile = useCallback(() => {
    navigation.navigate("FamilyProfiles");
  }, [navigation]);

  const handleBrowseRecipes = useCallback(() => {
    haptics.selection();
    navigation.navigate("RecipeBrowser", {});
  }, [haptics, navigation]);

  const handleGroceryLists = useCallback(() => {
    haptics.selection();
    navigation.navigate("GroceryLists");
  }, [haptics, navigation]);

  const handlePantry = useCallback(() => {
    haptics.selection();
    navigation.navigate("Pantry");
  }, [haptics, navigation]);

  const handleCookbooks = useCallback(() => {
    haptics.selection();
    navigation.navigate("CookbookList");
  }, [haptics, navigation]);

  const handlePlanFromPantry = useCallback(() => {
    haptics.selection();
    navigation.navigate("ReceiptMealPlan", {
      startDate: getPantryPlanStartDate(weekDates, today),
    });
  }, [haptics, navigation, weekDates, today]);

  // Premium, and hidden (not locked) while the plan is still unknown.
  const canPlanFromPantry = features.aiMealSuggestions && !planUnknown;

  const handleRefresh = useCallback(() => {
    // Fire-and-forget: the spinner is driven by the query's own
    // `isRefetching`, not by this callback.
    invalidateMealPlanItems(queryClient);
    haptics.impact();
  }, [queryClient, haptics]);

  const weekTitle = getWeekTitle(weekDates);

  const topActions: TopAction[] = useMemo(
    () => [
      {
        id: "recipes",
        icon: "book-open",
        label: "Recipes",
        accessibilityLabel: "Browse Recipes",
        onPress: handleBrowseRecipes,
      },
      {
        id: "pantry",
        icon: "package",
        label: "Pantry",
        accessibilityLabel: `Pantry${expiringItems?.length ? `, ${expiringItems.length} expiring` : ""}`,
        onPress: handlePantry,
        badgeCount: expiringItems?.length,
      },
      {
        id: "grocery",
        icon: "shopping-cart",
        // Shorter on screen so the fourth pill (Cookbooks) peeks in at the
        // edge and the row reads as scrollable; read aloud in full.
        label: "Grocery",
        accessibilityLabel: "Grocery Lists",
        onPress: handleGroceryLists,
      },
      {
        id: "cookbooks",
        icon: "book",
        label: "Cookbooks",
        accessibilityLabel: "Cookbooks",
        onPress: handleCookbooks,
      },
    ],
    [
      handleBrowseRecipes,
      handlePantry,
      handleGroceryLists,
      handleCookbooks,
      expiringItems,
    ],
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        testID="meal-plan-home-scroll"
        style={{ marginTop: insets.top }}
        contentContainerStyle={{
          paddingTop: contentInset,
          paddingBottom: tabBarHeight + Spacing.xl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={handleRefresh}
            progressViewOffset={contentInset}
          />
        }
        showsVerticalScrollIndicator={false}
        // Android TalkBack background focus trap while any of the 4 sheets
        // is open. iOS is trapped by accessibilityViewIsModal on each sheet's
        // own content root.
        importantForAccessibility={
          isAnySheetOpen ? "no-hide-descendants" : "auto"
        }
      >
        <ThemedText type="h2" style={styles.pageTitle}>
          Meal Planner
        </ThemedText>
        {/* Top action chips: one scrolling row, so a fourth chip never wraps
            alone onto a second line. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.topActionsScroll}
          contentContainerStyle={styles.topActions}
        >
          {topActions.map((action) => (
            <PressableScale
              scaleTo={0.95}
              key={action.id}
              onPress={action.onPress}
              style={[
                ACTION_PILL,
                { backgroundColor: actionPillTint(theme.link) },
              ]}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel}
            >
              <Feather
                name={action.icon}
                size={16}
                color={theme.link}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <ThemedText style={[ACTION_PILL_TEXT, { color: theme.link }]}>
                {action.label}
              </ThemedText>
              {!!action.badgeCount && (
                // The chip's label already says "N expiring"; Android would
                // read the number a second time.
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[
                    styles.expiringBadge,
                    // accentSolid is the same in both themes, so white on it
                    // stays 5.48:1; the dark theme's calorieAccent gave 2.31.
                    { backgroundColor: theme.accentSolid },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.expiringBadgeText,
                      { color: theme.buttonText },
                    ]}
                  >
                    {action.badgeCount}
                  </ThemedText>
                </View>
              )}
            </PressableScale>
          ))}
        </ScrollView>

        {/* Week header: arrows either side of the month and the slot count */}
        <View style={styles.weekHeader}>
          <Pressable
            style={({ pressed }) => [
              styles.weekArrow,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handlePrevWeek}
            accessibilityRole="button"
            accessibilityLabel="Previous week"
          >
            <Feather name="chevron-left" size={20} color={theme.text} />
          </Pressable>
          <View style={styles.weekTitle}>
            <ThemedText
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
              style={styles.monthTitle}
              accessibilityLabel={getWeekTitleLabel(weekDates)}
            >
              {weekTitle}
            </ThemedText>
            {!isLoading && !isLoadingError && (
              <ThemedText
                maxScale={MAX_FONT_SCALE_CONSTRAINED}
                style={[styles.slotCount, { color: theme.textSecondary }]}
              >
                {`${plannedSlots} of ${SLOTS_PER_WEEK} planned`}
              </ThemedText>
            )}
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.weekArrow,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handleNextWeek}
            accessibilityRole="button"
            accessibilityLabel="Next week"
          >
            <Feather name="chevron-right" size={20} color={theme.text} />
          </Pressable>
        </View>

        {family ? (
          <AudienceFilterChips
            profiles={family.profiles}
            filter={audienceFilter}
            onChange={setChosenFilter}
            onAddProfile={handleAddProfile}
          />
        ) : null}

        {isLoading ? (
          <SkeletonProvider>
            <SkeletonLoadingRegion
              style={styles.skeleton}
              testID="meal-plan-loading-skeleton"
            >
              {[0, 1, 2, 3, 4].map((row) => (
                <View key={row} style={styles.skeletonRow}>
                  {[0, 1, 2].map((col) => (
                    <View key={col} style={styles.skeletonCell}>
                      <SkeletonBox
                        width="100%"
                        height={row === 0 ? DAY_HEADER_HEIGHT : CELL_HEIGHT}
                        borderRadius={BorderRadius.sm}
                      />
                    </View>
                  ))}
                </View>
              ))}
            </SkeletonLoadingRegion>
          </SkeletonProvider>
        ) : isLoadingError ? (
          // A failed first load renders HERE, where the grid would go, so
          // the chips, the week arrows and pull-to-refresh — none of which
          // depend on this query — stay usable. A failed background refetch
          // keeps the stale grid instead.
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Couldn't load your meal plan"
            description="Something went wrong loading this week's meals. Pull down to refresh or tap below to try again."
            actionLabel="Try Again"
            onAction={() => {
              void refetchMealPlanItems();
            }}
          />
        ) : (
          <>
            <WeekGrid
              days={days}
              onAddPress={handleAddPress}
              onDayPress={handleDayPress}
            />
            {/* Grocery Lists lives in the chips above; it is not repeated here. */}
            {canPlanFromPantry && (
              <View style={styles.actions}>
                <Button
                  variant="secondary"
                  style={styles.action}
                  onPress={handlePlanFromPantry}
                  accessibilityLabel="Plan meals from your pantry"
                >
                  Plan from pantry
                </Button>
              </View>
            )}
          </>
        )}
      </ScrollView>

      <MealSuggestionsModal
        visible={suggestModalVisible}
        date={sheetDateStr}
        mealType={suggestMealType}
        onClose={closeSuggest}
        onSelectSuggestion={handleSelectSuggestion}
      />
      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />
      <BottomSheetModal
        ref={addItemMenuSheetRef}
        snapPoints={
          family
            ? FAMILY_ADD_MENU_WITH_SUGGEST_SNAP_POINTS
            : ADD_ITEM_MENU_WITH_SUGGEST_SNAP_POINTS
        }
        enableDynamicSizing={false}
        onDismiss={handleAddItemMenuDismiss}
        onChange={onSheetChange}
        onAnimate={onSheetAnimate}
        {...sheetHostProps}
      >
        {addItemMenuSheetChildren}
      </BottomSheetModal>
      <BottomSheetModal
        ref={importRecipeSheetRef}
        snapPoints={IMPORT_RECIPE_SNAP_POINTS}
        enableDynamicSizing={false}
        onDismiss={handleImportRecipeDismiss}
        onChange={onSheetChange}
        onAnimate={onSheetAnimate}
        {...sheetHostProps}
      >
        {importRecipeSheetChildren}
      </BottomSheetModal>
      <BottomSheetModal
        ref={quickAddSheetRef}
        snapPoints={QUICK_ADD_SNAP_POINTS}
        enableDynamicSizing={false}
        keyboardBehavior="extend"
        keyboardBlurBehavior="restore"
        onDismiss={handleQuickAddDismiss}
        onChange={handleQuickAddSheetChange}
        onAnimate={onSheetAnimate}
        {...sheetHostProps}
      >
        {quickAddSheetChildren}
      </BottomSheetModal>
      <BottomSheetModal
        ref={simpleEntrySheetRef}
        snapPoints={SIMPLE_ENTRY_SNAP_POINTS}
        enableDynamicSizing={false}
        keyboardBehavior="fillParent"
        keyboardBlurBehavior="restore"
        onDismiss={handleSimpleEntryDismiss}
        onChange={handleSimpleEntrySheetChange}
        onAnimate={onSheetAnimate}
        {...sheetHostProps}
      >
        {simpleEntrySheetChildren}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pageTitle: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  topActionsScroll: {
    flexGrow: 0,
    marginBottom: Spacing.sm,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  expiringBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  expiringBadgeText: {
    fontSize: 11,
    lineHeight: 13,
    fontFamily: FontFamily.bold,
  },
  weekHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  weekArrow: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  weekTitle: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  monthTitle: {
    fontSize: 17,
    fontFamily: FontFamily.semiBold,
  },
  slotCount: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  actions: {
    flexDirection: "row",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
  },
  action: {
    flex: 1,
  },
  skeleton: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  skeletonRow: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  skeletonCell: {
    flex: 1,
  },
});
