import React, { useCallback } from "react";
import {
  FlatList,
  StyleSheet,
  View,
  Pressable,
  useWindowDimensions,
  type ListRenderItemInfo,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import {
  CarouselRecipeCard,
  useCarouselCardWidth,
} from "@/components/home/CarouselRecipeCard";
import { CarouselSkeleton } from "@/components/home/CarouselSkeleton";
import { CarouselError } from "@/components/home/CarouselError";
import { stackCardRow } from "@/components/kit/display-utils";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, FontFamily } from "@/constants/theme";
import { toCarouselCard } from "./recipe-discovery-utils";
import type { SearchableRecipe } from "@shared/types/recipe-search";

interface PresetRecipeRowProps {
  title: string;
  recipes: SearchableRecipe[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onOpenRecipe: (recipe: SearchableRecipe) => void;
  onSeeAll?: () => void;
  /** A tap adds the recipe to the plan instead of opening it. */
  adds?: boolean;
  /** The recipe being added now. */
  addingId?: string | null;
}

export function PresetRecipeRow({
  title,
  recipes,
  isLoading,
  isError,
  onRetry,
  onOpenRecipe,
  onSeeAll,
  adds,
  addingId,
}: PresetRecipeRowProps) {
  const snapInterval = useCarouselCardWidth() + Spacing.md;
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<SearchableRecipe>) => (
      <CarouselRecipeCard
        card={toCarouselCard(item)}
        showActions={false}
        adds={adds}
        adding={addingId === item.id}
        onPress={() => onOpenRecipe(item)}
      />
    ),
    [onOpenRecipe, adds, addingId],
  );

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Header title={title} />
        <CarouselSkeleton />
      </View>
    );
  }
  if (isError && recipes.length === 0) {
    return (
      <View style={styles.container}>
        <Header title={title} />
        <CarouselError label={title.toLowerCase()} onRetry={onRetry} />
      </View>
    );
  }
  if (recipes.length === 0) return null; // row hides gracefully (e.g. empty pantry)

  return (
    <View style={styles.container} accessibilityRole="list">
      <Header title={title} onSeeAll={onSeeAll} />
      <FlatList
        data={recipes}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={snapInterval}
        decelerationRate="fast"
        contentContainerStyle={styles.listContent}
        getItemLayout={(_, index) => ({
          length: snapInterval,
          offset: snapInterval * index,
          index,
        })}
        windowSize={5}
        // Clipping detaches off-screen cards from the native tree, so VoiceOver
        // (and TalkBack) can't move past the second card. Explicit false:
        // FlatList's default clips on Android.
        removeClippedSubviews={false}
      />
    </View>
  );
}

function Header({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
  const { theme } = useTheme();
  // Side by side, a large heading pushes See all off the screen.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View
      testID="preset-row-header"
      style={[styles.headerRow, stacked && styles.headerRowStacked]}
    >
      <ThemedText type="body" style={[styles.header, { color: theme.text }]}>
        {title}
      </ThemedText>
      {onSeeAll ? (
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={`See all ${title}`}
          style={styles.seeAll}
        >
          <ThemedText
            type="caption"
            style={{ color: theme.link, fontFamily: FontFamily.semiBold }}
          >
            See all
          </ThemedText>
          <Feather
            name="chevron-right"
            size={14}
            color={theme.link}
            accessible={false}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: Spacing.lg },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    // Side by side, same height with or without the 44pt See all button (no
    // layout jump).
    minHeight: 44,
  },
  headerRowStacked: { flexDirection: "column", alignItems: "flex-start" },
  header: { fontFamily: FontFamily.semiBold, fontSize: 17 },
  // 44pt box, not hitSlop (clipped to the header row on Android).
  seeAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
  },
  listContent: { paddingHorizontal: Spacing.lg },
});
