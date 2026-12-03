import React, { useCallback, useEffect } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  View,
  FlatList,
  RefreshControl,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeInDown } from "react-native-reanimated";
import {
  useFocusEffect,
  useNavigation,
  type CompositeNavigationProp,
} from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { EmptyState } from "@/components/EmptyState";
import { SavedItemCard } from "@/components/SavedItemCard";
import { SwipeableRow } from "@/components/SwipeableRow";
import { SkeletonBox, SkeletonList } from "@/components/SkeletonLoader";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import {
  useSavedItems,
  useSavedItemCount,
  useDeleteSavedItem,
} from "@/hooks/useSavedItems";
import { clearAllGeneratedRecipesUnread } from "@/hooks/useGeneratedRecipeNotices";
import { usePremiumContext } from "@/context/PremiumContext";
import { Spacing, BorderRadius, withOpacity } from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { SavedItem } from "@shared/schema";

const ITEM_SEPARATOR_HEIGHT = Spacing.md;

/** Cap staggered animation index to avoid slow entrance on long lists */
const MAX_ANIMATED_INDEX = 10;

function SavedItemsSkeleton() {
  React.useEffect(() => {
    AccessibilityInfo.announceForAccessibility("Loading");
  }, []);

  return (
    <View accessibilityElementsHidden>
      <SkeletonList
        count={4}
        renderItem={(i) => (
          <View
            key={i}
            style={{
              padding: Spacing.lg,
              gap: Spacing.sm,
              opacity: 1 - i * 0.1,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: Spacing.md,
              }}
            >
              <SkeletonBox
                width={32}
                height={32}
                borderRadius={BorderRadius.md}
              />
              <View style={{ flex: 1, gap: Spacing.xs }}>
                <SkeletonBox width="70%" height={16} />
                <SkeletonBox width="40%" height={14} />
              </View>
            </View>
            <SkeletonBox width="90%" height={14} />
            <SkeletonBox width="60%" height={14} />
            <View
              style={{
                flexDirection: "row",
                gap: Spacing.sm,
                marginTop: Spacing.xs,
              }}
            >
              <SkeletonBox
                width={70}
                height={24}
                borderRadius={BorderRadius.xs}
              />
              <SkeletonBox
                width={60}
                height={24}
                borderRadius={BorderRadius.xs}
              />
            </View>
          </View>
        )}
      />
    </View>
  );
}

export default function SavedItemsScreen() {
  const bottomBudget = useBottomBudget();
  const headerHeight = useHeaderContentInset();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const { isPremium, isPremiumResolved, features } = usePremiumContext();
  // The free cap and its upgrade banner apply only to a user known to be
  // free — never while the premium status is unknown (audit M-crel-6).
  const isKnownFree = isPremiumResolved && !isPremium;

  const { confirm, ConfirmationModal, behindContentA11yProps, isOpen } =
    useConfirmationModal();
  const navigation =
    useNavigation<
      CompositeNavigationProp<
        NativeStackNavigationProp<ProfileStackParamList, "SavedItems">,
        NativeStackNavigationProp<RootStackParamList>
      >
    >();
  const { mutate: deleteItem } = useDeleteSavedItem();
  const queryClient = useQueryClient();

  // A recipe generated in the background lands here. Opening this list is
  // seeing every new one (the Profile dot goes), and the refetch picks up a
  // recipe whose reply was lost on the wire after the server had saved it.
  useFocusEffect(
    useCallback(() => {
      clearAllGeneratedRecipesUnread(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["/api/saved-items"] });
    }, [queryClient]),
  );

  // The navigator renders the header as a sibling `behindContentA11yProps`
  // can't reach — hide its default back button while the sheet is presented
  // so TalkBack/VoiceOver can't swipe past the sheet to it. See
  // todos/archive/P2-2026-09-05-confirmation-sheet-lacks-android-talkback-focus-trap.md.
  useEffect(() => {
    navigation.setOptions({ headerBackVisible: !isOpen });
  }, [isOpen, navigation]);

  const {
    data: savedItems,
    isLoading,
    isError: savedItemsError,
    refetch,
    isRefetching,
  } = useSavedItems();
  const { data: countData, isError: countError } = useSavedItemCount();

  // A failed count fetch must not render a confident "0" — surface it as unknown.
  const itemCount = countData?.count ?? 0;
  const itemCountLabel =
    countError && countData === undefined ? "—" : itemCount;
  const limit = isKnownFree ? features.maxSavedItems : null;

  const handleSwipeDelete = useCallback(
    (item: SavedItem) => {
      confirm({
        title: "Delete Item",
        message: `Delete "${item.title}"?`,
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: () => deleteItem(item.id),
      });
    },
    [confirm, deleteItem],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: SavedItem; index: number }) => {
      // A row linked to a real recipe (catalog or chat Save) opens it; a
      // snapshot item (suggestion) has nothing to open.
      const recipeId = item.recipeId;
      const openRecipe =
        recipeId != null
          ? () =>
              navigation.navigate("FeaturedRecipeDetail", {
                recipeId,
                recipeType:
                  item.recipeType === "mealPlan" ? "mealPlan" : "community",
              })
          : undefined;
      return (
        <Animated.View
          entering={
            reducedMotion
              ? undefined
              : FadeInDown.delay(
                  Math.min(index, MAX_ANIMATED_INDEX) * 50,
                ).duration(300)
          }
        >
          <SwipeableRow
            rightAction={{
              icon: "trash-2",
              label: "Delete",
              backgroundColor: theme.errorSolid,
              onAction: () => handleSwipeDelete(item),
            }}
          >
            <SavedItemCard item={item} onPress={openRecipe} />
          </SwipeableRow>
        </Animated.View>
      );
    },
    [reducedMotion, theme, handleSwipeDelete, navigation],
  );

  const renderSeparator = useCallback(
    () => <View style={{ height: ITEM_SEPARATOR_HEIGHT }} />,
    [],
  );

  const renderEmpty = () =>
    savedItemsError ? (
      <EmptyState
        variant="temporary"
        icon="alert-circle"
        title="Couldn't load your library"
        description="Something went wrong loading your saved items. Pull down to refresh or tap below to try again."
        actionLabel="Try Again"
        onAction={() => {
          void refetch();
        }}
      />
    ) : (
      <EmptyState
        variant="firstTime"
        icon="bookmark"
        title="No Saved Items"
        description="Save recipes and activities from your scan history to access them here."
      />
    );

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <ThemedText type="h3">Saved Items</ThemedText>
        {limit !== null ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {itemCountLabel} / {limit} items
          </ThemedText>
        ) : (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {itemCountLabel} items
          </ThemedText>
        )}
      </View>
      {isKnownFree && itemCount >= features.maxSavedItems ? (
        <View
          style={[
            styles.limitBanner,
            { backgroundColor: withOpacity(theme.warning, 0.12) },
          ]}
        >
          <Feather name="alert-circle" size={16} color={theme.warning} />
          <ThemedText
            type="small"
            style={{ color: theme.badgeWarningText, flex: 1 }}
          >
            You&apos;ve reached the free limit. Upgrade to Premium for unlimited
            saves.
          </ThemedText>
        </View>
      ) : null}
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <FlatList
        data={savedItems}
        renderItem={renderItem}
        keyExtractor={(item) => item.id.toString()}
        ItemSeparatorComponent={renderSeparator}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={isLoading ? <SavedItemsSkeleton /> : renderEmpty()}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: headerHeight + Spacing.lg,
            paddingBottom: bottomBudget + Spacing.xl,
          },
          !savedItems?.length && styles.emptyListContent,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => refetch().then(() => haptics.impact())}
            tintColor={theme.link}
            progressViewOffset={headerHeight}
          />
        }
        showsVerticalScrollIndicator={false}
        {...FLATLIST_DEFAULTS}
        {...behindContentA11yProps}
      />
      <ConfirmationModal />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
  },
  emptyListContent: {
    flex: 1,
  },
  header: {
    marginBottom: Spacing.lg,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  limitBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Spacing.sm,
    marginTop: Spacing.md,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: Spacing["2xl"],
  },
  emptyTitle: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  emptyText: {
    textAlign: "center",
  },
});
