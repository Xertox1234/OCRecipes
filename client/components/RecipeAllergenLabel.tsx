import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { ThemedText } from "@/components/ThemedText";
import { AttributeChip } from "@/components/AttributeChip";
import { useTheme } from "@/hooks/useTheme";
import {
  FontFamily,
  Spacing,
  MAX_FONT_SCALE_CONSTRAINED,
  withOpacity,
} from "@/constants/theme";
import {
  composeRecipeAllergenText,
  toPossibleRecipeAllergenLabels,
  toRecipeAllergenLabels,
} from "./recipe-allergen-label-utils";
import {
  ALLERGEN_ICON,
  CONTAINS_COLOR_KEY,
  POSSIBLE_COLOR_KEY,
} from "./recipe-attribute-visuals";
import type { DerivedRecipeAllergen } from "@shared/constants/allergens";

interface RecipeAllergenLabelProps {
  /**
   * The recipe's own derived allergen cache — deliberately NOT filtered by
   * the viewer's declared allergies. `null`/`undefined`/`[]` all render
   * nothing (see `toRecipeAllergenLabels`'s fail-dangerous contract); there
   * is no "no allergens"/"allergen-free"/safe branch here.
   */
  allergens: DerivedRecipeAllergen[] | null | undefined;
  /**
   * One row whose chips scroll sideways instead of wrapping (recipe detail,
   * owner ask 2026-12-14). Off in list cards, where a sideways scroll would
   * fight the card's own tap. The row bleeds into the host's right padding
   * (Spacing.lg), so the last chip runs to the screen edge.
   */
  singleLine?: boolean;
}

/**
 * Universal, profile-independent "Contains: <allergens>" label. Draws one
 * icon + word `AttributeChip` per allergen (recipe attribute icons, spec
 * 2026-10-17) — no new allergen engine, no re-derivation.
 *
 * Distinct from `AllergenWarningBanner` (which escalates only for allergens
 * the *viewer* has declared): this label is the calm, always-shown baseline
 * driven purely by the recipe's own data.
 */
export const RecipeAllergenLabel = React.memo(function RecipeAllergenLabel({
  allergens,
  singleLine = false,
}: RecipeAllergenLabelProps) {
  const { theme } = useTheme();
  const labels = toRecipeAllergenLabels(allergens);
  const possibleLabels = toPossibleRecipeAllergenLabels(allergens);

  if (labels.length === 0 && possibleLabels.length === 0) return null;

  // "Check the ingredients" is said once, only when something is possible:
  // the person with the allergy decides (owner ruling 2026-11-15).
  const composedLabel =
    possibleLabels.length > 0
      ? `${composeRecipeAllergenText(allergens)}. Check the ingredients.`
      : composeRecipeAllergenText(allergens);

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="text"
      accessibilityLabel={composedLabel}
    >
      {/* Decorative — the parent View above carries the single composed
          a11y label; hide the visible lead-in + chips from the a11y tree so
          VoiceOver/TalkBack doesn't drill into the chips' own Text
          descendants and double-announce. */}
      {labels.length > 0 ? (
        <View
          style={singleLine ? styles.singleRow : styles.row}
          accessible={false}
          accessibilityElementsHidden={true}
          importantForAccessibility="no-hide-descendants"
        >
          <ThemedText
            type="caption"
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={{ color: theme.text, fontFamily: FontFamily.semiBold }}
          >
            Contains:
          </ThemedText>
          <ChipRun singleLine={singleLine} testID="allergen-chips-scroll">
            {labels.map(({ id, label }) => (
              <AttributeChip
                key={id}
                icon={ALLERGEN_ICON[id]}
                colorKey={CONTAINS_COLOR_KEY}
                word={label}
              />
            ))}
          </ChipRun>
        </View>
      ) : null}
      {possibleLabels.length > 0 ? (
        <View
          style={[
            singleLine ? styles.singleRow : styles.row,
            labels.length > 0 && styles.secondRow,
          ]}
          accessible={false}
          accessibilityElementsHidden={true}
          importantForAccessibility="no-hide-descendants"
        >
          <ThemedText
            type="caption"
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={{ color: theme.text, fontFamily: FontFamily.semiBold }}
          >
            Possible:
          </ThemedText>
          <ChipRun
            singleLine={singleLine}
            testID="possible-allergen-chips-scroll"
          >
            {possibleLabels.map(({ id, label }) => (
              <AttributeChip
                key={id}
                icon={ALLERGEN_ICON[id]}
                colorKey={POSSIBLE_COLOR_KEY}
                word={label}
              />
            ))}
          </ChipRun>
        </View>
      ) : null}
    </View>
  );
});

/** The chips after the lead-in: wrapped in place, or one sideways row. */
function ChipRun({
  singleLine,
  testID,
  children,
}: {
  singleLine: boolean;
  testID: string;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  if (!singleLine) return <>{children}</>;
  return (
    <View style={styles.scroller}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollerContent}
        testID={testID}
      >
        {children}
      </ScrollView>
      {/* A chip cut at the edge fades out, so it reads as "scroll for
          more", not as clipped. The fade is as wide as the end padding, so
          a row that fits is never faded. */}
      <LinearGradient
        pointerEvents="none"
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        colors={[withOpacity(theme.backgroundRoot, 0), theme.backgroundRoot]}
        style={styles.scrollerFade}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: Spacing.sm,
  },
  secondRow: {
    marginTop: Spacing.xs,
  },
  singleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  scroller: {
    flex: 1,
    // Bleed into the host's right padding so chips run to the screen edge.
    marginRight: -Spacing.lg,
  },
  scrollerFade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    width: Spacing.lg,
  },
  scrollerContent: {
    alignItems: "center",
    gap: Spacing.xs,
    paddingRight: Spacing.lg,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.xs,
  },
});
