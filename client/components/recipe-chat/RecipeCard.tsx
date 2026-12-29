import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Pressable,
  StyleSheet,
  LayoutAnimation,
  Platform,
  UIManager,
  AccessibilityInfo,
  ActivityIndicator,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated from "react-native-reanimated";

import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useSuccessPop } from "@/hooks/useSuccessAnimation";
import {
  withOpacity,
  Spacing,
  BorderRadius,
  FontFamily,
} from "@/constants/theme";
import { ThemedText } from "@/components/ThemedText";
import { FallbackImage } from "@/components/FallbackImage";
import { SkeletonBox } from "@/components/SkeletonLoader";
import { RecipeDietTags } from "@/components/recipe-detail/RecipeDietTags";
import type { StreamingRecipe } from "@/hooks/useChat";
import { formatIngredientLine } from "@/lib/format";
import { recipeCardColors } from "./recipe-card-style";

// Enable LayoutAnimation on Android
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// This pre-persist streaming card intentionally does NOT render the
// universal "Contains: <allergen>" label (RecipeAllergenLabel):
// deriveRecipeAllergens only runs server-side at *save* time, so there is no
// persisted derived-allergen array to read here — adding one would require a
// new SSE payload field computed pre-save, a new mechanism this todo's Scope
// Contract excludes (see
// todos/archive/P3-2026-07-24-universal-allergen-label-remaining-surfaces.md).
// `allergenWarning` below is a different, pre-existing feature — a
// *personalized* per-viewer warning computed from the viewer's own declared
// allergies, not the universal label.
interface RecipeCardProps {
  recipe: StreamingRecipe;
  allergenWarning?: string | null;
  isImageLoading?: boolean;
  isSaved?: boolean;
  onSave?: () => void;
  isSaving?: boolean;
  /** The saved copy is a favourite. */
  isFavourited?: boolean;
  /** Heart: the parent saves first when needed, then favourites (2026-09-29). */
  onFavourite?: () => void;
  /**
   * Says nothing as it appears: for a list that draws it again on every
   * scroll, whose screen announces a new recipe once itself.
   */
  quiet?: boolean;
}

const IMAGE_HEIGHT = 180;

function RecipeCardInner({
  recipe,
  allergenWarning,
  isImageLoading,
  isSaved,
  onSave,
  isSaving,
  isFavourited,
  onFavourite,
  quiet = false,
}: RecipeCardProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { trigger: triggerHeartPop, animatedStyle: heartPopStyle } =
    useSuccessPop(1.4);
  const [ingredientsExpanded, setIngredientsExpanded] = useState(false);
  const [instructionsExpanded, setInstructionsExpanded] = useState(false);

  // Announce recipe card appearance for screen readers (fires once on mount)
  useEffect(() => {
    if (Platform.OS === "ios" && recipe.title && !quiet) {
      AccessibilityInfo.announceForAccessibility(
        `Recipe ready: ${recipe.title}`,
      );
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- announce once on mount only

  useEffect(() => {
    if (allergenWarning && !quiet) {
      announceAllergenWarning(allergenWarning);
    }
  }, [allergenWarning, quiet]);

  const toggleIngredients = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIngredientsExpanded((prev) => !prev);
    haptics.selection();
  }, [haptics]);

  const toggleInstructions = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setInstructionsExpanded((prev) => !prev);
    haptics.selection();
  }, [haptics]);

  const handleSave = useCallback(() => {
    if (isSaved || isSaving || !onSave) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    onSave();
  }, [isSaved, isSaving, onSave, haptics]);

  const handleFavourite = useCallback(() => {
    if (isSaving || !onFavourite) return;
    // A saved recipe's heart flips at tap (optimistic toggle), so it pops —
    // the pop fires its own Success haptic. An unsaved one saves first and
    // the save is the Success moment, so it keeps the light tap.
    if (isSaved && !isFavourited) {
      triggerHeartPop();
    } else {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    }
    onFavourite();
  }, [isSaving, onFavourite, isSaved, isFavourited, triggerHeartPop, haptics]);

  const cardColors = recipeCardColors(theme);

  return (
    <View style={[styles.card, cardColors.surface]}>
      {/* Image — a missing image once loading is over (null: generation
          failed or timed out) is final, so FallbackImage shows its
          no-image placeholder instead of a skeleton that never resolves. */}
      <View style={styles.imageContainer}>
        {isImageLoading ? (
          <SkeletonBox
            width="100%"
            height={IMAGE_HEIGHT}
            borderRadius={BorderRadius.sm}
          />
        ) : (
          <FallbackImage
            source={{ uri: recipe.imageUrl ?? undefined }}
            style={styles.image}
            fallbackIcon="image"
            fallbackIconSize={32}
            resizeMode="cover"
          />
        )}
      </View>

      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          {/* The summary lives on the title, never on the card: an
              `accessible` card collapses Save, the heart and the section
              toggles into one node that VoiceOver can't enter. The live
              region is Android's arrival announce (iOS announces above). */}
          <ThemedText
            type="h4"
            accessibilityRole="header"
            accessibilityLabel={`Recipe: ${recipe.title}. ${recipe.difficulty}, ${recipe.timeEstimate}, ${recipe.servings} servings`}
            accessibilityLiveRegion={quiet ? undefined : "polite"}
          >
            {recipe.title}
          </ThemedText>
          <ThemedText
            type="caption"
            style={{ color: theme.textSecondary, marginTop: 2 }}
          >
            {recipe.difficulty} {"\u00B7"} {recipe.timeEstimate} {"\u00B7"}{" "}
            {recipe.servings} servings
          </ThemedText>
        </View>
      </View>

      {/* Description */}
      {recipe.description ? (
        <ThemedText
          type="body"
          style={{
            color: theme.textSecondary,
            marginBottom: Spacing.sm,
            marginHorizontal: Spacing.md,
          }}
        >
          {recipe.description}
        </ThemedText>
      ) : null}

      {/* Expandable Ingredients */}
      <Pressable
        onPress={toggleIngredients}
        style={[
          styles.expandHeader,
          { borderTopColor: withOpacity(theme.text, 0.06) },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Ingredients, ${recipe.ingredients.length} items`}
        accessibilityState={{ expanded: ingredientsExpanded }}
      >
        <View style={styles.expandHeaderLeft}>
          <Feather
            name="list"
            size={16}
            color={theme.textSecondary}
            accessible={false}
          />
          <ThemedText type="body" style={{ marginLeft: Spacing.sm }}>
            Ingredients ({recipe.ingredients.length})
          </ThemedText>
        </View>
        <Feather
          name={ingredientsExpanded ? "chevron-up" : "chevron-down"}
          size={18}
          color={theme.textSecondary}
          accessible={false}
        />
      </Pressable>
      {ingredientsExpanded && (
        <View style={styles.expandContent}>
          {recipe.ingredients.map((ing, i) => (
            <ThemedText
              key={`${ing.name}-${i}`}
              type="body"
              style={styles.ingredientRow}
            >
              {formatIngredientLine(ing.quantity, ing.unit, ing.name)}
            </ThemedText>
          ))}
        </View>
      )}

      {/* Expandable Instructions */}
      <Pressable
        onPress={toggleInstructions}
        style={[
          styles.expandHeader,
          { borderTopColor: withOpacity(theme.text, 0.06) },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Instructions, ${recipe.instructions.length} steps`}
        accessibilityState={{ expanded: instructionsExpanded }}
      >
        <View style={styles.expandHeaderLeft}>
          <Feather
            name="file-text"
            size={16}
            color={theme.textSecondary}
            accessible={false}
          />
          <ThemedText type="body" style={{ marginLeft: Spacing.sm }}>
            Instructions ({recipe.instructions.length})
          </ThemedText>
        </View>
        <Feather
          name={instructionsExpanded ? "chevron-up" : "chevron-down"}
          size={18}
          color={theme.textSecondary}
          accessible={false}
        />
      </Pressable>
      {instructionsExpanded && (
        <View style={styles.expandContent}>
          {recipe.instructions.map((step, i) => (
            <View key={`step-${i}`} style={styles.stepRow}>
              <ThemedText
                type="caption"
                style={[styles.stepNumber, { color: cardColors.link }]}
              >
                {i + 1}
              </ThemedText>
              <ThemedText type="body" style={styles.stepText}>
                {step}
              </ThemedText>
            </View>
          ))}
        </View>
      )}

      {/* Diet Tags */}
      {recipe.dietTags && recipe.dietTags.length > 0 && (
        <View style={styles.tagsSection}>
          <RecipeDietTags tags={recipe.dietTags} />
        </View>
      )}

      {/* Allergen Warning */}
      {allergenWarning ? (
        <View
          style={[
            styles.allergenBanner,
            { backgroundColor: cardColors.warning.fill },
          ]}
          accessibilityRole={quiet ? undefined : "alert"}
          accessibilityLiveRegion={quiet ? undefined : "polite"}
        >
          <Feather
            name="alert-triangle"
            size={16}
            color={cardColors.warning.text}
            accessible={false}
          />
          <ThemedText
            type="caption"
            style={{
              color: cardColors.warning.text,
              flex: 1,
              marginLeft: Spacing.sm,
            }}
          >
            {allergenWarning}
          </ThemedText>
        </View>
      ) : null}

      {/* Save + favourite */}
      {(onSave || onFavourite) && (
        <View style={styles.actionsRow}>
          {onSave && (
            <Pressable
              onPress={handleSave}
              disabled={isSaved || isSaving}
              style={[
                styles.saveButton,
                isSaved
                  ? { backgroundColor: theme.accentSolid }
                  : {
                      borderColor: cardColors.link,
                      borderWidth: 1.5,
                      backgroundColor: "transparent",
                    },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                isSaved
                  ? `${recipe.title} saved`
                  : `Save ${recipe.title} recipe`
              }
              accessibilityState={{ disabled: isSaved || isSaving }}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={cardColors.link} />
              ) : (
                <Feather
                  name={isSaved ? "check" : "bookmark"}
                  size={16}
                  color={isSaved ? theme.onAccent : cardColors.link}
                />
              )}
              <ThemedText
                type="body"
                style={{
                  color: isSaved ? theme.onAccent : cardColors.link,
                  marginLeft: Spacing.xs,
                  // At the largest text the words wrap instead of pushing
                  // the icon out of the button.
                  flexShrink: 1,
                  fontFamily: FontFamily.semiBold,
                }}
              >
                {isSaving ? "Saving..." : isSaved ? "Saved" : "Save Recipe"}
              </ThemedText>
            </Pressable>
          )}
          {onFavourite && (
            <Pressable
              onPress={handleFavourite}
              disabled={isSaving}
              style={[
                styles.heartButton,
                { backgroundColor: withOpacity(theme.text, 0.06) },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                isFavourited
                  ? `Remove ${recipe.title} from favourites`
                  : `Add ${recipe.title} to favourites`
              }
              accessibilityState={{
                selected: !!isFavourited,
                disabled: !!isSaving,
              }}
            >
              <Animated.View style={heartPopStyle}>
                <Ionicons
                  name={isFavourited ? "heart" : "heart-outline"}
                  size={20}
                  color={isFavourited ? theme.error : theme.text}
                  accessible={false}
                />
              </Animated.View>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export const RecipeCard = React.memo(RecipeCardInner);

// Announce allergen warning for iOS VoiceOver
export function announceAllergenWarning(warning: string): void {
  if (Platform.OS === "ios") {
    AccessibilityInfo.announceForAccessibility(`Allergen warning: ${warning}`);
  }
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    marginTop: Spacing.sm,
  },
  imageContainer: {
    width: "100%",
    height: IMAGE_HEIGHT,
  },
  image: {
    width: "100%",
    height: IMAGE_HEIGHT,
    borderTopLeftRadius: BorderRadius.sm,
    borderTopRightRadius: BorderRadius.sm,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  headerText: {
    flex: 1,
  },
  expandHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  expandHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  expandContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  ingredientRow: {
    paddingVertical: 3,
  },
  stepRow: {
    flexDirection: "row",
    paddingVertical: 4,
  },
  stepNumber: {
    width: 24,
    fontFamily: FontFamily.bold,
  },
  stepText: {
    flex: 1,
  },
  tagsSection: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
  },
  allergenBanner: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
  },
  actionsRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.md,
  },
  heartButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.button,
    alignItems: "center",
    justifyContent: "center",
  },
  saveButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.button,
    minHeight: 44,
  },
});
