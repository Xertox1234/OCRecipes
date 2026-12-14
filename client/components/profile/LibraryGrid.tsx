import React, { useCallback } from "react";
import { StyleSheet, View, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { usePremiumContext } from "@/context/PremiumContext";
import { Spacing, BorderRadius, FontFamily, Shadows } from "@/constants/theme";
import {
  LIBRARY_ITEMS,
  visibleLibraryItems,
  libraryTileLabel,
  navigateLibraryItem,
  type LibraryItem,
} from "@/components/profile/library-config";
import type { LibraryCountsResponse } from "@shared/schemas/profile-hub";
import type { ProfileScreenNavigationProp } from "@/types/navigation";

interface LibraryGridProps {
  counts: LibraryCountsResponse;
  onLockedPress: () => void;
}

const LibraryCard = React.memo(function LibraryCard({
  item,
  count,
  locked,
  onItemPress,
}: {
  item: LibraryItem;
  count: number;
  locked: boolean;
  onItemPress: (item: LibraryItem) => void;
}) {
  const { theme, isDark } = useTheme();
  const handlePress = useCallback(() => onItemPress(item), [onItemPress, item]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={libraryTileLabel(item.label, count, locked)}
      accessibilityHint={
        locked
          ? "Opens upgrade screen"
          : `Opens your ${item.label.toLowerCase()}`
      }
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.surface },
        // Light: a soft lift off the parchment. Dark: shadows vanish, so a
        // hairline border carries the edge.
        isDark ? { borderWidth: 1, borderColor: theme.border } : Shadows.small,
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={styles.cardTop}>
        <Feather name={item.icon} size={20} color={theme.link} />
        {locked && (
          <View
            importantForAccessibility="no-hide-descendants"
            accessible={false}
          >
            <Feather name="lock" size={14} color={theme.textSecondary} />
          </View>
        )}
      </View>
      <View style={styles.cardBottom}>
        <ThemedText
          numberOfLines={2}
          style={[styles.cardLabel, { color: theme.text }]}
        >
          {item.label}
        </ThemedText>
        <ThemedText style={[styles.cardCount, { color: theme.text }]}>
          {count}
        </ThemedText>
      </View>
    </Pressable>
  );
});

export const LibraryGrid = React.memo(function LibraryGrid({
  counts,
  onLockedPress,
}: LibraryGridProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const navigation = useNavigation<ProfileScreenNavigationProp>();
  const { isPremiumResolved } = usePremiumContext();
  const pantryUnlocked = usePremiumFeature("pantryTracking");
  // Lock only a user KNOWN to be free: while the plan is unknown the
  // features read as the free tier (owner ruling 2026-11-02). Same rule as
  // HomeScreen's pantryLocked; PantryScreen handles the unknown state.
  const pantryLocked = isPremiumResolved && !pantryUnlocked;

  const handlePress = useCallback(
    (item: LibraryItem) => {
      haptics.selection();
      const locked = item.premiumKey && pantryLocked;
      if (locked) {
        onLockedPress();
        return;
      }
      navigateLibraryItem(item.id, navigation);
    },
    [haptics, navigation, pantryLocked, onLockedPress],
  );

  // Render in rows of 2
  const items = visibleLibraryItems(LIBRARY_ITEMS, counts);
  const rows: LibraryItem[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }

  return (
    <View style={styles.container}>
      <View accessibilityRole="header">
        <ThemedText style={[styles.sectionHeader, { color: theme.text }]}>
          Your Library
        </ThemedText>
      </View>

      <View
        role="group"
        accessibilityLabel={`Your Library, ${items.length} items`}
        style={styles.grid}
      >
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.gridRow}>
            {row.map((item) => {
              const locked = !!item.premiumKey && pantryLocked;
              return (
                <LibraryCard
                  key={item.id}
                  item={item}
                  count={counts[item.countKey]}
                  locked={locked}
                  onItemPress={handlePress}
                />
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
  },
  sectionHeader: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.md,
  },
  grid: {
    gap: Spacing.md,
  },
  gridRow: {
    flexDirection: "row",
    gap: Spacing.md,
  },
  card: {
    flex: 1,
    minHeight: 80,
    gap: Spacing.sm,
    borderRadius: BorderRadius.card,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    justifyContent: "space-between",
  },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cardBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: Spacing.sm,
  },
  cardLabel: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  cardCount: {
    fontSize: 20,
    fontFamily: FontFamily.semiBold,
  },
});
