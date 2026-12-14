import React, { useCallback } from "react";
import {
  FlatList,
  StyleSheet,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useNavigation } from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { FallbackImage } from "@/components/FallbackImage";
import { CarouselSkeleton } from "./CarouselSkeleton";
import { CarouselError } from "./CarouselError";
import {
  HORIZONTAL_CAROUSEL_LIST_PROPS,
  carouselStyles,
} from "./carousel-list";
import { useTheme } from "@/hooks/useTheme";
import { useCuratedRecipes } from "@/hooks/useCuratedRecipes";
import { useContentWidth } from "@/hooks/useContentWidth";
import { curatedCardWidth } from "@/navigation/content-width-utils";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { resolveImageUrl } from "@/lib/query-client";
import type { CommunityRecipe } from "@shared/schema";
import type { HomeScreenNavigationProp } from "@/types/navigation";

const CURATED_IMAGE_HEIGHT = 120;

export const CuratedRecipeCarousel = React.memo(
  function CuratedRecipeCarousel() {
    const { theme, isDark } = useTheme();
    const cardWidth = curatedCardWidth(useContentWidth());
    const snapInterval = cardWidth + Spacing.md;
    const navigation = useNavigation<HomeScreenNavigationProp>();
    const { data, isLoading, isError, refetch } = useCuratedRecipes();

    const recipes = data?.recipes ?? [];

    const handlePress = useCallback(
      (recipe: CommunityRecipe) => {
        navigation.navigate("FeaturedRecipeDetail", {
          recipeId: recipe.id,
          recipeType: "community",
        });
      },
      [navigation],
    );

    const renderItem = useCallback(
      ({ item }: ListRenderItemInfo<CommunityRecipe>) => {
        const rawImage =
          (item.canonicalImages as string[] | null)?.[0] ?? item.imageUrl;
        const imageUri = resolveImageUrl(rawImage);

        return (
          <PressableScale
            onPress={() => handlePress(item)}
            scaleTo={0.97}
            style={[styles.cardWrapper, { width: cardWidth }]}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}. Curated recipe. Double tap to view.`}
            accessibilityHint="Opens recipe details"
          >
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surface, shadowColor: theme.text },
                isDark && { borderWidth: 1, borderColor: theme.border },
              ]}
            >
              {/* Hero image */}
              <FallbackImage
                source={{ uri: imageUri }}
                style={styles.image}
                fallbackStyle={{
                  backgroundColor: withOpacity(theme.link, 0.12),
                }}
                fallbackIcon="book-open"
                fallbackIconSize={36}
                fallbackIconColor={withOpacity(theme.link, 0.5)}
                resizeMode="cover"
                accessible={false}
              />

              {/* Content */}
              <View style={styles.content}>
                <ThemedText
                  type="body"
                  style={[styles.title, { color: theme.text }]}
                  numberOfLines={2}
                >
                  {item.title}
                </ThemedText>
              </View>
            </View>
          </PressableScale>
        );
      },
      [handlePress, theme, isDark, cardWidth],
    );

    const keyExtractor = useCallback(
      (item: CommunityRecipe) => String(item.id),
      [],
    );

    const getItemLayout = useCallback(
      (_: unknown, index: number) => ({
        length: snapInterval,
        offset: snapInterval * index,
        index,
      }),
      [snapInterval],
    );

    if (isLoading) {
      return (
        <View style={styles.container}>
          <ThemedText
            type="body"
            style={[styles.header, { color: theme.text }]}
          >
            Curated Recipes
          </ThemedText>
          <CarouselSkeleton />
        </View>
      );
    }

    // Distinguish a failed fetch (recoverable, show retry) from a genuinely
    // empty list (render nothing).
    if (isError && recipes.length === 0) {
      return (
        <View style={styles.container}>
          <ThemedText
            type="body"
            style={[styles.header, { color: theme.text }]}
          >
            Curated Recipes
          </ThemedText>
          <CarouselError
            label="curated recipes"
            onRetry={() => void refetch()}
          />
        </View>
      );
    }

    if (recipes.length === 0) {
      return null;
    }

    return (
      <View style={styles.container} accessibilityRole="list">
        <ThemedText type="body" style={[styles.header, { color: theme.text }]}>
          Curated Recipes
        </ThemedText>
        <FlatList
          data={recipes}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          {...HORIZONTAL_CAROUSEL_LIST_PROPS}
          snapToInterval={snapInterval}
          contentContainerStyle={styles.listContent}
          getItemLayout={getItemLayout}
        />
      </View>
    );
  },
);

const styles = StyleSheet.create({
  ...carouselStyles,
  cardWrapper: {
    marginRight: Spacing.md,
  },
  card: {
    borderRadius: BorderRadius.card,
    overflow: "hidden",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  image: {
    width: "100%",
    height: CURATED_IMAGE_HEIGHT,
  },
  content: {
    padding: Spacing.md,
  },
  title: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
  },
});
