import { useSheetWidthStyle } from "@/hooks/useContentWidth";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
  Pressable,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  useNavigation,
  useFocusEffect,
  useIsFocused,
} from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import Animated, {
  FadeInDown,
  useAnimatedRef,
  measure,
  scrollTo,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import { Feather } from "@expo/vector-icons";
import { BottomSheetModal, BottomSheetBackdrop } from "@gorhom/bottom-sheet";
import type { BottomSheetBackdropProps } from "@gorhom/bottom-sheet";

import { collapseTimingConfig } from "@/constants/animations";
import {
  glideToTopOffset,
  nextOpenDrawer,
  scrollBottomPadding,
} from "@/components/home/inline-drawer-utils";
import { HomeInlineDrawer } from "@/components/home/HomeInlineDrawer";
import { DailySummaryHeader } from "@/components/home/DailySummaryHeader";
import { ThemedText } from "@/components/ThemedText";
import { RecipeCarousel } from "@/components/home/RecipeCarousel";
import { useDismissReasonSheet } from "@/hooks/useDismissReasonSheet";
import { CuratedRecipeCarousel } from "@/components/home/CuratedRecipeCarousel";
import { RecentActionsRow } from "@/components/home/RecentActionsRow";
import { FeatureTip } from "@/components/FeatureTip";
import { useFeatureTip } from "@/hooks/useFeatureTip";
import { CollapsibleSection } from "@/components/home/CollapsibleSection";
import {
  calorieProgress,
  formatCalorieAmount,
  progressTrackOpacity,
} from "@/components/home/daily-summary-utils";
import { ActionRow } from "@/components/home/ActionRow";
import { QuickLogDrawer } from "@/components/home/QuickLogDrawer";
import {
  HOME_ACTIONS,
  getActionsByGroup,
  navigateAction,
  type HomeAction,
} from "@/components/home/action-config";
import type { SectionKey } from "@/lib/home-actions-storage";
import { useHomeActions } from "@/hooks/useHomeActions";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useAuthContext } from "@/context/AuthContext";
import { usePremiumContext } from "@/context/PremiumContext";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useDailyBudget } from "@/hooks/useDailyBudget";
import { useTheme } from "@/hooks/useTheme";
import { useKeyboardPush } from "@/lib/page-place";
import { useScrollLinkedHeader } from "@/hooks/useScrollLinkedHeader";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import {
  Spacing,
  FAB_CLEARANCE,
  FAB_SIZE,
  FontFamily,
  BorderRadius,
  withOpacity,
} from "@/constants/theme";
import { UpgradeModal } from "@/components/UpgradeModal";
import {
  ImportRecipeSheetContent,
  IMPORT_RECIPE_SNAP_POINTS,
} from "@/components/meal-plan/ImportRecipeSheet";
import type { HomeScreenNavigationProp } from "@/types/navigation";
import { RecipeSearchDrawer } from "@/components/home/RecipeSearchDrawer";
import { GenerateRecipeDrawer } from "@/components/home/GenerateRecipeDrawer";
import { initRecentSearchesCache } from "@/lib/recent-recipe-searches-storage";

// First-frame estimate only: the real expanded height is measured from the
// header's content (greeting + calorie card), so larger text never clips it.
const HOME_HEADER_EXPANDED_ESTIMATE = 190;
const HOME_HEADER_COLLAPSED = 44;
const HOME_COLLAPSE_THRESHOLD = 80;

// Sheet contents draw their own drag indicator — hide the library's default
// (otherwise both render). Module-level so BottomSheetModal's memo holds.
const SHEET_HANDLE_HIDDEN = { display: "none" as const };

const SECTIONS: { key: SectionKey; title: string; delay: number }[] = [
  { key: "nutrition", title: "Nutrition & Health", delay: 150 },
  { key: "recipes", title: "Recipes", delay: 200 },
  { key: "planning", title: "Planning", delay: 250 },
];

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const navigation = useNavigation<HomeScreenNavigationProp>();
  // Destructure rather than depend on the whole useHaptics() return —
  // although useHaptics() now memoizes it (see useHaptics.ts), depending on
  // the specific method each callback actually calls is the primary fix
  // (docs/rules/hooks.md) and keeps these four callbacks' deps minimal.
  const { impact: hapticImpact, notification: hapticNotification } =
    useHaptics();
  const { reducedMotion } = useAccessibility();
  const { user } = useAuthContext();
  const { theme, isDark } = useTheme();
  // `measure` gives a place in the window; the bar is measured in the page.
  const pagePush = useKeyboardPush();
  const progressTrackColor = withOpacity(
    theme.text,
    progressTrackOpacity(isDark),
  );

  const { sections, toggleSection, recentActions, recordAction, usageCounts } =
    useHomeActions();
  const queryClient = useQueryClient();
  // DailySummaryHeader receives budget data as props — there is one observer of
  // this query key. The `meta` flag suppresses the global error toast so the
  // inline CarouselError in DailySummaryHeader is the only error surface.
  const {
    data: budget,
    refetch,
    isRefetching,
    isLoading: budgetIsLoading,
    isError: budgetIsError,
  } = useDailyBudget(undefined, { meta: { silentError: true } });

  const [headerExpandedHeight, setHeaderExpandedHeight] = useState(
    HOME_HEADER_EXPANDED_ESTIMATE,
  );
  const handleHeaderContentLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.ceil(e.nativeEvent.layout.height);
    setHeaderExpandedHeight((prev) => (prev === h ? prev : h));
  }, []);

  const {
    scrollHandler,
    scrollY,
    headerAnimatedStyle,
    collapsedBarAnimatedStyle,
    isBarVisible,
  } = useScrollLinkedHeader({
    expandedHeight: headerExpandedHeight,
    collapsedHeight: HOME_HEADER_COLLAPSED,
    collapseThreshold: HOME_COLLAPSE_THRESHOLD,
    reducedMotion,
  });

  const isPremium = user?.subscriptionTier === "premium";
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  // Quick Log reads the server-resolved, expiry-aware feature flag: the raw
  // tier above still says "premium" after a subscription lapses, and the
  // server refuses that account's parse. It stays unlocked until the
  // subscription has loaded, so a premium user never sees the lock flash
  // (the server still enforces the gate).
  const canQuickLog = usePremiumFeature("textFoodParsing");
  const { isPremiumResolved, features } = usePremiumContext();

  // Teaching tip for the + / Scan button (replaces the Discover carousel).
  // Free users are only told about what their plan scans.
  const scanTip = useFeatureTip("home-scan", {
    feature: "scan",
    eligible: true,
    ready: isPremiumResolved,
  });
  const scanTipText =
    features.receiptScanner && features.menuScanner
      ? "Scan a barcode, label, receipt or menu."
      : "Scan a barcode or nutrition label.";
  const quickLogLocked = isPremiumResolved && !canQuickLog;
  // Pantry uses the same flag as the Profile tile (LibraryGrid) so both
  // entry points lock identically and open the paywall (QA sweep #65).
  const canUsePantry = usePremiumFeature("pantryTracking");
  const pantryLocked = isPremiumResolved && !canUsePantry;
  const isActionLocked = useCallback(
    (action: HomeAction) => {
      if (!action.premium) return false;
      if (action.id === "quick-log") return quickLogLocked;
      if (action.id === "pantry") return pantryLocked;
      return !isPremium;
    },
    [isPremium, quickLogLocked, pantryLocked],
  );

  // BottomSheetModal must be declared directly in this screen component —
  // declaring it inside an imported child component silently breaks
  // .present(). Presented imperatively in the press handler (the
  // useBeverageSheet-verified shape) — the state→effect→present shape
  // silently fails on this screen. See docs/solutions.
  const importSheetRef = useRef<BottomSheetModal>(null);

  // "Why hide this recipe?" — owned here for the same .present() reason.
  const {
    open: openDismissReasonSheet,
    isOpen: isDismissReasonSheetOpen,
    DismissReasonSheet,
  } = useDismissReasonSheet();

  // Imperative host — see useSheetBackHandler's JSDoc for onSheetChange/onSheetAnimate semantics.
  const {
    onSheetChange: handleImportSheetChange,
    onSheetAnimate: handleImportSheetAnimate,
  } = useSheetBackHandler(importSheetRef);

  // Android TalkBack background focus trap (iOS already trapped via
  // accessibilityViewIsModal on the sheet's own content root, set inside
  // ImportRecipeSheetContent). Opened synchronously alongside .present() in
  // handleActionPress; released only once BottomSheetModal's own onDismiss
  // confirms the sheet has fully closed (post close-animation, the same
  // asymmetric bias useSheetBackHandler uses) — never released early.
  const [isImportSheetOpen, setIsImportSheetOpen] = useState(false);
  const handleImportSheetClosed = useCallback(() => {
    setIsImportSheetOpen(false);
  }, []);
  const isSheetOpen = isImportSheetOpen || isDismissReasonSheetOpen;

  const renderImportSheetBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.35}
        pressBehavior="close"
      />
    ),
    [],
  );

  const handleImportSheetDismiss = useCallback(() => {
    importSheetRef.current?.dismiss();
  }, []);

  // BottomSheetModal's own background defaults to white regardless of theme —
  // it must be themed explicitly (memoized so the modal's memo holds).
  const sheetBackgroundStyle = useMemo(
    () => ({ backgroundColor: theme.backgroundDefault }),
    [theme.backgroundDefault],
  );

  const handleImportUrlNavigate = useCallback(() => {
    navigation.navigate("MealPlanTab", {
      screen: "RecipeImport",
      params: { fromHome: true },
    });
  }, [navigation]);

  const handleImportPhotoNavigate = useCallback(
    (uri: string) => {
      navigation.navigate("MealPlanTab", {
        screen: "RecipePhotoImport",
        params: { photoUri: uri, fromHome: true },
      });
    },
    [navigation],
  );

  const handleImportTextNavigate = useCallback(
    (text: string) => {
      navigation.navigate("MealPlanTab", {
        screen: "RecipeTextImport",
        params: { pastedText: text, fromHome: true },
      });
    },
    [navigation],
  );

  const importSheetChildren = useMemo(
    () => (
      <ImportRecipeSheetContent
        mealType={null}
        onDismiss={handleImportSheetDismiss}
        onNavigateUrlImport={handleImportUrlNavigate}
        onPhotoImport={handleImportPhotoNavigate}
        onTextImport={handleImportTextNavigate}
      />
    ),
    [
      handleImportSheetDismiss,
      handleImportUrlNavigate,
      handleImportPhotoNavigate,
      handleImportTextNavigate,
    ],
  );

  const { height: screenHeight } = useWindowDimensions();
  const DRAWER_MAX_HEIGHT = Math.round(screenHeight * 0.75);
  const collapsedBarHeight = insets.top + HOME_HEADER_COLLAPSED;

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const searchRowRef = useAnimatedRef<Animated.View>();
  const generateRowRef = useAnimatedRef<Animated.View>();
  const quickLogRowRef = useAnimatedRef<Animated.View>();
  const drawerRowRefs: Record<string, typeof searchRowRef> = {
    "search-recipes": searchRowRef,
    "generate-recipe": generateRowRef,
    "quick-log": quickLogRowRef,
  };

  const [openDrawerId, setOpenDrawerId] = useState<string | null>(null);
  const hasOpenDrawer = openDrawerId !== null;

  // The last keyboard height a keyboard-show reported, and how many shows there
  // have been. iOS lays the keyboard over the page without shrinking this scroll
  // view, so on a short page there is no scroll range left to lift an open
  // drawer's input above it: the content is padded by that height while a
  // drawer is open (scrollBottomPadding). It is NOT cleared when the keyboard
  // hides — removing the padding shrinks the content beneath the lifted offset
  // and the page snaps back in one frame. `shows` counts events instead of
  // comparing heights because a second show at the same height still needs its
  // own glide. iOS reports the show before the animation starts, so the lift
  // runs alongside it; Android only has the did-event. Shows are ignored while
  // Home is blurred: the focus-effect cleanup nulls the open drawer on blur, so
  // a blurred show could only re-render this screen for nothing.
  const [keyboard, setKeyboard] = useState({ height: 0, shows: 0 });
  const isFocused = useIsFocused();
  const isFocusedRef = useRef(isFocused);
  // Ref mirror, read later by the native Keyboard callback (not during render).
  useEffect(() => {
    isFocusedRef.current = isFocused;
  }, [isFocused]);
  useEffect(() => {
    const subscription = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (event) => {
        if (!isFocusedRef.current) return;
        setKeyboard((prev) => ({
          height:
            event.endCoordinates.height > 0
              ? event.endCoordinates.height
              : prev.height,
          shows: prev.shows + 1,
        }));
      },
    );
    return () => subscription.remove();
  }, []);

  const bottomPadding = scrollBottomPadding(
    tabBarHeight + Spacing.xl + FAB_CLEARANCE,
    keyboard.height,
    hasOpenDrawer,
    Spacing.lg,
  );

  const scrollContentContainerStyle = useMemo(
    () => ({
      paddingTop: insets.top + Spacing.lg,
      paddingBottom: bottomPadding,
    }),
    [insets.top, bottomPadding],
  );

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: ["/api/carousel"],
    });
    void queryClient.invalidateQueries({ queryKey: ["/api/curated-recipes"] });
    void refetch().then(() => hapticImpact());
  }, [queryClient, refetch, hapticImpact]);

  const handleActionPress = useCallback(
    (action: HomeAction) => {
      if (isActionLocked(action)) {
        hapticNotification(Haptics.NotificationFeedbackType.Warning);
        setShowUpgradeModal(true);
        return;
      }
      hapticImpact(Haptics.ImpactFeedbackStyle.Light);
      recordAction(action.id);
      if (action.id === "import-recipe") {
        importSheetRef.current?.present();
        setIsImportSheetOpen(true);
        return;
      }
      navigateAction(action, navigation);
    },
    [
      isActionLocked,
      hapticNotification,
      hapticImpact,
      recordAction,
      navigation,
    ],
  );

  const glideRowToTop = useCallback(
    (actionId: string) => {
      const rowRef = drawerRowRefs[actionId];
      if (!rowRef) return;
      const currentY = scrollY.value;
      const animated = !reducedMotion;
      // Reduced motion keeps the header expanded (no shrink to account for).
      const headerShrink = reducedMotion
        ? undefined
        : {
            expanded: headerExpandedHeight,
            collapsed: HOME_HEADER_COLLAPSED,
            threshold: HOME_COLLAPSE_THRESHOLD,
          };
      scheduleOnUI(() => {
        "worklet";
        const m = measure(rowRef);
        if (m === null) return;
        scrollTo(
          scrollRef,
          0,
          glideToTopOffset(
            currentY,
            m.pageY - pagePush,
            collapsedBarHeight,
            headerShrink,
          ),
          animated,
        );
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- animated refs + shared value are stable
    [collapsedBarHeight, reducedMotion, headerExpandedHeight, pagePush],
  );

  // Mirror of openDrawerId for the keyboard effect below. Declared first: effects
  // in one component run in declaration order.
  const openDrawerIdRef = useRef(openDrawerId);
  useEffect(() => {
    openDrawerIdRef.current = openDrawerId;
  }, [openDrawerId]);

  // The content padding has just grown (this render committed it), so the open
  // drawer's row can scroll further than the glide that ran when the drawer
  // opened — on a short page that one barely moved. Glide again now. Two things
  // grow it: a keyboard show (keyed on the show count, see `keyboard`), and a
  // drawer opening while a keyboard height is already known — the keyboard is
  // often still up then (a collapsed drawer's input keeps focus), so no new show
  // event arrives, and the open handler's own glide ran before this padding did.
  // A drawer closing also changes the padding, but then the ref is null: no glide.
  useEffect(() => {
    if (keyboard.shows === 0) return;
    const drawerId = openDrawerIdRef.current;
    if (drawerId !== null) glideRowToTop(drawerId);
  }, [keyboard.shows, bottomPadding, glideRowToTop]);

  // Pending drawer-switch timer (collapse-then-open). Held in a ref so a user
  // drag or screen blur during the collapse window can cancel the reopen.
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDrawerToggle = useCallback(
    (action: HomeAction) => {
      // Premium gate reimplemented here (inline path bypasses handleActionPress)
      const opening = openDrawerId !== action.id;
      if (opening && isActionLocked(action)) {
        hapticNotification(Haptics.NotificationFeedbackType.Warning);
        setShowUpgradeModal(true);
        return;
      }
      hapticImpact(Haptics.ImpactFeedbackStyle.Light);
      // Any tap supersedes a pending drawer-switch reopen — cancel it first so a
      // fast re-tap during the collapse window (which sees openDrawerId already
      // null → the non-switch branch below) can't be clobbered by the stale timer.
      if (switchTimerRef.current) {
        clearTimeout(switchTimerRef.current);
        switchTimerRef.current = null;
      }
      const { next, isSwitch } = nextOpenDrawer(openDrawerId, action.id);
      if (isSwitch) {
        // Collapse the open one first, then open + glide the new one (avoids
        // three concurrent animations racing a moving target). Reduced motion
        // snaps instantly, so skip the collapse delay.
        setOpenDrawerId(null);
        const delay = reducedMotion
          ? 0
          : (collapseTimingConfig.duration ?? 250);
        switchTimerRef.current = setTimeout(() => {
          switchTimerRef.current = null;
          setOpenDrawerId(next);
          if (next) glideRowToTop(next);
        }, delay);
      } else {
        setOpenDrawerId(next);
        if (next) glideRowToTop(next);
      }
    },
    [
      openDrawerId,
      isActionLocked,
      hapticNotification,
      hapticImpact,
      glideRowToTop,
      reducedMotion,
    ],
  );

  useFocusEffect(
    useCallback(() => {
      return () => {
        // Close when Home loses focus; cancel any pending drawer-switch reopen.
        if (switchTimerRef.current) {
          clearTimeout(switchTimerRef.current);
          switchTimerRef.current = null;
        }
        setOpenDrawerId(null);
      };
    }, []),
  );

  // The subscription check can resolve AFTER a free/lapsed user has already
  // opened the Quick Log row (isPremiumResolved arrives late). Without this,
  // the header repaints locked but the body stays open with a live input,
  // and the next tap closes the drawer instead of showing the upgrade flow.
  // Adjusted during render (guarded, so it settles in one extra pass) — the
  // tap handlers read openDrawerId, so the state itself must be cleared.
  if (quickLogLocked && openDrawerId === "quick-log") setOpenDrawerId(null);

  useEffect(() => {
    const uid = user?.id != null ? String(user.id) : null;
    void initRecentSearchesCache(uid);
  }, [user?.id]);

  const closeDrawer = useCallback(() => setOpenDrawerId(null), []);
  // Parsed results land under the input; glide the row up so they and Log All
  // are on screen rather than below the fold.
  const handleQuickLogResults = useCallback(
    () => glideRowToTop("quick-log"),
    [glideRowToTop],
  );

  const renderInlineAction = (action: HomeAction) => {
    const rowRef = drawerRowRefs[action.id];
    const isLocked = isActionLocked(action);
    const isOpen = openDrawerId === action.id;
    // The drawer shells are presentational (no ref); wrap here so measure()
    // can locate this row for glide-to-top.
    if (action.id === "quick-log") {
      return (
        <Animated.View key={action.id} ref={rowRef}>
          <QuickLogDrawer
            action={action}
            isOpen={isOpen}
            onToggle={() => handleDrawerToggle(action)}
            onClose={closeDrawer}
            isLocked={isLocked}
            onResultsShown={handleQuickLogResults}
          />
        </Animated.View>
      );
    }
    return (
      <Animated.View key={action.id} ref={rowRef}>
        <HomeInlineDrawer
          icon={action.icon}
          label={action.label}
          subtitle={action.subtitle}
          isOpen={isOpen}
          onToggle={() => handleDrawerToggle(action)}
          maxHeight={DRAWER_MAX_HEIGHT}
          isLocked={isLocked}
        >
          {action.id === "search-recipes" ? (
            <RecipeSearchDrawer
              isOpen={isOpen}
              onUsed={() => recordAction(action.id)}
            />
          ) : action.id === "generate-recipe" ? (
            <GenerateRecipeDrawer
              isOpen={isOpen}
              onUsed={() => recordAction(action.id)}
            />
          ) : (
            <ThemedText type="small">Coming soon</ThemedText>
          )}
        </HomeInlineDrawer>
      </Animated.View>
    );
  };

  // Budget failed and nothing cached — the collapsed bar (a separate surface
  // that appears on scroll, below the DailySummaryHeader's own error UI) must
  // not show an empty "/ cal" string. Surface a recoverable affordance here too.
  const budgetErrored = budgetIsError && !budget;

  const handleCalorieTap = useCallback(() => {
    hapticImpact(Haptics.ImpactFeedbackStyle.Light);
    if (budgetErrored) {
      void refetch();
      return;
    }
    navigation.navigate("DailyNutritionDetail");
  }, [hapticImpact, navigation, budgetErrored, refetch]);

  const calorieText = budget
    ? formatCalorieAmount(budget.foodCalories, budget.calorieGoal)
    : budgetErrored
      ? "Couldn't load — tap to retry"
      : "";

  const sheetWidthStyle = useSheetWidthStyle();

  return (
    <>
      {/* Collapsed summary bar (visible when scrolled) */}
      <Animated.View
        testID="home-collapsed-bar"
        style={[
          styles.collapsedBar,
          collapsedBarAnimatedStyle,
          {
            paddingTop: insets.top,
            backgroundColor: theme.backgroundRoot,
            borderBottomColor: theme.border,
          },
        ]}
        pointerEvents={isBarVisible ? "auto" : "none"}
        // pointerEvents="none" does NOT remove the bar from the a11y tree —
        // hide it explicitly or screen readers focus an invisible button.
        accessibilityElementsHidden={!isBarVisible}
        // This bar is a SIBLING of the ScrollView below (not a descendant),
        // so the ScrollView's own Android trap (isSheetOpen further
        // down) does not cover it — it needs the same isSheetOpen
        // condition composed in directly. Found in review (2026-09-23):
        // the bar's own isBarVisible-driven exclusion is independent of
        // sheet state, so a TalkBack user could reach this Pressable behind
        // an open sheet whenever the bar happens to be visible (the
        // "import-recipe" action is in a CollapsibleSection far down the
        // page, so isBarVisible is very likely already true by the time
        // this sheet opens in practice).
        importantForAccessibility={
          isBarVisible && !isSheetOpen ? "auto" : "no-hide-descendants"
        }
      >
        <Pressable
          onPress={handleCalorieTap}
          style={({ pressed }) => [
            styles.collapsedBarContent,
            pressed && { opacity: 0.7 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            budgetErrored
              ? calorieText
              : calorieText
                ? `${calorieText}. Tap for details.`
                : "Calorie summary loading"
          }
        >
          <ThemedText style={[styles.collapsedBarText, { color: theme.text }]}>
            {calorieText}
          </ThemedText>
          {/* The calorie card's bar, in small, so the pinned bar still reads
              as today's progress. */}
          {budget ? (
            <View
              style={[
                styles.miniTrack,
                { backgroundColor: progressTrackColor },
              ]}
            >
              <View
                style={[
                  styles.miniFill,
                  {
                    backgroundColor: theme.control,
                    width: `${calorieProgress(budget.foodCalories, budget.calorieGoal) * 100}%`,
                  },
                ]}
              />
            </View>
          ) : null}
          <Feather
            name="chevron-right"
            size={14}
            color={theme.textSecondary}
            accessible={false}
          />
        </Pressable>
      </Animated.View>

      <Animated.ScrollView
        testID="home-scroll"
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={scrollContentContainerStyle}
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        // Android TalkBack background focus trap while either sheet is
        // open — see docs/solutions/conventions/
        // in-screen-overlay-needs-android-focus-trap-2026-06-22.md. iOS is
        // already trapped separately via accessibilityViewIsModal on the
        // sheet's own content root, so no accessibilityElementsHidden here.
        importantForAccessibility={isSheetOpen ? "no-hide-descendants" : "auto"}
        onScroll={scrollHandler}
        onScrollBeginDrag={() => {
          if (switchTimerRef.current) {
            clearTimeout(switchTimerRef.current);
            switchTimerRef.current = null;
          }
          if (openDrawerId !== null) setOpenDrawerId(null);
        }}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={handleRefresh} />
        }
      >
        <Animated.View
          style={[styles.expandableHeader, headerAnimatedStyle]}
          // Inverse of the collapsed bar: when the bar takes over, the faded
          // header is visually gone but still in the a11y tree — hide it.
          accessibilityElementsHidden={isBarVisible}
          importantForAccessibility={
            isBarVisible ? "no-hide-descendants" : "auto"
          }
        >
          {/* Measured at its natural height: the animated parent clips it
              while collapsing, but this child keeps its own size. */}
          <View onLayout={handleHeaderContentLayout}>
            <DailySummaryHeader
              onCalorieTap={handleCalorieTap}
              budget={budget}
              isLoading={budgetIsLoading}
              isError={budgetIsError}
              refetch={refetch}
            />
          </View>
        </Animated.View>

        <Animated.View
          entering={
            reducedMotion ? undefined : FadeInDown.delay(100).duration(400)
          }
        >
          <RecipeCarousel onDismissRequest={openDismissReasonSheet} />
        </Animated.View>

        <RecentActionsRow
          recentActionIds={recentActions}
          allActions={HOME_ACTIONS}
          onActionPress={handleActionPress}
          usageCounts={usageCounts}
        />

        <Animated.View
          entering={
            reducedMotion ? undefined : FadeInDown.delay(150).duration(400)
          }
        >
          <CuratedRecipeCarousel />
        </Animated.View>

        {SECTIONS.map(({ key, title, delay }) => (
          <Animated.View
            key={key}
            entering={
              reducedMotion ? undefined : FadeInDown.delay(delay).duration(400)
            }
          >
            <CollapsibleSection
              title={title}
              isExpanded={sections[key]}
              onToggle={() => toggleSection(key)}
            >
              {/* One card per section, hairlines between its rows: the
                  links and the inline drawers read as one list. */}
              <View
                style={[
                  styles.sectionCard,
                  { backgroundColor: theme.surface },
                  { borderWidth: 1, borderColor: theme.border },
                ]}
              >
                {/* Inner clip: an open drawer's tinted body keeps the card's
                    rounded corners. */}
                <View style={styles.sectionCardClip}>
                  {getActionsByGroup(key).map((action, i) => (
                    <React.Fragment key={action.id}>
                      {i > 0 ? (
                        <View
                          style={[
                            styles.rowDivider,
                            { backgroundColor: theme.border },
                          ]}
                        />
                      ) : null}
                      {action.renderInline ? (
                        renderInlineAction(action)
                      ) : (
                        <ActionRow
                          icon={action.icon}
                          label={action.label}
                          subtitle={action.subtitle}
                          onPress={() => handleActionPress(action)}
                          isLocked={isActionLocked(action)}
                        />
                      )}
                    </React.Fragment>
                  ))}
                </View>
              </View>
            </CollapsibleSection>
          </Animated.View>
        ))}

        <View style={styles.bottomSpacer} />
      </Animated.ScrollView>

      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />

      <BottomSheetModal
        ref={importSheetRef}
        style={sheetWidthStyle}
        snapPoints={IMPORT_RECIPE_SNAP_POINTS}
        enableDynamicSizing={false}
        backdropComponent={renderImportSheetBackdrop}
        backgroundStyle={sheetBackgroundStyle}
        handleIndicatorStyle={SHEET_HANDLE_HIDDEN}
        onChange={handleImportSheetChange}
        onAnimate={handleImportSheetAnimate}
        onDismiss={handleImportSheetClosed}
        // @gorhom/bottom-sheet defaults accessible=true + accessibilityLabel
        // "Bottom Sheet" on the DraggableView that WRAPS these children. On
        // new-arch Fabric that makes the wrapper an accessibility LEAF
        // (isAccessibilityElement=YES), so VoiceOver — and Maestro's iOS driver —
        // see one opaque "Bottom Sheet" element and the title/message/buttons
        // (incl. their testIDs) become unreachable. accessible={false} keeps the
        // children individually exposed. MUST be `false`, not `null`: gorhom does
        // `_providedAccessible ?? undefined`, so null re-defaults to true.
        // See docs/solutions/logic-errors/gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios-2026-09-05.md.
        accessible={false}
      >
        {importSheetChildren}
      </BottomSheetModal>

      <DismissReasonSheet />

      {/* Points down at the + button, which the tab navigator draws
          bottom-right (ScanFAB: right Spacing.xl, above the tab bar). */}
      <FeatureTip
        text={scanTipText}
        visible={scanTip.visible}
        onDismiss={scanTip.dismiss}
        behindSheet={isSheetOpen}
        pointer="down"
        style={[
          styles.scanTip,
          { bottom: tabBarHeight + Spacing.lg + FAB_SIZE + Spacing.sm },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    marginHorizontal: Spacing.lg,
    borderRadius: BorderRadius.card,
  },
  sectionCardClip: {
    borderRadius: BorderRadius.card,
    overflow: "hidden",
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    // Starts under the label, past the 36pt icon (row padding lg + icon + gap md).
    marginLeft: Spacing.lg + 36 + Spacing.md,
  },
  scanTip: {
    position: "absolute",
    right: Spacing.xl,
  },
  collapsedBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  collapsedBarContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    minHeight: HOME_HEADER_COLLAPSED,
  },
  collapsedBarText: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  miniTrack: {
    width: 56,
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    marginLeft: Spacing.xs,
  },
  miniFill: {
    height: "100%",
    borderRadius: 3,
  },
  expandableHeader: {
    overflow: "hidden",
  },
  bottomSpacer: {
    height: Spacing.xl,
  },
});
