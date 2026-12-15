import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  ScrollView,
  RefreshControl,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  CommonActions,
  type RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import { DayCalorieSummary } from "@/components/meal-plan/DayCalorieSummary";
import { EmptyState } from "@/components/EmptyState";
import {
  SkeletonBox,
  SkeletonLoadingRegion,
  SkeletonProvider,
} from "@/components/SkeletonLoader";
import { UpgradeModal } from "@/components/UpgradeModal";
import { MealSuggestionsModal } from "@/components/MealSuggestionsModal";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useToast } from "@/context/ToastContext";
import {
  FAMILY_ADD_MENU_SNAP_POINTS,
  type ItemFamilyInfo,
  countsTowardUser,
  getItemFamilyInfo,
} from "@/components/meal-plan/family-utils";
import {
  AUDIENCE_SHEET_SNAP_POINTS,
  AudienceSheetContent,
  type AudienceChoiceValue,
} from "@/components/meal-plan/AudienceChoice";
import { usePlanFamily } from "@/hooks/useFamily";
import { ApiError } from "@/lib/api-error";
import { usePlanSuggestFlow } from "@/hooks/usePlanSuggestFlow";
import { usePremiumContext } from "@/context/PremiumContext";
import { usePlanCheck } from "@/hooks/usePlanCheck";
import {
  Spacing,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import {
  MEAL_LABELS,
  type MealType,
  computeItemMacros,
  computeMealSectionSummary,
  getInitialExpandedMealTypes,
} from "@/components/meal-plan/meal-plan-utils";
import {
  useMealPlanItems,
  useRemoveMealPlanItem,
  useReorderMealPlanItems,
  useUpdateMealPlanItemAudience,
  invalidateMealPlanItems,
  useConfirmMealPlanItem,
} from "@/hooks/useMealPlan";
import { GOALS_QUERY_KEY, useCalorieGoal } from "@/hooks/useCalorieGoal";
import { useDailySummary } from "@/hooks/useDailySummary";
import { useMealPlanSheets } from "@/hooks/useMealPlanSheets";
import {
  GRID_MEAL_TYPES,
  addDays,
  getWeekDates,
  isDayBeyondForwardLimit,
  parseLocalDateString,
} from "@/components/meal-plan/week-grid-utils";
import { MealSlotSection } from "@/components/meal-plan/MealSlotSection";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { QUERY_KEYS } from "@/lib/query-keys";
import { QUICK_ADD_SNAP_POINTS } from "@/components/meal-plan/QuickAddSheet";
import { ADD_ITEM_MENU_SNAP_POINTS } from "@/components/meal-plan/AddItemMenuSheet";
import { IMPORT_RECIPE_SNAP_POINTS } from "@/components/meal-plan/ImportRecipeSheet";
import { SIMPLE_ENTRY_SNAP_POINTS } from "@/components/meal-plan/SimpleEntrySheet";
import type {
  MealPlanHomeScreenNavigationProp,
  MealPlanStackParamList,
} from "@/types/navigation";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
// Device-LOCAL basis: `planned_date` must be the day the user tapped on the
// date strip, which is derived from local component getters below
// (`setHours(0,0,0,0)`, `getDate()`). `toDateString` (UTC) would key a
// UTC-positive device one calendar day earlier than its own chip label.
import { toLocalDateString } from "@shared/lib/date";
import {
  LOADING_ANNOUNCEMENT_DELAY_MS,
  useDelayedLoadingAnnouncement,
} from "@/hooks/useDelayedLoadingAnnouncement";

// The week grid's row order, so a meal keeps its place between the two screens.
const MEAL_TYPES = GRID_MEAL_TYPES;

// Same limits as the week grid's arrows: free 7 days ahead, premium 90.
const FREE_MAX_DAYS_FORWARD = 7;
const PREMIUM_MAX_DAYS_FORWARD = 90;

/** The full date under a relative label ("Today"); null when the label is the date. */
function getDaySubtitle(date: Date, label: string): string | null {
  if (label !== "Today" && label !== "Tomorrow" && label !== "Yesterday") {
    return null;
  }
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function getDayLabel(date: Date): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  const diff = Math.round(
    (target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

// ── Main Screen ──────────────────────────────────────────────────────

/**
 * One day of the plan: a compact calorie strip and the day's meal sections, with
 * confirm, reorder and remove. Opened from the week grid (MealPlanHomeScreen)
 * for the day named by its `date` route param.
 */
export default function MealPlanDayScreen() {
  const navigation = useNavigation<MealPlanHomeScreenNavigationProp>();
  const route = useRoute<RouteProp<MealPlanStackParamList, "MealPlanDay">>();
  // No navigation bar (owner, 2026-12-13, as on the Meal Planner page): the
  // back arrow and the day's title are part of the content and scroll away,
  // so no bar is left behind. The scroll view starts below the status bar.
  const insets = useSafeAreaInsets();
  const contentInset = Spacing.sm;
  const tabBarHeight = useBottomTabBarHeight();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { features, isPremium } = usePremiumContext();
  const { planUnknown, recheckPlan } = usePlanCheck();
  // Null unless family planning is on and there is a profile; with null, none
  // of the family controls render.
  const family = usePlanFamily();

  // Shared host prop bundle for all 4 sheets below (backdrop, themed
  // background, hidden handle, and the accessible={false} iOS a11y fix —
  // see useSheetHostProps' own JSDoc). BottomSheetModal's own background
  // defaults to white regardless of theme, so it must be themed explicitly.
  const sheetHostProps = useSheetHostProps({
    backgroundColor: theme.backgroundDefault,
    backdropOpacity: 0.35,
    backdropPressBehavior: "close",
  });

  const [today, setToday] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  // Update 'today' when screen comes into focus (handles midnight crossing)
  useFocusEffect(
    useCallback(() => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      if (d.getTime() !== today.getTime()) {
        setToday(d);
      }
    }, [today]),
  );

  // The day the route names (YYYY-MM-DD, local); today when it names none or
  // names something that is not a real date.
  // The day arrows below move it.
  const [selectedDate, setSelectedDate] = useState(
    () => parseLocalDateString(route.params?.date) ?? today,
  );
  // The open meals, and the day they were opened for. Seeded per day once that
  // day's items have loaded (see below).
  const [expanded, setExpanded] = useState<{
    date: string | null;
    sections: Set<MealType>;
  }>(() => ({ date: null, sections: new Set() }));
  const expandedSections = expanded.sections;
  const setExpandedSections = useCallback(
    (update: (prev: Set<MealType>) => Set<MealType>) =>
      setExpanded((prev) => ({ ...prev, sections: update(prev.sections) })),
    [],
  );
  const selectedDateStr = toLocalDateString(selectedDate);

  // Keep the week grid under this screen on the week of the day shown, so any
  // way back (the Back button, a swipe, Android's back) lands on that week.
  useEffect(() => {
    const home = navigation
      .getState()
      ?.routes.find((r) => r.name === "MealPlanHome");
    if (!home) return;
    navigation.dispatch({
      ...CommonActions.setParams({ weekOf: selectedDateStr }),
      source: home.key,
    });
  }, [navigation, selectedDateStr]);

  // BottomSheetModal must be declared directly in this screen component —
  // declaring it inside an imported child component silently breaks
  // .present() (no error, no onChange/onAnimate, no visual change). See
  // docs/solutions for the root-cause writeup. Each child below only owns
  // its content; this screen owns the modal JSX, and useMealPlanSheets owns
  // the sheet state, refs and present/dismiss effect it wires onto them.
  // The Android back handler (useSheetBackHandler) is also called inside
  // that hook; onSheetChange/onSheetAnimate below are its
  // outputs, wired onto every <BottomSheetModal>.
  const {
    addItemMenuSheetRef,
    importRecipeSheetRef,
    quickAddSheetRef,
    simpleEntrySheetRef,
    audienceSheetRef,
    isAnySheetOpen,
    openSheet,
    closeSheet,
    handleAudienceDismiss,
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
    selectedDateStr,
    // The day view has no filter: a new meal defaults to everyone.
    family: family
      ? { profiles: family.profiles, filter: { kind: "all" } }
      : null,
  });

  // Destructure rather than depend on the mutation objects themselves —
  // useMutation returns a new object identity every render, which would
  // make every useCallback below that depends on it re-create every render
  // (and, since those callbacks feed the memoized MealSlotSection/
  // MealSlotItem rows, defeat their React.memo). See CoachChat.tsx for the
  // same pattern.
  const { mutate: confirmItem } = useConfirmMealPlanItem();

  // Fetch daily summary for confirmed meal plan item IDs
  const { data: dailySummaryData } = useDailySummary(selectedDateStr);

  const confirmedIds = useMemo(
    () => new Set(dailySummaryData?.confirmedMealPlanItemIds ?? []),
    [dailySummaryData?.confirmedMealPlanItemIds],
  );

  // Generate 7-day date range centered on selected week
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const startDate = toLocalDateString(weekDates[0]);
  const endDate = toLocalDateString(weekDates[6]);

  const {
    data: mealPlanItems,
    isLoading,
    isRefetching,
    isLoadingError,
    refetch: refetchMealPlanItems,
  } = useMealPlanItems(startDate, endDate);

  const { mutate: removeItem } = useRemoveMealPlanItem();
  const { mutate: updateAudience, isPending: isUpdatingAudience } =
    useUpdateMealPlanItemAudience();
  const { mutate: reorderItems } = useReorderMealPlanItems();

  // Group items by date and meal type
  const dayItems = useMemo(() => {
    if (!mealPlanItems) return {};
    const grouped: Record<string, MealPlanItemWithRelations[]> = {};
    for (const item of mealPlanItems) {
      const key = item.plannedDate;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(item);
    }
    return grouped;
  }, [mealPlanItems]);

  const selectedDayItems = useMemo(
    () => dayItems[selectedDateStr] || [],
    [dayItems, selectedDateStr],
  );

  const itemsByMealType = useMemo(() => {
    const grouped: Record<string, MealPlanItemWithRelations[]> = {};
    for (const mealType of MEAL_TYPES) {
      grouped[mealType] = selectedDayItems.filter(
        (i) => i.mealType === mealType,
      );
    }
    return grouped;
  }, [selectedDayItems]);

  // Open the day's planned meals (and, on today, the meal for this hour) once
  // its items have loaded, and again each time the day changes. A section the
  // user toggles afterwards stays as they left it until then. Set during
  // render, not in an effect: React redraws before painting, so the day never
  // shows a frame with its meals closed.
  if (mealPlanItems && expanded.date !== selectedDateStr) {
    setExpanded({
      date: selectedDateStr,
      sections: getInitialExpandedMealTypes(
        MEAL_TYPES.filter((m) => itemsByMealType[m].length > 0),
        selectedDate.getTime() === today.getTime(),
      ),
    });
  }

  const sectionSummaries = useMemo(() => {
    const result: Record<string, { itemCount: number; totalCalories: number }> =
      {};
    for (const mealType of MEAL_TYPES) {
      result[mealType] = computeMealSectionSummary(
        itemsByMealType[mealType] || [],
      );
    }
    return result;
  }, [itemsByMealType]);

  // Calorie ring data. Only the goal is needed here, so it comes from the
  // goals read rather than /api/daily-budget, which would total the day's log
  // a second time (the daily-summary read above already does).
  const {
    data: budgetData,
    isError: budgetError,
    refetch: refetchBudget,
  } = useCalorieGoal();
  const calorieGoal = budgetData?.calorieGoal ?? 2000;

  // Suppress the 2000 default against a failed budget fetch, so we don't show a
  // confident-wrong goal. This is the same condition that renders the error
  // EmptyState below (not `budgetError` alone) — with stale cached data we keep
  // showing the ring, so the announce must track the no-data error only.
  const budgetErrorNoData = budgetError && !budgetData;

  // Announce each error EmptyState for screen readers — neither has a live
  // region, so a cross-platform announce carries both VoiceOver and TalkBack
  // with no double-announce. Both are EDGE-triggered on the error itself
  // (announce on the rise, re-arm only when the error clears), never a
  // re-test of state on every deps change: TanStack resets a data-less query
  // to pending/error:null on refetch, so a state re-test re-announced on
  // unrelated transitions (e.g. the budget copy on every items Try Again).
  // The refs start at their mount value, so a screen that opens already
  // errored does not announce on top of initial focus.
  //
  // Budget: its EmptyState is hidden while the full-screen items skeleton is
  // up (`isLoading`), so the announce is deferred until it is actually on
  // screen. The skeleton covering it is not "clearing" — only
  // budgetErrorNoData falling re-arms it. Items: rendered in the scroll
  // content on isLoadingError (see below); isLoading and isLoadingError are
  // mutually exclusive, so it needs no skeleton gate.
  //
  // ONE effect for both: they can rise in the same commit (a shared outage,
  // or items failing while a skeleton-deferred budget error waits), and iOS
  // drops the second of two same-commit announcements — so a joint rise is
  // spoken as one combined utterance.
  const budgetErrorAnnouncedRef = useRef(budgetErrorNoData && !isLoading);
  const mealPlanErrorAnnouncedRef = useRef(isLoadingError);
  useEffect(() => {
    if (!budgetErrorNoData) budgetErrorAnnouncedRef.current = false;
    if (!isLoadingError) mealPlanErrorAnnouncedRef.current = false;
    const budgetRose =
      budgetErrorNoData && !isLoading && !budgetErrorAnnouncedRef.current;
    const itemsRose = isLoadingError && !mealPlanErrorAnnouncedRef.current;
    if (budgetRose) budgetErrorAnnouncedRef.current = true;
    if (itemsRose) mealPlanErrorAnnouncedRef.current = true;
    if (budgetRose && itemsRose) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load your meal plan or calorie budget. Try again.",
      );
    } else if (budgetRose) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load your calorie budget. Try again.",
      );
    } else if (itemsRose) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load your meal plan. Try again.",
      );
    }
  }, [budgetErrorNoData, isLoading, isLoadingError]);

  // Tell screen-reader users the screen is loading. Delayed 500ms to match
  // the modal-safe pattern (docs/solutions/conventions/on-open-announce-
  // must-delay-past-modal-present-focus-shift-2026-06-25.md) even though
  // this route isn't a modal — harmless here, and keeps the announce shape
  // identical across every skeleton screen fixed alongside this one.
  // The skeleton is for the first load only. Stepping into another week loads
  // that week too, and the day header with its arrows must stay on screen.
  // React's "adjust state during render" pattern: set once, guarded, no effect.
  const [hasLoaded, setHasLoaded] = useState(false);
  if (mealPlanItems !== undefined && !hasLoaded) setHasLoaded(true);
  const showSkeleton = isLoading && !hasLoaded;
  useDelayedLoadingAnnouncement(showSkeleton);

  const dailyTotals = useMemo(() => {
    let calories = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;
    for (const item of selectedDayItems) {
      // A profile's own meal is not the user's nutrition.
      if (!countsTowardUser(item)) continue;
      const macros = computeItemMacros(item);
      if (macros) {
        calories += macros.calories;
        protein += macros.protein;
        carbs += macros.carbs;
        fat += macros.fat;
      }
    }
    return { calories, protein, carbs, fat };
  }, [selectedDayItems]);

  const handleItemPress = useCallback(
    (item: MealPlanItemWithRelations) => {
      if (item.recipeId) {
        navigation.navigate("FeaturedRecipeDetail", {
          recipeId: item.recipeId,
          recipeType: "mealPlan",
        });
      }
    },
    [navigation],
  );

  const handleRemoveItem = useCallback(
    (id: number) => {
      haptics.selection();
      removeItem(id, {
        onError: () =>
          toast.error("Couldn't remove the item. Please try again."),
      });
    },
    [removeItem, haptics, toast],
  );

  // Who each row is for, and its allergen clashes. Absent when family planning
  // is off, so no row shows any of it.
  const familyById = useMemo(() => {
    if (!family) return undefined;
    const user = { allergies: family.userAllergies };
    const byId: Record<number, ItemFamilyInfo> = {};
    for (const item of selectedDayItems) {
      byId[item.id] = getItemFamilyInfo(item, user, family.profiles);
    }
    return byId;
  }, [family, selectedDayItems]);

  // The row whose "Who's it for?" sheet is open.
  const [audienceItemId, setAudienceItemId] = useState<number | null>(null);
  const audienceItem =
    audienceItemId === null
      ? null
      : (selectedDayItems.find((i) => i.id === audienceItemId) ?? null);

  const handleOpenAudience = useCallback(
    (item: MealPlanItemWithRelations) => {
      haptics.selection();
      setAudienceItemId(item.id);
      openSheet("audience", item.mealType as MealType);
    },
    [haptics, openSheet],
  );

  const audienceAnnounceTimer =
    useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(audienceAnnounceTimer.current);
    },
    [],
  );

  const handleChooseAudience = useCallback(
    (choice: AudienceChoiceValue) => {
      if (!audienceItem || isUpdatingAudience) return;
      if (
        choice.audience === audienceItem.audience &&
        choice.familyProfileId === audienceItem.familyProfileId
      ) {
        closeSheet("audience");
        return;
      }
      updateAudience(
        { id: audienceItem.id, ...choice },
        {
          onSuccess: () => {
            closeSheet("audience");
            // Wait out the sheet dismiss: an immediate announce is swallowed
            // by the focus shift on iOS.
            audienceAnnounceTimer.current = setTimeout(() => {
              AccessibilityInfo.announceForAccessibility(
                "Changed who the meal is for",
              );
            }, LOADING_ANNOUNCEMENT_DELAY_MS);
          },
          onError: (error) =>
            toast.error(
              error instanceof ApiError && error.code === "ALREADY_CONFIRMED"
                ? "That meal is already logged as eaten, so it can't move to someone else."
                : "Couldn't change who it's for. Please try again.",
            ),
        },
      );
    },
    [audienceItem, isUpdatingAudience, updateAudience, closeSheet, toast],
  );

  const handleReorder = useCallback(
    (reorderedItems: MealPlanItemWithRelations[]) => {
      const updates = reorderedItems.map((item, idx) => ({
        id: item.id,
        sortOrder: idx,
      }));
      reorderItems(updates, {
        onError: () =>
          toast.error("Couldn't save the new order. Please try again."),
      });
    },
    [reorderItems, toast],
  );

  const handleToggleSection = useCallback(
    (mealType: MealType) => {
      haptics.selection();
      setExpandedSections((prev) => {
        const next = new Set(prev);
        const nowExpanded = !next.has(mealType);
        if (nowExpanded) {
          next.add(mealType);
        } else {
          next.delete(mealType);
        }
        if (Platform.OS === "ios") {
          const label = MEAL_LABELS[mealType];
          AccessibilityInfo.announceForAccessibility(
            `${label} ${nowExpanded ? "expanded" : "collapsed"}`,
          );
        }
        return next;
      });
    },
    [haptics, setExpandedSections],
  );

  const handleAddItem = useCallback(
    (mealType: MealType) => {
      haptics.selection();
      // A closed meal opens, so what the user adds is in view when they return.
      setExpandedSections((prev) =>
        prev.has(mealType) ? prev : new Set(prev).add(mealType),
      );
      openSheet("addItemMenu", mealType);
    },
    [haptics, openSheet, setExpandedSections],
  );

  const {
    suggestModalVisible,
    suggestMealType,
    handleSuggest,
    handleSelectSuggestion,
    closeSuggest,
    showUpgradeModal,
    setShowUpgradeModal,
  } = usePlanSuggestFlow({
    dateStr: selectedDateStr,
    initialMealType: "breakfast",
    canSuggest: features.aiMealSuggestions,
  });

  // Step a day back or forward without going back to the grid. Forward stops
  // at the plan's limit, as the week arrows do: an unknown plan rechecks
  // (owner ruling 2026-11-02), a known free plan gets the upgrade.
  const announceDay = useCallback((date: Date) => {
    AccessibilityInfo.announceForAccessibility(
      date.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
      }),
    );
  }, []);

  const handlePrevDay = useCallback(() => {
    haptics.selection();
    const prev = addDays(selectedDate, -1);
    setSelectedDate(prev);
    announceDay(prev);
  }, [haptics, selectedDate, announceDay]);

  const handleNextDay = useCallback(() => {
    const next = addDays(selectedDate, 1);
    const maxDaysForward = isPremium
      ? PREMIUM_MAX_DAYS_FORWARD
      : FREE_MAX_DAYS_FORWARD;
    if (isDayBeyondForwardLimit(next, today, maxDaysForward)) {
      if (planUnknown) {
        recheckPlan();
        return;
      }
      haptics.notification(Haptics.NotificationFeedbackType.Warning);
      setShowUpgradeModal(true);
      return;
    }
    haptics.selection();
    setSelectedDate(next);
    announceDay(next);
  }, [
    haptics,
    selectedDate,
    isPremium,
    today,
    planUnknown,
    recheckPlan,
    setShowUpgradeModal,
    announceDay,
  ]);

  const dayLabel = getDayLabel(selectedDate);
  const daySubtitle = getDaySubtitle(selectedDate, dayLabel);

  const handleConfirmItem = useCallback(
    (id: number) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      confirmItem(id, {
        onError: () => toast.error("Couldn't log the meal. Please try again."),
      });
    },
    [confirmItem, haptics, toast],
  );

  const handleBrowseRecipes = useCallback(() => {
    haptics.selection();
    navigation.navigate("RecipeBrowser", {});
  }, [haptics, navigation]);

  const handleRefresh = useCallback(async () => {
    // invalidateMealPlanItems fires-and-forgets internally (its own callers
    // never await it either); the pull-to-refresh spinner is driven by
    // useMealPlanItems' own `isRefetching`, not by this callback's await, so
    // that's still coordinated. The calorie goal and daily-summary (L6,
    // 2026-09-23 audit) were previously never refreshed here at all.
    invalidateMealPlanItems(queryClient);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: GOALS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailySummary }),
    ]);
    haptics.impact();
  }, [queryClient, haptics]);

  // The screen has no stack header, so it draws its own Back, in the loading
  // state too.
  const backButton = (
    <Pressable
      style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.7 }]}
      onPress={() => navigation.goBack()}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <Feather name="arrow-left" size={22} color={theme.text} />
    </Pressable>
  );

  if (showSkeleton) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top + contentInset,
            paddingBottom: tabBarHeight + Spacing.xl,
            backgroundColor: theme.backgroundRoot,
          },
        ]}
      >
        {backButton}
        <SkeletonProvider>
          <SkeletonLoadingRegion
            style={styles.skeletonContainer}
            testID="meal-plan-loading-skeleton"
          >
            <SkeletonBox width="60%" height={24} borderRadius={8} />
            <View style={{ height: Spacing.lg }} />
            <SkeletonBox width="100%" height={56} borderRadius={12} />
            <View style={{ height: Spacing.xl }} />
            {[1, 2, 3, 4].map((i) => (
              <View key={i} style={{ marginBottom: Spacing.lg }}>
                <SkeletonBox width="30%" height={16} borderRadius={4} />
                <View style={{ height: Spacing.sm }} />
                <SkeletonBox width="100%" height={48} borderRadius={8} />
              </View>
            ))}
          </SkeletonLoadingRegion>
        </SkeletonProvider>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        testID="meal-plan-day-scroll"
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
        // is open — see docs/solutions/conventions/
        // in-screen-overlay-needs-android-focus-trap-2026-06-22.md. iOS is
        // already trapped separately via accessibilityViewIsModal on each
        // sheet's own content root, so no accessibilityElementsHidden here.
        importantForAccessibility={
          isAnySheetOpen ? "no-hide-descendants" : "auto"
        }
      >
        {backButton}

        {/* Day label, its date, and arrows to the day before and after */}
        <View style={styles.dayHeader}>
          <View style={styles.dayTitles}>
            <ThemedText
              style={styles.dayLabel}
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
              accessibilityRole="header"
            >
              {dayLabel}
            </ThemedText>
            {daySubtitle ? (
              <ThemedText
                style={[styles.daySubtitle, { color: theme.textSecondary }]}
                maxScale={MAX_FONT_SCALE_CONSTRAINED}
              >
                {daySubtitle}
              </ThemedText>
            ) : null}
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.dayArrow,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handlePrevDay}
            accessibilityRole="button"
            accessibilityLabel="Previous day"
          >
            <Feather name="chevron-left" size={20} color={theme.text} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.dayArrow,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handleNextDay}
            accessibilityRole="button"
            accessibilityLabel="Next day"
          >
            <Feather name="chevron-right" size={20} color={theme.text} />
          </Pressable>
        </View>

        {/* Calorie summary — suppress against the 2000 default when the budget
            fetch failed, so the user isn't shown a confident-wrong goal. */}
        {budgetErrorNoData ? (
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Couldn't load your calorie budget"
            description="We couldn't load your goal for this day. Pull down to refresh or tap below to try again."
            actionLabel="Try Again"
            onAction={() => {
              void refetchBudget();
            }}
          />
        ) : (
          <DayCalorieSummary
            consumed={dailyTotals.calories}
            goal={calorieGoal}
            protein={dailyTotals.protein}
            carbs={dailyTotals.carbs}
            fat={dailyTotals.fat}
          />
        )}

        {/* A failed items fetch with no cached data (isLoadingError) renders
            HERE, where the list would go — distinct from `isRefetching`
            (pull-to-refresh keeps the loaded week) and from isRefetchError
            (a background failure with cached data, which keeps showing the
            stale week). Without this branch a failed initial fetch looked
            like a legitimately empty week (2026-09-23 audit, M18). Rendered
            in-scroll, not as an early return, so the week navigation, top
            actions and pull-to-refresh — none of which depend on this query
            — stay usable. */}
        {isLoadingError ? (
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
        ) : selectedDayItems.length === 0 ? (
          <EmptyState
            variant="firstTime"
            icon="calendar"
            title="No meals planned yet"
            description="Plan your week's meals to hit your nutrition goals and auto-generate your grocery list."
            actionLabel="Browse Recipes"
            onAction={handleBrowseRecipes}
          />
        ) : (
          MEAL_TYPES.map((mealType) => {
            const sectionItems = itemsByMealType[mealType] || [];
            return (
              <MealSlotSection
                key={mealType}
                mealType={mealType}
                items={sectionItems}
                confirmedIds={confirmedIds}
                onItemPress={handleItemPress}
                onRemoveItem={handleRemoveItem}
                onAddItem={handleAddItem}
                onSuggest={handleSuggest}
                onConfirmItem={handleConfirmItem}
                onReorder={handleReorder}
                canSuggest={features.aiMealSuggestions}
                canConfirm={features.mealConfirmation}
                isExpanded={expandedSections.has(mealType)}
                onToggle={handleToggleSection}
                sectionSummary={sectionSummaries[mealType]}
                familyById={familyById}
                onChangeAudience={family ? handleOpenAudience : undefined}
              />
            );
          })
        )}

        {/* Spacer for FAB clearance */}
      </ScrollView>

      {/* Modals */}
      <MealSuggestionsModal
        visible={suggestModalVisible}
        date={selectedDateStr}
        mealType={suggestMealType}
        onClose={closeSuggest}
        onSelectSuggestion={handleSelectSuggestion}
      />
      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />
      {/* NOTE: `accessibilityViewIsModal` was previously set on each sheet
          below too, but @gorhom/bottom-sheet's BottomSheet has no
          rest-spread, so it was silently dropped — a no-op / false
          focus-trap assurance (same dead prop ConfirmationModal.tsx's own
          fix removed). The real fix lives on each sheet's own inner content
          View, not here: AddItemMenuSheetContent, ImportRecipeSheetContent
          (shared — already had it), QuickAddSheetContent, and
          SimpleEntrySheetContent all set accessibilityViewIsModal on their
          own root View. See docs/solutions/conventions/
          a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md.
          The other focus-trap todo
          (P2-2026-09-05-confirmation-sheet-lacks-android-talkback-focus-trap.md)
          is scoped to ConfirmationModal.tsx and its useConfirmationModal()
          callers only, not this screen. */}
      <BottomSheetModal
        ref={addItemMenuSheetRef}
        snapPoints={
          family ? FAMILY_ADD_MENU_SNAP_POINTS : ADD_ITEM_MENU_SNAP_POINTS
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
      <BottomSheetModal
        ref={audienceSheetRef}
        snapPoints={AUDIENCE_SHEET_SNAP_POINTS}
        enableDynamicSizing={false}
        onDismiss={handleAudienceDismiss}
        onChange={onSheetChange}
        onAnimate={onSheetAnimate}
        {...sheetHostProps}
      >
        {family && audienceItem ? (
          <AudienceSheetContent
            profiles={family.profiles}
            value={{
              audience: audienceItem.audience,
              familyProfileId: audienceItem.familyProfileId,
            }}
            onChange={handleChooseAudience}
          />
        ) : null}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  skeletonContainer: {
    padding: Spacing.lg,
  },
  // A 44pt target whose arrow lines up with the title's left edge.
  backButton: {
    width: 44,
    height: 44,
    justifyContent: "center",
    marginLeft: Spacing.lg - 2,
  },
  dayHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: Spacing.lg,
    paddingRight: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  dayTitles: {
    flex: 1,
    gap: 2,
  },
  // The page title: the stack bar above carries only Back.
  dayLabel: {
    fontSize: 28,
    lineHeight: 34,
    fontFamily: FontFamily.bold,
  },
  daySubtitle: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  dayArrow: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
