import React, { useCallback, useLayoutEffect } from "react";
import { StyleSheet, View, Pressable, FlatList, Alert } from "react-native";
import { useHeaderHeight } from "@react-navigation/elements";
import { useSafeTabBarHeight } from "@/hooks/useSafeTabBarHeight";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import {
  COVER_CLOTH,
  COVER_INK,
} from "@/components/cookbook/cookbook-cover-utils";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { listEntrance } from "@/constants/animations";
import { useToast } from "@/context/ToastContext";
import { useCookbooks, useDeleteCookbook } from "@/hooks/useCookbooks";
import { resolveImageUrl } from "@/lib/query-client";
import { useFavouriteRecipeIds } from "@/hooks/useFavouriteRecipes";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { CookbookListScreenNavigationProp } from "@/types/navigation";
import type { CookbookWithCount } from "@shared/schema";

export default function CookbookListScreen() {
  const navigation = useNavigation<CookbookListScreenNavigationProp>();
  const headerHeight = useHeaderHeight();
  const tabBarHeight = useSafeTabBarHeight();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const toast = useToast();
  const { data: cookbooks, isLoading, isError, refetch } = useCookbooks();
  const { mutate: deleteCookbook } = useDeleteCookbook();
  const { data: favouriteIds } = useFavouriteRecipeIds();
  const favouriteCount = favouriteIds?.ids.length ?? 0;

  // Refetch cookbook list (including recipe counts) when screen comes into focus,
  // since recipes may have been added from other screens in the stack
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  // Add "+" button in header instead of a FAB (avoids collision with Scan FAB)
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable
          onPress={() => {
            haptics.impact();
            navigation.navigate("CookbookCreate");
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Create new cookbook"
          style={({ pressed }) => [
            { marginRight: Spacing.md },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Feather name="plus" size={24} color={theme.link} />
        </Pressable>
      ),
    });
  }, [navigation, haptics, theme.link]);

  const handleDelete = useCallback(
    (id: number, name: string) => {
      Alert.alert(
        "Delete Cookbook",
        `Are you sure you want to delete "${name}"? Recipes won't be deleted.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => {
              haptics.impact();
              deleteCookbook(id, {
                onError: () =>
                  toast.error(
                    "Couldn't delete the cookbook. Please try again.",
                  ),
              });
            },
          },
        ],
      );
    },
    [haptics, toast, deleteCookbook],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: CookbookWithCount; index: number }) => {
      // Disk-backed dev storage returns a RELATIVE path
      // (`/api/cookbook-covers/…`) that no image loader can fetch — R2 returns
      // an absolute CDN URL. `resolveImageUrl` normalizes both.
      const coverUri = resolveImageUrl(item.coverImageUrl);
      return (
        <Animated.View entering={listEntrance(index, reducedMotion)}>
          <Pressable
            onPress={() => {
              haptics.selection();
              navigation.navigate("CookbookDetail", { cookbookId: item.id });
            }}
            style={({ pressed }) => [
              styles.listItem,
              { backgroundColor: withOpacity(theme.text, 0.04) },
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${item.recipeCount} recipes`}
          >
            {/* Cover thumbnail at the same 3:4 book proportion the create screen
            uses. Without a photo it is the same terracotta cloth the create
            screen's cover plate shows, so a book looks the same in the list
            as it did while you were making it, and rows stay aligned. */}
            {coverUri ? (
              <Image
                source={{ uri: coverUri }}
                style={styles.cover}
                contentFit="cover"
                accessible={false}
              />
            ) : (
              <View
                style={[
                  styles.cover,
                  styles.coverEmpty,
                  { backgroundColor: COVER_CLOTH },
                ]}
              >
                <Feather
                  name="book"
                  size={14}
                  color={withOpacity(COVER_INK, 0.85)}
                  accessible={false}
                />
              </View>
            )}
            <View style={styles.listItemContent}>
              <ThemedText style={styles.listItemTitle} numberOfLines={1}>
                {item.name}
              </ThemedText>
              <ThemedText
                style={[styles.listItemMeta, { color: theme.textSecondary }]}
              >
                {item.recipeCount}{" "}
                {item.recipeCount === 1 ? "recipe" : "recipes"}
                {item.description ? ` · ${item.description}` : ""}
              </ThemedText>
            </View>
            <View style={styles.listItemActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.deleteButton,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => handleDelete(item.id, item.name)}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${item.name}`}
              >
                <Feather name="trash-2" size={16} color={theme.textSecondary} />
              </Pressable>
              <Feather
                name="chevron-right"
                size={18}
                color={theme.textSecondary}
              />
            </View>
          </Pressable>
        </Animated.View>
      );
    },
    [theme, haptics, navigation, handleDelete, reducedMotion],
  );

  if (isLoading) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: headerHeight + Spacing.lg,
            backgroundColor: theme.backgroundRoot,
          },
        ]}
        accessibilityViewIsModal
      >
        <SkeletonProvider>
          <View style={styles.skeletons}>
            {[1, 2, 3].map((i) => (
              <SkeletonBox
                key={i}
                width="100%"
                height={64}
                borderRadius={12}
                style={{ marginBottom: Spacing.md }}
              />
            ))}
          </View>
        </SkeletonProvider>
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
      accessibilityViewIsModal
    >
      <FlatList
        {...FLATLIST_DEFAULTS}
        data={cookbooks || []}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={{
          paddingTop: headerHeight + Spacing.md,
          paddingHorizontal: Spacing.lg,
          paddingBottom: tabBarHeight + Spacing.xl,
        }}
        ListHeaderComponent={
          <Pressable
            onPress={() => {
              haptics.selection();
              navigation.navigate("FavouriteRecipes");
            }}
            style={({ pressed }) => [
              styles.listItem,
              { backgroundColor: withOpacity(theme.error, 0.06) },
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Favourites, ${favouriteCount} recipes`}
          >
            <View style={styles.listItemContent}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: Spacing.sm,
                }}
              >
                <Ionicons name="heart" size={16} color={theme.error} />
                <ThemedText style={styles.listItemTitle}>Favourites</ThemedText>
              </View>
              <ThemedText
                style={[styles.listItemMeta, { color: theme.textSecondary }]}
              >
                {favouriteCount} {favouriteCount === 1 ? "recipe" : "recipes"}
              </ThemedText>
            </View>
            <View style={styles.listItemActions}>
              <Feather
                name="chevron-right"
                size={18}
                color={theme.textSecondary}
              />
            </View>
          </Pressable>
        }
        ListEmptyComponent={
          isError ? (
            <View style={styles.emptyState}>
              <Feather
                name="alert-circle"
                size={48}
                color={withOpacity(theme.text, 0.2)}
              />
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                Couldn&apos;t load your cookbooks
              </ThemedText>
              <ThemedText
                style={[styles.emptySubtitle, { color: theme.textSecondary }]}
              >
                Something went wrong. Check your connection and try again.
              </ThemedText>
              <PressableScale
                onPress={() => {
                  haptics.impact();
                  void refetch();
                }}
                style={[styles.createButton, { backgroundColor: theme.text }]}
                accessibilityRole="button"
                accessibilityLabel="Retry loading cookbooks"
              >
                <Feather
                  name="refresh-cw"
                  size={16}
                  color={theme.backgroundRoot}
                />
                <ThemedText
                  style={[
                    styles.createButtonText,
                    { color: theme.backgroundRoot },
                  ]}
                >
                  Try Again
                </ThemedText>
              </PressableScale>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Feather
                name="book"
                size={48}
                color={withOpacity(theme.text, 0.2)}
              />
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                No Cookbooks
              </ThemedText>
              <ThemedText
                style={[styles.emptySubtitle, { color: theme.textSecondary }]}
              >
                Create a cookbook to organize your favorite recipes.
              </ThemedText>
              <PressableScale
                onPress={() => {
                  haptics.impact();
                  navigation.navigate("CookbookCreate");
                }}
                style={[styles.createButton, { backgroundColor: theme.text }]}
                accessibilityRole="button"
                accessibilityLabel="Create cookbook"
              >
                <Feather name="plus" size={16} color={theme.backgroundRoot} />
                <ThemedText
                  style={[
                    styles.createButtonText,
                    { color: theme.backgroundRoot },
                  ]}
                >
                  Create Cookbook
                </ThemedText>
              </PressableScale>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  skeletons: {
    padding: Spacing.lg,
  },
  listItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: Spacing.lg,
    borderRadius: BorderRadius.card,
    marginBottom: Spacing.md,
    gap: Spacing.md,
  },
  cover: {
    // 3:4 — the same book proportion the create screen's cover plate uses.
    width: 42,
    height: 56,
    borderRadius: 6,
  },
  coverEmpty: {
    alignItems: "center",
    justifyContent: "center",
  },
  listItemContent: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  listItemTitle: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
    marginBottom: 2,
  },
  listItemMeta: {
    fontSize: 13,
  },
  // 44pt box, not hitSlop: the row is tappable itself, so a slop would bleed
  // into the row's own press area (and Android clips it to the parent).
  deleteButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  listItemActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing["3xl"],
    paddingHorizontal: Spacing.xl,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: FontFamily.semiBold,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  emptySubtitle: {
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: Spacing.xl,
  },
  createButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.full,
  },
  createButtonText: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
});
