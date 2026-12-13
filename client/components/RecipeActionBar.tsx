import React, { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useSuccessPop } from "@/hooks/useSuccessAnimation";
import {
  useToggleFavouriteRecipe,
  useShareRecipe,
} from "@/hooks/useFavouriteRecipes";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";

interface RecipeActionBarProps {
  recipeId: number;
  recipeType: "mealPlan" | "community";
  isFavourited: boolean;
  onSaveToCookbook: () => void;
  /**
   * "bar" (default): a labelled row in the content. "overlay": three round
   * icon buttons that sit on the hero photo; the labels are spoken, not shown.
   */
  variant?: "bar" | "overlay";
}

export const RecipeActionBar = React.memo(function RecipeActionBar({
  recipeId,
  recipeType,
  isFavourited,
  onSaveToCookbook,
  variant = "bar",
}: RecipeActionBarProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { mutate: toggleFavourite } = useToggleFavouriteRecipe();
  const { share } = useShareRecipe();
  const { trigger: triggerHeartPop, animatedStyle: heartPopStyle } =
    useSuccessPop(1.4);

  const handleFavourite = useCallback(() => {
    toggleFavourite({ recipeId, recipeType });
    // The pop fires its own Success haptic — one buzz per favourite.
    if (isFavourited) {
      haptics.impact();
    } else {
      triggerHeartPop();
    }
  }, [
    haptics,
    toggleFavourite,
    recipeId,
    recipeType,
    isFavourited,
    triggerHeartPop,
  ]);

  const handleShare = useCallback(() => {
    haptics.impact();
    void share(recipeId, recipeType);
  }, [haptics, share, recipeId, recipeType]);

  const handleSave = useCallback(() => {
    haptics.impact();
    onSaveToCookbook();
  }, [haptics, onSaveToCookbook]);

  if (variant === "overlay") {
    const disc = [
      styles.overlayButton,
      { backgroundColor: withOpacity(theme.backgroundRoot, 0.9) },
    ];
    return (
      <View
        style={styles.overlayRow}
        accessibilityRole="toolbar"
        accessibilityLabel="Recipe actions"
      >
        <Pressable
          onPress={handleFavourite}
          style={disc}
          hitSlop={OVERLAY_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={
            isFavourited ? "Remove from favourites" : "Add to favourites"
          }
          accessibilityState={{ selected: isFavourited }}
        >
          <Animated.View style={heartPopStyle}>
            <Ionicons
              name={isFavourited ? "heart" : "heart-outline"}
              size={20}
              color={isFavourited ? theme.error : theme.text}
            />
          </Animated.View>
        </Pressable>
        <Pressable
          onPress={handleShare}
          style={disc}
          hitSlop={OVERLAY_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Share recipe"
        >
          <Feather name="share" size={18} color={theme.text} />
        </Pressable>
        <Pressable
          onPress={handleSave}
          style={disc}
          hitSlop={OVERLAY_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Save to cookbook"
        >
          <Feather name="bookmark" size={18} color={theme.text} />
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: withOpacity(theme.text, 0.04) },
      ]}
      accessibilityRole="toolbar"
      accessibilityLabel="Recipe actions"
    >
      <Pressable
        onPress={handleFavourite}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={
          isFavourited ? "Remove from favourites" : "Add to favourites"
        }
        accessibilityState={{ selected: isFavourited }}
      >
        <Animated.View style={heartPopStyle}>
          <Ionicons
            name={isFavourited ? "heart" : "heart-outline"}
            size={20}
            color={isFavourited ? theme.error : theme.text}
          />
        </Animated.View>
        <ThemedText
          style={[
            styles.actionLabel,
            { color: isFavourited ? theme.error : theme.text },
          ]}
        >
          Favourite
        </ThemedText>
      </Pressable>

      <Pressable
        onPress={handleShare}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel="Share recipe"
      >
        <Feather name="share" size={18} color={theme.text} />
        <ThemedText style={[styles.actionLabel, { color: theme.text }]}>
          Share
        </ThemedText>
      </Pressable>

      <Pressable
        onPress={handleSave}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel="Save to cookbook"
      >
        <Feather name="bookmark" size={18} color={theme.text} />
        <ThemedText style={[styles.actionLabel, { color: theme.text }]}>
          Save
        </ThemedText>
      </Pressable>
    </View>
  );
});

/** 36pt discs 8pt apart: 4pt of slop each side makes a 44pt target. */
const OVERLAY_HIT_SLOP = 4;

const styles = StyleSheet.create({
  overlayRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    // Room for the discs' hitSlop: a parent clips slop outside its bounds.
    padding: OVERLAY_HIT_SLOP,
  },
  overlayButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.card,
    marginTop: Spacing.md,
  },
  action: {
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
  actionLabel: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
});
