import React, { useCallback, useMemo, useEffect, useRef } from "react";
import {
  StyleSheet,
  View,
  SectionList,
  Pressable,
  RefreshControl,
  ActivityIndicator,
  AccessibilityInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHeaderHeight } from "@react-navigation/elements";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";
import { Feather } from "@expo/vector-icons";
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { SwipeableRow } from "@/components/SwipeableRow";
import { EmptyState } from "@/components/EmptyState";
import { SkeletonList } from "@/components/SkeletonLoader";
import { HistoryItemActions } from "@/components/HistoryItemActions";
import { UpgradeModal } from "@/components/UpgradeModal";
import { GroceryListPickerModal } from "@/components/GroceryListPickerModal";
import { FallbackImage } from "@/components/FallbackImage";
import { useTheme } from "@/hooks/useTheme";
import { useHistoryData } from "@/hooks/useHistoryData";
import { useOfflineGuard } from "@/hooks/useOfflineGuard";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";
import { pressSpringConfig, expandTimingConfig } from "@/constants/animations";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { ScannedItemResponse } from "@/types/api";
import { resolveImageUrl } from "@/lib/query-client";
import { useDelayedLoadingAnnouncement } from "@/hooks/useDelayedLoadingAnnouncement";
import {
  getHistoryMetaLine,
  groupHistoryByDay,
  type HistoryDaySection,
} from "./HistoryScreen-utils";

/** Height of the expanded action row */
const ACTION_ROW_HEIGHT = 90;

/** Cap staggered animation index to avoid slow entrance on long lists */
const MAX_ANIMATED_INDEX = 10;

const HistoryItem = React.memo(function HistoryItem({
  item,
  index,
  expandedItemId,
  onToggleExpand,
  onNavigateToDetail,
  onQuickLog,
  isRecipeLocked,
  onFavourite,
  onGroceryList,
  onGenerateRecipe,
  onShare,
  onDiscard,
  favouritePendingItemId,
  discardPendingItemId,
  reducedMotion,
}: {
  item: ScannedItemResponse;
  index: number;
  expandedItemId: number | null;
  onToggleExpand: (itemId: number) => void;
  onNavigateToDetail: (itemId: number) => void;
  /** Absent when Quick Log is locked: the row then has no + button. */
  onQuickLog?: (item: ScannedItemResponse) => void;
  isRecipeLocked: boolean;
  onFavourite: (itemId: number) => void;
  onGroceryList: (item: ScannedItemResponse) => void;
  onGenerateRecipe: (item: ScannedItemResponse) => void;
  onShare: (item: ScannedItemResponse) => void;
  onDiscard: (item: ScannedItemResponse) => void;
  favouritePendingItemId: number | undefined;
  discardPendingItemId: number | undefined;
  reducedMotion: boolean;
}) {
  // Compute derived state internally so renderItem doesn't depend on expandedItemId
  // or mutation state. SectionList's extraData triggers re-render; memo compares props.
  const isExpanded = expandedItemId === item.id;
  const isFavouriteLoading = favouritePendingItemId === item.id;
  const isDiscardLoading = discardPendingItemId === item.id;
  const { theme } = useTheme();
  const scale = useSharedValue(1);
  const expandHeight = useSharedValue(0);
  const chevronRotation = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      expandHeight.value = isExpanded ? ACTION_ROW_HEIGHT : 0;
      chevronRotation.value = isExpanded ? 90 : 0;
      return;
    }

    expandHeight.value = withTiming(
      isExpanded ? ACTION_ROW_HEIGHT : 0,
      expandTimingConfig,
    );
    chevronRotation.value = withTiming(isExpanded ? 90 : 0, expandTimingConfig);
  }, [isExpanded, expandHeight, chevronRotation, reducedMotion]);

  const animatedScale = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const animatedExpand = useAnimatedStyle(() => ({
    height: expandHeight.value,
    overflow: "hidden" as const,
  }));

  const animatedChevron = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }));

  const handlePressIn = () => {
    if (!reducedMotion) {
      scale.set(withSpring(0.98, pressSpringConfig));
    }
  };

  const handlePressOut = () => {
    if (!reducedMotion) {
      scale.set(withSpring(1, pressSpringConfig));
    }
  };

  // A row opens its detail on the first tap (QA sweep #80); the actions area
  // is opened by the explicit chevron button beside it.
  const handlePress = () => onNavigateToDetail(item.id);

  const calorieText = item.calories
    ? `${Math.round(parseFloat(item.calories))} calories`
    : "calories unknown";

  // Brand and serving share one line so the row stays two lines tall.
  const metaLine = getHistoryMetaLine(item.brandName, item.servingSize);

  const enteringAnimation = reducedMotion
    ? undefined
    : FadeInDown.delay(Math.min(index, MAX_ANIMATED_INDEX) * 50).duration(300);

  return (
    <Animated.View entering={enteringAnimation}>
      <Animated.View style={animatedScale}>
        <SwipeableRow
          rightAction={{
            icon: "trash-2",
            label: "Discard",
            backgroundColor: theme.errorSolid,
            onAction: () => onDiscard(item),
          }}
          leftAction={{
            icon: item.isFavourited ? "heart" : "heart",
            label: item.isFavourited ? "Unfavourite" : "Favourite",
            backgroundColor: theme.accentSolid,
            color: theme.onAccent,
            onAction: () => onFavourite(item.id),
          }}
        >
          <Card elevation={1} contentStyle={styles.itemCard}>
            <View style={styles.itemContent}>
              <Pressable
                onPress={handlePress}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                style={styles.itemMain}
                accessibilityLabel={`${item.productName}${item.brandName && item.brandName !== "null" ? ` by ${item.brandName}` : ""}, ${calorieText}. Tap to view details.`}
                accessibilityRole="button"
              >
                <FallbackImage
                  source={{ uri: resolveImageUrl(item.imageUrl) ?? undefined }}
                  style={styles.itemImage}
                  fallbackStyle={{
                    ...styles.itemPlaceholder,
                    backgroundColor: theme.backgroundSecondary,
                  }}
                  fallbackIcon="package"
                  fallbackIconSize={24}
                  accessible={false}
                />

                <View style={styles.itemInfo}>
                  <ThemedText
                    type="body"
                    style={styles.itemName}
                    numberOfLines={1}
                  >
                    {item.productName}
                  </ThemedText>
                  {metaLine ? (
                    <ThemedText
                      type="small"
                      style={{ color: theme.textSecondary }}
                      numberOfLines={1}
                    >
                      {metaLine}
                    </ThemedText>
                  ) : null}
                  <View style={styles.bottomRow}>
                    <View style={styles.macroRow}>
                      {item.protein && !isNaN(parseFloat(item.protein)) ? (
                        <ThemedText
                          type="caption"
                          style={{ color: theme.proteinAccent }}
                        >
                          P {Math.round(parseFloat(item.protein))}g
                        </ThemedText>
                      ) : null}
                      {item.carbs && !isNaN(parseFloat(item.carbs)) ? (
                        <ThemedText
                          type="caption"
                          style={{ color: theme.carbsAccent }}
                        >
                          C {Math.round(parseFloat(item.carbs))}g
                        </ThemedText>
                      ) : null}
                      {item.fat && !isNaN(parseFloat(item.fat)) ? (
                        <ThemedText
                          type="caption"
                          style={{ color: theme.fatAccent }}
                        >
                          F {Math.round(parseFloat(item.fat))}g
                        </ThemedText>
                      ) : null}
                    </View>
                    <ThemedText type="small" style={styles.itemCaloriesValue}>
                      {item.calories
                        ? Math.round(parseFloat(item.calories))
                        : "—"}
                      {item.calories ? (
                        <ThemedText
                          type="caption"
                          style={{ color: theme.textSecondary }}
                        >
                          {" kcal"}
                        </ThemedText>
                      ) : null}
                    </ThemedText>
                  </View>
                </View>
              </Pressable>

              {onQuickLog ? (
                <Pressable
                  onPress={() => onQuickLog(item)}
                  hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  style={({ pressed }) => [
                    styles.quickLogButton,
                    {
                      backgroundColor: theme.backgroundSecondary,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Log ${item.productName} again`}
                  accessibilityHint="Opens Quick Log with the name filled in"
                >
                  <Feather
                    name="plus"
                    size={18}
                    color={theme.link}
                    accessible={false}
                  />
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => onToggleExpand(item.id)}
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                style={styles.expandButton}
                accessibilityRole="button"
                accessibilityLabel={`${isExpanded ? "Hide" : "Show"} actions for ${item.productName}`}
                accessibilityState={{ expanded: isExpanded }}
              >
                <Animated.View style={animatedChevron}>
                  <Feather
                    name="chevron-right"
                    size={20}
                    color={theme.textSecondary}
                    accessible={false}
                  />
                </Animated.View>
              </Pressable>
            </View>

            {/* Expandable actions area */}
            <Animated.View style={animatedExpand}>
              <HistoryItemActions
                isFavourited={item.isFavourited}
                isRecipeLocked={isRecipeLocked}
                isFavouriteLoading={isFavouriteLoading}
                isDiscardLoading={isDiscardLoading}
                onFavourite={() => onFavourite(item.id)}
                onGroceryList={() => onGroceryList(item)}
                onGenerateRecipe={() => onGenerateRecipe(item)}
                onShare={() => onShare(item)}
                onDiscard={() => onDiscard(item)}
              />
            </Animated.View>
          </Card>
        </SwipeableRow>
      </Animated.View>
    </Animated.View>
  );
});

// Memoized separator component to prevent re-renders
const ItemSeparator = React.memo(function ItemSeparator() {
  return <View style={{ height: Spacing.md }} />;
});

function HistoryEmptyState({ onScan }: { onScan?: () => void }) {
  return (
    <EmptyState
      variant="firstTime"
      icon="camera"
      title="No scans yet"
      description="Start scanning barcodes or nutrition labels to track your food"
      actionLabel="Scan Now"
      onAction={onScan}
    />
  );
}

function FavouritesEmptyState() {
  return (
    <EmptyState
      variant="firstTime"
      icon="heart"
      title="No favourites yet"
      description="Swipe right on a scan, or open its actions and tap the heart, to keep it here."
    />
  );
}

function HistoryFilter({
  favouritesOnly,
  onChange,
}: {
  favouritesOnly: boolean;
  onChange: (favouritesOnly: boolean) => void;
}) {
  return (
    <View style={styles.filterRow} accessibilityRole="tablist">
      <Chip
        label="All"
        variant="filter"
        selected={!favouritesOnly}
        onPress={() => onChange(false)}
        accessibilityRole="tab"
      />
      <Chip
        label="Favourites"
        variant="filter"
        selected={favouritesOnly}
        onPress={() => onChange(true)}
        accessibilityRole="tab"
      />
    </View>
  );
}

function DayHeading({ title }: { title: string }) {
  const { theme } = useTheme();
  return (
    <View style={styles.dayHeading}>
      <ThemedText
        type="small"
        style={[styles.dayHeadingText, { color: theme.textSecondary }]}
        accessibilityRole="header"
      >
        {title}
      </ThemedText>
    </View>
  );
}

function LoadingFooter() {
  const { theme } = useTheme();
  return (
    <View
      style={styles.loadingFooter}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Loading more items"
    >
      <ActivityIndicator size="small" color={theme.textSecondary} />
    </View>
  );
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  // Safe fallback: returns 0 when not inside a bottom tab navigator (e.g. ProfileStack)
  const tabBarHeight = React.useContext(BottomTabBarHeightContext) ?? 0;
  const { theme } = useTheme();

  const { isOffline } = useOfflineGuard();

  const {
    // State
    expandedItemId,
    upgradeModalVisible,
    setUpgradeModalVisible,
    groceryPickerVisible,
    setGroceryPickerVisible,
    groceryItemName,
    reducedMotion,
    isRecipeLocked,
    isQuickLogLocked,
    favouritesOnly,
    setFavouritesOnly,

    // Data
    displayItems,
    isLoading,
    isError,
    isRefetching,
    isFetchingNextPage,
    favouritePendingItemId,
    discardPendingItemId,

    // Handlers
    handleRefresh,
    handleToggleExpand,
    handleNavigateToDetail,
    handleQuickLog,
    handleFavourite,
    handleGroceryList,
    handleGenerateRecipe,
    handleShare,
    handleDiscard,
    handleScanPress,
    handleScrollBeginDrag,
    handleEndReached,
  } = useHistoryData();

  // Announce the error transition for screen readers (cross-platform — the
  // EmptyState container has no live region, so announceForAccessibility carries
  // both VoiceOver and TalkBack with no double-announce). Skip the mount render
  // so a screen that opens already-errored does not announce on top of focus.
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (isError) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load your history. Try again.",
      );
    }
  }, [isError]);

  // Tell screen-reader users the history is loading. Delayed
  // 500ms to match the modal-safe pattern (docs/solutions/conventions/on-open-
  // announce-must-delay-past-modal-present-focus-shift-2026-06-25.md) —
  // harmless on this non-modal route, kept for consistency with the other
  // skeleton screens fixed alongside this one
  // (todos/archive/P2-2026-09-23-skeleton-loaders-screen-reader-busy-state.md).
  // Covers the SectionList's ListEmptyComponent skeleton.
  //
  // Gated on !isError too: without this guard, a fast error could announce
  // "Couldn't load..." and then, once this timer elapses, "Loading" — a
  // stale announcement after the failure was already reported.
  useDelayedLoadingAnnouncement(isLoading && !isError);

  // Offline transitions are announced by the always-mounted global OfflineBanner
  // (client/components/OfflineBanner.tsx) — iOS via announceForAccessibility,
  // Android via its assertive live-region alert. A per-screen announce here would
  // double-announce, so none is added.

  // One section per day, newest first; rebuilt from every loaded page.
  const sections = useMemo(
    () => groupHistoryByDay(displayItems ?? []),
    [displayItems],
  );

  // Memoised extraData so SectionList re-renders items when expand or mutation
  // state changes, even though renderItem itself is not recreated.
  const extraData = useMemo(
    () => ({ expandedItemId, favouritePendingItemId, discardPendingItemId }),
    [expandedItemId, favouritePendingItemId, discardPendingItemId],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ScannedItemResponse; index: number }) => (
      <HistoryItem
        item={item}
        index={index}
        expandedItemId={expandedItemId}
        onToggleExpand={handleToggleExpand}
        onNavigateToDetail={handleNavigateToDetail}
        onQuickLog={isQuickLogLocked ? undefined : handleQuickLog}
        isRecipeLocked={isRecipeLocked}
        onFavourite={handleFavourite}
        onGroceryList={handleGroceryList}
        onGenerateRecipe={handleGenerateRecipe}
        onShare={handleShare}
        onDiscard={handleDiscard}
        favouritePendingItemId={favouritePendingItemId}
        discardPendingItemId={discardPendingItemId}
        reducedMotion={reducedMotion}
      />
    ),
    // expandedItemId and mutation pending state are intentionally excluded —
    // they change frequently and would force renderItem to be recreated for
    // every expand/collapse or mutation start/end. Instead, SectionList's
    // extraData triggers re-renders and React.memo on HistoryItem ensures
    // only affected items update.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reason: renderItem stability optimisation
    [
      handleToggleExpand,
      handleNavigateToDetail,
      handleQuickLog,
      isQuickLogLocked,
      isRecipeLocked,
      handleFavourite,
      handleGroceryList,
      handleGenerateRecipe,
      handleShare,
      handleDiscard,
      reducedMotion,
    ],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: HistoryDaySection<ScannedItemResponse> }) => (
      <DayHeading title={section.title} />
    ),
    [],
  );

  // Error gate — only fires when there is no cached data to show. The filter
  // stays on top: All and Favourites are separate queries, so a failed
  // Favourites load must still leave the way back to All.
  if (isError) {
    return (
      <View
        style={[
          styles.errorScreen,
          {
            backgroundColor: theme.backgroundRoot,
            paddingTop: headerHeight + Spacing.xl,
            paddingBottom: tabBarHeight + Spacing.xl,
          },
        ]}
      >
        <HistoryFilter
          favouritesOnly={favouritesOnly}
          onChange={setFavouritesOnly}
        />
        <View style={styles.errorContainer}>
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Couldn't load your history"
            description="Something went wrong loading your scan history. Check your connection and try again."
            actionLabel="Try Again"
            onAction={() => {
              void handleRefresh();
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <>
      {isOffline && (
        <ThemedText
          type="small"
          style={{
            color: theme.textSecondary,
            textAlign: "center",
            paddingVertical: Spacing.sm,
          }}
        >
          You&apos;re offline. Deletions will sync when you reconnect.
        </ThemedText>
      )}
      <SectionList
        {...FLATLIST_DEFAULTS}
        style={{ flex: 1, backgroundColor: theme.backgroundRoot }}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: headerHeight + Spacing.xl,
            paddingBottom: tabBarHeight + Spacing.xl,
          },
          displayItems.length === 0 && !isLoading && styles.emptyListContent,
        ]}
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        sections={isLoading ? [] : sections}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        // Not sticky: the list starts below a see-through header by padding,
        // so a pinned day heading would slide up under it.
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <HistoryFilter
            favouritesOnly={favouritesOnly}
            onChange={setFavouritesOnly}
          />
        }
        keyExtractor={(item) => item.id.toString()}
        extraData={extraData}
        onScrollBeginDrag={handleScrollBeginDrag}
        ListEmptyComponent={
          isLoading ? (
            // SkeletonList hides its own subtree on both platforms — no
            // wrapper needed (see client/components/SkeletonLoader.tsx's
            // SkeletonLoadingRegion).
            <SkeletonList count={5} />
          ) : favouritesOnly ? (
            <FavouritesEmptyState />
          ) : (
            <HistoryEmptyState onScan={handleScanPress} />
          )
        }
        ListFooterComponent={isFetchingNextPage ? <LoadingFooter /> : undefined}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={handleRefresh}
            tintColor={theme.link}
          />
        }
        ItemSeparatorComponent={ItemSeparator}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.5}
        accessibilityLabel="Full scan history list"
        accessibilityRole="list"
      />
      <UpgradeModal
        visible={upgradeModalVisible}
        onClose={() => setUpgradeModalVisible(false)}
      />
      <GroceryListPickerModal
        visible={groceryPickerVisible}
        onClose={() => setGroceryPickerVisible(false)}
        itemName={groceryItemName}
      />
    </>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: Spacing.lg,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  itemCard: {
    padding: Spacing.md,
  },
  itemContent: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.md,
  },
  itemMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.md,
  },
  quickLogButton: {
    alignSelf: "center",
    width: 36,
    height: 36,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  filterRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  dayHeading: {
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  dayHeadingText: {
    fontFamily: FontFamily.semiBold,
  },
  expandButton: {
    alignSelf: "center",
    minWidth: 28,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  itemImage: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.xs,
    alignSelf: "center",
  },
  itemPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.xs,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "center",
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontFamily: FontFamily.semiBold,
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  itemCaloriesValue: {
    fontFamily: FontFamily.semiBold,
  },
  macroRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  errorScreen: {
    flex: 1,
    paddingHorizontal: Spacing.lg,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
  },
  emptyContainer: {
    alignItems: "center",
    padding: Spacing["2xl"],
  },
  emptyImage: {
    width: 180,
    height: 180,
    marginBottom: Spacing["2xl"],
  },
  emptyTitle: {
    marginBottom: Spacing.sm,
    textAlign: "center",
  },
  emptyText: {
    textAlign: "center",
    maxWidth: 280,
  },
  loadingFooter: {
    paddingVertical: Spacing.lg,
    alignItems: "center",
  },
});
