import React, { useCallback } from "react";
import { View, FlatList, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { Feather, Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { resolveImageUrl } from "@/lib/query-client";
import { SelectableTile } from "@/components/SelectableTile";
import { useTheme } from "@/hooks/useTheme";
import {
  AbsoluteFill,
  BorderRadius,
  CameraColors,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { RecipeCandidate } from "@shared/types/taste-picks";

interface TastePicksGridProps {
  candidates: RecipeCandidate[];
  selectedIds: Set<number>;
  onToggle: (recipeId: number) => void;
  onEndReached?: () => void;
}

const RecipeCard = React.memo(function RecipeCard({
  item,
  selected,
  onToggle,
}: {
  item: RecipeCandidate;
  selected: boolean;
  onToggle: (id: number) => void;
}) {
  const { theme } = useTheme();
  return (
    <SelectableTile
      onPress={() => onToggle(item.id)}
      accessibilityLabel={
        item.cuisineOrigin
          ? `${item.title}, ${item.cuisineOrigin} cuisine`
          : item.title
      }
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      style={[
        styles.card,
        {
          borderColor: selected ? theme.link : theme.border,
          backgroundColor: theme.surface,
        },
      ]}
    >
      {/* The tint and glyph sit under the photo: they show only while it
          loads, or when a recipe has none. */}
      <View
        style={[
          styles.imageContainer,
          { backgroundColor: withOpacity(theme.link, 0.12) },
        ]}
      >
        <Ionicons
          name="restaurant-outline"
          size={32}
          color={withOpacity(theme.link, 0.6)}
          style={styles.placeholderGlyph}
        />
        <Image
          source={{ uri: resolveImageUrl(item.imageUrl) ?? undefined }}
          style={styles.image}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
        <View
          style={[
            styles.checkmark,
            selected
              ? { backgroundColor: theme.accentSolid }
              : {
                  // A white ring on a dark wash reads as a control on any
                  // photo, light or dark (the photo-picker convention); a
                  // surface-filled circle vanished on light photos and
                  // looked like a blemish in dark mode.
                  backgroundColor: CameraColors.overlayLight,
                  borderColor: CameraColors.text,
                  borderWidth: 2,
                },
          ]}
        >
          {selected && (
            <Feather name="check" size={14} color={theme.buttonText} />
          )}
        </View>
      </View>
      <View style={styles.cardBody}>
        <ThemedText type="small" numberOfLines={2} style={styles.cardTitle}>
          {item.title}
        </ThemedText>
        {item.cuisineOrigin && (
          <ThemedText
            type="caption"
            numberOfLines={1}
            style={{ color: theme.textSecondary }}
          >
            {item.cuisineOrigin}
          </ThemedText>
        )}
      </View>
      {/* The selected ring is drawn inside the card, over its hairline, so
          a selected card keeps the exact size of its neighbours. */}
      {selected ? (
        <View
          pointerEvents="none"
          style={[styles.selectedRing, { borderColor: theme.link }]}
        />
      ) : null}
    </SelectableTile>
  );
});

export function TastePicksGrid({
  candidates,
  selectedIds,
  onToggle,
  onEndReached,
}: TastePicksGridProps) {
  const renderItem = useCallback(
    ({ item }: { item: RecipeCandidate }) => (
      <RecipeCard
        item={item}
        selected={selectedIds.has(item.id)}
        onToggle={onToggle}
      />
    ),
    [selectedIds, onToggle],
  );

  return (
    <View
      role="group"
      accessibilityLabel="Recipe selections"
      style={styles.container}
    >
      <FlatList
        {...FLATLIST_DEFAULTS}
        data={candidates}
        numColumns={2}
        keyExtractor={(item) => String(item.id)}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.list}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.4}
        renderItem={renderItem}
        extraData={selectedIds}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const CARD_IMAGE_HEIGHT = 112;
const CHECK_SIZE = 24;

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: {
    // The same side margin as the screen's header and footer.
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing["2xl"],
  },
  row: {
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  card: {
    flex: 1,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    overflow: "hidden",
  },
  selectedRing: {
    ...AbsoluteFill,
    borderRadius: BorderRadius.card,
    borderWidth: 2,
  },
  imageContainer: {
    position: "relative",
    height: CARD_IMAGE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderGlyph: {
    position: "absolute",
  },
  image: {
    ...AbsoluteFill,
  },
  checkmark: {
    position: "absolute",
    top: Spacing.sm,
    right: Spacing.sm,
    width: CHECK_SIZE,
    height: CHECK_SIZE,
    borderRadius: CHECK_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  cardBody: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    gap: 2,
  },
  cardTitle: {
    fontFamily: FontFamily.semiBold,
  },
});
