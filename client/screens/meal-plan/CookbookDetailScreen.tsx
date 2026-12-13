import React, { useCallback, useRef } from "react";
import { StyleSheet, View, Pressable, FlatList, Alert } from "react-native";
import { useHeaderHeight } from "@react-navigation/elements";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { RecipeAllergenLabel } from "@/components/RecipeAllergenLabel";
import { toRecipeAllergenA11ySuffix } from "@/components/recipe-allergen-label-utils";
import { SwipeableRow } from "@/components/SwipeableRow";
import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { FallbackImage } from "@/components/FallbackImage";
import { resolveImageUrl } from "@/lib/query-client";
import { EmptyState } from "@/components/EmptyState";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { listEntrance } from "@/constants/animations";
import { useToast } from "@/context/ToastContext";
import {
  useCookbookDetail,
  useDeleteCookbook,
  useRemoveRecipeFromCookbook,
} from "@/hooks/useCookbooks";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
  LINK_TEXT_TINT_OPACITY,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { CookbookDetailScreenNavigationProp } from "@/types/navigation";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { ResolvedCookbookRecipe } from "@shared/schema";

export default function CookbookDetailScreen() {
  const navigation = useNavigation<CookbookDetailScreenNavigationProp>();
  const route = useRoute<RouteProp<MealPlanStackParamList, "CookbookDetail">>();
  const { cookbookId } = route.params;
  const headerHeight = useHeaderHeight();
  const tabBarHeight = useBottomTabBarHeight();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const toast = useToast();
  const {
    data: cookbook,
    isLoading,
    isError,
    refetch,
  } = useCookbookDetail(cookbookId);
  const { mutate: deleteCookbook } = useDeleteCookbook();
  const { mutate: removeRecipe } = useRemoveRecipeFromCookbook();
  const isRemovingRef = useRef(false);

  const handleRemoveRecipe = useCallback(
    (recipe: ResolvedCookbookRecipe) => {
      if (isRemovingRef.current) return;
      isRemovingRef.current = true;

      removeRecipe(
        {
          cookbookId,
          recipeId: recipe.recipeId,
          recipeType: recipe.recipeType,
        },
        {
          onError: () =>
            toast.error("Couldn't remove the recipe. Please try again."),
          onSettled: () => {
            isRemovingRef.current = false;
          },
        },
      );
    },
    [cookbookId, removeRecipe, toast],
  );

  const handleRecipePress = useCallback(
    (recipe: ResolvedCookbookRecipe) => {
      haptics.selection();
      navigation.navigate("FeaturedRecipeDetail", {
        recipeId: recipe.recipeId,
        recipeType: recipe.recipeType === "mealPlan" ? "mealPlan" : "community",
      });
    },
    [haptics, navigation],
  );

  const handleAddRecipes = useCallback(() => {
    haptics.selection();
    navigation.navigate("RecipeBrowser", {});
  }, [haptics, navigation]);

  const handleEdit = useCallback(() => {
    navigation.navigate("CookbookCreate", { cookbookId });
  }, [navigation, cookbookId]);

  const handleDelete = useCallback(() => {
    if (!cookbook) return;
    Alert.alert(
      "Delete Cookbook",
      `Are you sure you want to delete "${cookbook.name}"? Recipes won't be deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            haptics.impact();
            deleteCookbook(cookbookId, {
              onSuccess: () => navigation.goBack(),
              onError: () =>
                toast.error("Couldn't delete the cookbook. Please try again."),
            });
          },
        },
      ],
    );
  }, [cookbook, haptics, deleteCookbook, cookbookId, navigation, toast]);

  const handleOverflowMenu = useCallback(() => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert("Cookbook Options", undefined, [
      { text: "Edit", onPress: handleEdit },
      { text: "Delete", style: "destructive", onPress: handleDelete },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [haptics, handleEdit, handleDelete]);

  const handleConfirmRemove = useCallback(
    (recipe: ResolvedCookbookRecipe) => {
      Alert.alert(
        "Remove Recipe",
        `Remove "${recipe.title}" from this cookbook?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: () => handleRemoveRecipe(recipe),
          },
        ],
      );
    },
    [handleRemoveRecipe],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ResolvedCookbookRecipe; index: number }) => {
      // The card Pressable is accessible by default, which collapses its
      // whole subtree into a single VoiceOver/TalkBack focus stop — the
      // nested RecipeAllergenLabel's own container label is never reached.
      // Fold the recipe's derived allergens into the card's own label so the
      // safety-critical allergen info still reaches screen-reader users (same
      // pattern as RecipeBrowserScreen's UnifiedRecipeCard); the visible
      // chips (RecipeAllergenLabel below) remain for sighted users.
      const allergenA11ySuffix = toRecipeAllergenA11ySuffix(item.allergens);
      return (
        <Animated.View entering={listEntrance(index, reducedMotion)}>
          <SwipeableRow
            rightAction={{
              icon: "x",
              label: "Remove",
              backgroundColor: theme.errorSolid,
              onAction: () => handleConfirmRemove(item),
            }}
          >
            <Pressable
              onPress={() => handleRecipePress(item)}
              style={({ pressed }) => [
                styles.recipeCard,
                { backgroundColor: withOpacity(theme.text, 0.04) },
                pressed && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}${item.recipeType === "community" ? ", community recipe" : ""}${allergenA11ySuffix}`}
              accessibilityHint="Opens the recipe"
            >
              <FallbackImage
                source={{ uri: resolveImageUrl(item.imageUrl) ?? undefined }}
                style={styles.recipeImage}
                fallbackStyle={{
                  ...styles.recipePlaceholder,
                  backgroundColor: withOpacity(theme.text, 0.08),
                }}
                fallbackIcon="image"
                fallbackIconSize={20}
                fallbackIconColor={withOpacity(theme.text, 0.3)}
                accessibilityIgnoresInvertColors
              />
              <View style={styles.recipeContent}>
                <ThemedText style={styles.recipeTitle} numberOfLines={2}>
                  {item.title}
                </ThemedText>
                <RecipeAllergenLabel allergens={item.allergens} />
                <View style={styles.recipeMeta}>
                  <View
                    style={[
                      styles.typeBadge,
                      {
                        backgroundColor: withOpacity(
                          item.recipeType === "community"
                            ? theme.link
                            : theme.success,
                          0.12,
                        ),
                      },
                    ]}
                  >
                    <ThemedText
                      style={[
                        styles.typeBadgeText,
                        {
                          color:
                            item.recipeType === "community"
                              ? theme.link
                              : theme.success,
                        },
                      ]}
                    >
                      {item.recipeType === "community"
                        ? "Community"
                        : "Personal"}
                    </ThemedText>
                  </View>
                  {item.difficulty && (
                    <ThemedText
                      style={[
                        styles.recipeMetaText,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {item.difficulty}
                    </ThemedText>
                  )}
                </View>
              </View>
              <Pressable
                style={({ pressed }) => [
                  styles.removeButton,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => handleConfirmRemove(item)}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.title}`}
              >
                <Feather name="trash-2" size={16} color={theme.textSecondary} />
              </Pressable>
            </Pressable>
          </SwipeableRow>
        </Animated.View>
      );
    },
    [theme, handleRecipePress, handleConfirmRemove, reducedMotion],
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
      >
        <SkeletonProvider>
          <View style={styles.skeletons}>
            {[1, 2, 3].map((i) => (
              <SkeletonBox
                key={i}
                width="100%"
                height={80}
                borderRadius={12}
                style={{ marginBottom: Spacing.md }}
              />
            ))}
          </View>
        </SkeletonProvider>
      </View>
    );
  }

  // An empty cookbook already offers "Add Recipes" through its EmptyState; a
  // second copy in the header right above it read as two controls (visual QA
  // sweep #27). The error state keeps the header button: its EmptyState only
  // offers "Try Again".
  const showHeaderAddButton = (cookbook?.recipes?.length ?? 0) > 0 || isError;

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <FlatList
        {...FLATLIST_DEFAULTS}
        data={cookbook?.recipes || []}
        keyExtractor={(item) => `${item.recipeId}-${item.recipeType}`}
        renderItem={renderItem}
        contentContainerStyle={{
          paddingTop: headerHeight + Spacing.md,
          paddingHorizontal: Spacing.lg,
          paddingBottom: tabBarHeight + Spacing.xl,
        }}
        ListHeaderComponent={
          <View style={styles.header}>
            {cookbook?.coverImageUrl ? (
              <FallbackImage
                source={{
                  uri: resolveImageUrl(cookbook.coverImageUrl) ?? undefined,
                }}
                style={styles.coverImage}
                contentFit="cover"
                accessibilityIgnoresInvertColors
              />
            ) : null}
            {cookbook?.name ? (
              <ThemedText
                type="h2"
                accessibilityRole="header"
                style={styles.cookbookTitle}
              >
                {cookbook.name}
              </ThemedText>
            ) : null}
            {cookbook?.description ? (
              <ThemedText
                style={[styles.description, { color: theme.textSecondary }]}
              >
                {cookbook.description}
              </ThemedText>
            ) : null}
            <View style={styles.headerActions}>
              {showHeaderAddButton ? (
                <PressableScale
                  onPress={handleAddRecipes}
                  style={[
                    styles.addRecipesButton,
                    {
                      backgroundColor: withOpacity(
                        theme.link,
                        LINK_TEXT_TINT_OPACITY,
                      ),
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Add recipes"
                >
                  <Feather name="plus" size={14} color={theme.link} />
                  <ThemedText
                    style={[styles.addRecipesText, { color: theme.link }]}
                  >
                    Add Recipes
                  </ThemedText>
                </PressableScale>
              ) : null}
              <Pressable
                onPress={handleOverflowMenu}
                style={({ pressed }) => [
                  styles.overflowButton,
                  { backgroundColor: withOpacity(theme.text, 0.06) },
                  pressed && { opacity: 0.7 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Cookbook options"
              >
                <Feather name="more-horizontal" size={18} color={theme.text} />
              </Pressable>
            </View>
          </View>
        }
        ListEmptyComponent={
          isError ? (
            <EmptyState
              variant="temporary"
              icon="alert-circle"
              title="Couldn't load this cookbook"
              description="Something went wrong loading the recipes. Tap below to try again."
              actionLabel="Try Again"
              onAction={() => {
                void refetch();
              }}
            />
          ) : (
            <EmptyState
              variant="firstTime"
              icon="book-open"
              title="This cookbook is empty"
              description="Browse recipes and save your favourites here."
              actionLabel="Add Recipes"
              onAction={handleAddRecipes}
            />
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
  header: {
    marginBottom: Spacing.lg,
  },
  coverImage: {
    width: "100%",
    height: 160,
    borderRadius: BorderRadius.card,
    marginBottom: Spacing.md,
  },
  cookbookTitle: {
    marginBottom: Spacing.xs,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: Spacing.sm,
  },
  addRecipesButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
  },
  addRecipesText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  // 44pt box, not hitSlop: the row is tappable itself, so a slop would bleed
  // into the row's own press area (and Android clips it to the parent).
  removeButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  overflowButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  recipeCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    marginBottom: Spacing.md,
  },
  recipeImage: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.xs,
    marginRight: Spacing.md,
  },
  recipePlaceholder: {
    alignItems: "center",
    justifyContent: "center",
  },
  recipeContent: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  recipeTitle: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
    marginBottom: 4,
  },
  recipeMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  typeBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  typeBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  recipeMetaText: {
    fontSize: 12,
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
  browseButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.full,
  },
  browseButtonText: {
    color: "#FFFFFF", // hardcoded — always white text on colored button
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
});
