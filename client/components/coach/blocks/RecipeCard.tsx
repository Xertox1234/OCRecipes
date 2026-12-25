import React from "react";
import { FontFamily } from "@/constants/theme";
import { View, Text, StyleSheet } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import type { RecipeCard as RecipeCardType } from "@shared/schemas/coach-blocks";

interface Props {
  block: RecipeCardType;
  onAction?: (action: Record<string, unknown>) => void;
  /** Tells the chat which button was tapped (Coach roadmap C2). */
  onTap?: (control: "view" | "cook") => void;
}

// Intentionally does NOT render the universal "Contains: <allergen>" label
// (RecipeAllergenLabel): `block.recipe` (shared/schemas/coach-blocks.ts) is
// authored directly by the LLM's JSON output, not built by a server-side DB
// lookup keyed on recipeId — it carries no ingredient/allergen data. Wiring
// this would need the coach-block generator to look up the referenced
// recipe by recipeId (only possible when source === "community") and attach
// its derived allergens — a new enrichment step this todo's Scope Contract
// excludes. See
// todos/archive/P3-2026-07-24-universal-allergen-label-remaining-surfaces.md.
const RecipeCard = React.memo(function RecipeCard({
  block,
  onAction,
  onTap,
}: Props) {
  const { theme } = useTheme();
  const { recipe } = block;
  return (
    <View
      style={[styles.container, { backgroundColor: theme.backgroundSecondary }]}
    >
      <View
        style={styles.info}
        accessible={true}
        accessibilityLabel={`Recipe: ${recipe.title}. ${recipe.calories} calories, ${recipe.protein}g protein, ${recipe.prepTime}`}
      >
        <Text style={[styles.title, { color: theme.text }]}>
          {recipe.title}
        </Text>
        <Text style={[styles.meta, { color: theme.textSecondary }]}>
          {recipe.calories} cal {"\u00B7"} {recipe.protein}g protein {"\u00B7"}{" "}
          {recipe.prepTime}
        </Text>
      </View>
      <View style={styles.actions}>
        <PressableScale
          style={[styles.primaryBtn, { backgroundColor: theme.text }]}
          onPress={() => {
            onTap?.("view");
            onAction?.({
              type: "navigate",
              screen: "FeaturedRecipeDetail",
              // Every card source ("community" and "generated") is a
              // community recipe id.
              params: { recipeId: recipe.recipeId, recipeType: "community" },
            });
          }}
          accessibilityRole="button"
          accessibilityLabel={`View recipe: ${recipe.title}`}
          hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
        >
          <Text
            style={[styles.primaryBtnText, { color: theme.backgroundRoot }]}
          >
            View
          </Text>
        </PressableScale>
        <PressableScale
          style={[styles.secondaryBtn, { borderColor: theme.border }]}
          onPress={() => {
            onTap?.("cook");
            onAction?.({
              type: "navigate",
              screen: "CookMode",
              params: { recipeId: recipe.recipeId, recipeType: "community" },
            });
          }}
          accessibilityRole="button"
          accessibilityLabel={`Cook ${recipe.title} step by step`}
          hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
        >
          <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
            Cook
          </Text>
        </PressableScale>
      </View>
    </View>
  );
});

export default RecipeCard;

const styles = StyleSheet.create({
  container: { borderRadius: 12, padding: 12, marginTop: 8 },
  info: { marginBottom: 8 },
  title: { fontFamily: FontFamily.semiBold, fontSize: 14, fontWeight: "600" },
  meta: { fontFamily: FontFamily.regular, fontSize: 12, marginTop: 2 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    fontWeight: "600",
  },
  primaryBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    fontWeight: "600",
  },
});
