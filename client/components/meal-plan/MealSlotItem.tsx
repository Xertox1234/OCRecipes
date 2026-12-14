import React, { useCallback, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { RecipeAllergenLabel } from "@/components/RecipeAllergenLabel";
import { toRecipeAllergenA11ySuffix } from "@/components/recipe-allergen-label-utils";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, FontFamily } from "@/constants/theme";
import {
  type ItemFamilyInfo,
  countsTowardUser,
} from "@/components/meal-plan/family-utils";
import {
  computeItemMacros,
  formatMacroLine,
  getPlanItemName,
} from "@/components/meal-plan/meal-plan-utils";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

/**
 * The row's screen-reader actions. Confirm is left out once confirmed, and for
 * a profile's meal, which can never be confirmed as eaten. "Who's it for?"
 * only when family planning is on.
 */
export function getItemAccessibilityActions(
  item: Pick<MealPlanItemWithRelations, "audience">,
  canConfirm: boolean,
  isConfirmed: boolean,
  name: string,
  canChangeAudience = false,
): { name: string; label: string }[] {
  return [
    ...(canConfirm && countsTowardUser(item) && !isConfirmed
      ? [{ name: "confirm", label: `Confirm ${name} as eaten` }]
      : []),
    ...(canChangeAudience
      ? [{ name: "audience", label: "Who's it for?" }]
      : []),
    { name: "remove", label: `Remove ${name}` },
  ];
}

export const MealSlotItem = React.memo(function MealSlotItem({
  item,
  isConfirmed,
  onPress,
  onRemove,
  onConfirm,
  canConfirm: canConfirmProp,
  family,
  onChangeAudience,
  dividerColor,
}: {
  item: MealPlanItemWithRelations;
  isConfirmed: boolean;
  onPress: (item: MealPlanItemWithRelations) => void;
  onRemove: (id: number) => void;
  onConfirm: (id: number) => void;
  canConfirm: boolean;
  /** Who the meal is for and its clashes; absent when family planning is off. */
  family?: ItemFamilyInfo;
  /** Opens "Who's it for?" for this row. */
  onChangeAudience?: (item: MealPlanItemWithRelations) => void;
  /** A hairline above the row, in this colour; none for the meal's first row. */
  dividerColor?: string;
}) {
  const { theme } = useTheme();
  // A profile's own meal can never be confirmed as eaten.
  const canConfirm = canConfirmProp && countsTowardUser(item);
  const isOrphaned =
    !item.recipe && !item.scannedItem && !item.recipeId && !item.scannedItemId;
  const name = getPlanItemName(item);
  const macros = isOrphaned ? null : computeItemMacros(item);
  const macroLine = macros ? formatMacroLine(macros) : null;

  // Scanned items carry no derived-allergen cache (that's product-level data,
  // a separate concept) — only a recipe-backed item can have one. The card
  // Pressable is accessible by default, which collapses its whole subtree
  // into a single iOS VoiceOver focus stop (device-verified: an RN
  // accessible={true} wrapper collapses its subtree on iOS but NOT on
  // Android — see docs/solutions/best-practices/adb-uiautomator-ondevice-android-verification-2026-07-12.md
  // item 9), so fold the allergen text into the card's own label (same
  // pattern as RecipeBrowserScreen's UnifiedRecipeCard) rather than relying
  // on the nested label's own container.
  const allergenA11ySuffix = toRecipeAllergenA11ySuffix(item.recipe?.allergens);

  const canChangeAudience = family !== undefined && !!onChangeAudience;
  // The row is one screen-reader stop, so the audience and the clashes ride in
  // its own label.
  const familyA11ySuffix = family
    ? `${family.audienceLabel ? `, ${family.audienceLabel}` : ""}${family.clashLines.map((line) => `. ${line}`).join("")}`
    : "";

  const accessLabel = macros
    ? `${name}, ${macros.calories} calories, ${macros.protein}g protein, ${macros.carbs}g carbs, ${macros.fat}g fat${isConfirmed ? ", confirmed" : ""}${familyA11ySuffix}${allergenA11ySuffix}`
    : `${name}${isConfirmed ? ", confirmed" : ""}${familyA11ySuffix}${allergenA11ySuffix}`;

  // The card Pressable above is accessible by default, which collapses its
  // whole subtree into a single iOS VoiceOver focus stop (same device-verified
  // iOS-only collapse cited above) — the nested Confirm and Remove Pressables
  // below are never independently reachable on iOS VoiceOver (Android keeps
  // them independently reachable regardless — see the same citation).
  // Expose both as accessibilityActions on the card instead (additive/
  // harmless on Android; same pattern as CarouselRecipeCard's
  // toggleFavourite/dismiss actions) so the primary
  // label stays the single focus stop while Confirm/Remove are still
  // independently activatable via the screen reader's actions/rotor. Confirm
  // is omitted once there's nothing left to confirm (mirrors `canConfirm`
  // gating the nested button's render + the `!isConfirmed &&` guard on its
  // onPress); Remove has no such gate, matching its unconditional render.
  const accessibilityActions = useMemo(
    () =>
      getItemAccessibilityActions(
        item,
        canConfirm,
        isConfirmed,
        name,
        canChangeAudience,
      ),
    [item, canConfirm, isConfirmed, name, canChangeAudience],
  );

  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === "confirm") {
        if (canConfirm && !isConfirmed) onConfirm(item.id);
      } else if (event.nativeEvent.actionName === "audience") {
        onChangeAudience?.(item);
      } else if (event.nativeEvent.actionName === "remove") {
        onRemove(item.id);
      }
    },
    [canConfirm, isConfirmed, onConfirm, onRemove, onChangeAudience, item],
  );

  return (
    <Pressable
      onPress={() => !isOrphaned && onPress(item)}
      style={({ pressed }) => [
        styles.mealSlotItem,
        // A row on its meal's surface. Opaque, so a swipe's Remove action
        // stays hidden behind it until the row slides.
        // The green check marks a confirmed row.
        { backgroundColor: theme.surface },
        dividerColor !== undefined && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: dividerColor,
        },
        pressed && { opacity: 0.7 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessLabel}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={handleAccessibilityAction}
    >
      {canConfirm && (
        <Pressable
          onPress={() => !isConfirmed && onConfirm(item.id)}
          style={({ pressed }) => [
            {
              width: 44,
              height: 44,
              justifyContent: "center",
              alignItems: "center",
              // The circle sits in the meal header's icon column and the
              // title starts under the meal's name (see CONTENT_INSET).
              marginTop: CONTROL_TOP_OFFSET,
              marginLeft: CHECK_OFFSET,
              marginRight: CONTENT_INSET - Spacing.lg - CHECK_OFFSET - 44,
            },
            pressed && { opacity: 0.7 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            isConfirmed ? `${name} confirmed` : `Confirm ${name} as eaten`
          }
          disabled={isConfirmed}
        >
          <Feather
            name={isConfirmed ? "check-circle" : "circle"}
            size={20}
            color={isConfirmed ? theme.success : theme.textSecondary}
          />
        </Pressable>
      )}
      <View
        style={[
          styles.mealSlotContent,
          !canConfirm && { marginLeft: CONTENT_INSET - Spacing.lg },
        ]}
      >
        <View style={styles.mealSlotTitleRow}>
          <ThemedText
            style={[
              styles.mealSlotName,
              styles.mealSlotNameShrink,
              isOrphaned && { color: theme.textSecondary, fontStyle: "italic" },
            ]}
            numberOfLines={1}
          >
            {name}
          </ThemedText>
          {family?.audienceLabel ? (
            <ThemedText
              style={[styles.audienceLabel, { color: theme.textSecondary }]}
              numberOfLines={1}
            >
              {family.audienceLabel}
            </ThemedText>
          ) : null}
        </View>
        {/* Name, then its numbers, then what it contains: one rhythm. */}
        {macroLine !== null && (
          <ThemedText
            style={[styles.mealSlotCalories, { color: theme.textSecondary }]}
          >
            {macroLine}
          </ThemedText>
        )}
        <RecipeAllergenLabel allergens={item.recipe?.allergens} />
        {family?.clashLines.map((line) => (
          <ThemedText
            key={line}
            style={[
              styles.clashLine,
              {
                color:
                  line.startsWith("Contains") || line.startsWith("May contain")
                    ? theme.error
                    : theme.textSecondary,
              },
            ]}
          >
            {line}
          </ThemedText>
        ))}
        {canChangeAudience ? (
          <Pressable
            onPress={() => onChangeAudience?.(item)}
            style={({ pressed }) => [
              styles.audienceButton,
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            // Its own focus stop on Android, so it names its meal.
            accessibilityLabel={`Who's it for? ${name}`}
          >
            <Feather name="users" size={14} color={theme.link} />
            <ThemedText
              style={[styles.audienceButtonText, { color: theme.link }]}
            >
              {"Who's it for?"}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      <Pressable
        onPress={() => onRemove(item.id)}
        style={({ pressed }) => [
          {
            width: 44,
            height: 44,
            justifyContent: "center",
            alignItems: "center",
            marginTop: CONTROL_TOP_OFFSET,
            marginRight: -Spacing.sm,
          },
          pressed && { opacity: 0.7 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${name}`}
      >
        <Feather name="x" size={16} color={theme.textSecondary} />
      </Pressable>
    </Pressable>
  );
});

// The row's controls line up with its title (a 22pt line), not with the middle
// of a card that may run to four lines: a 44pt target centred on that line.
const TITLE_LINE = 22;
const CONTROL_TOP_OFFSET = (TITLE_LINE - 44) / 2;
// The meal header's icon column is 24pt from the card's 16pt edge, then a
// 12pt gap: the dish title starts at 52pt, under the meal's name, and the
// check circle centres on the icon's column (16 + 12 = 28pt).
const ICON_COLUMN = 24;
const CONTENT_INSET = Spacing.lg + ICON_COLUMN + Spacing.md;
const CHECK_OFFSET = ICON_COLUMN / 2 - 22;

const styles = StyleSheet.create({
  mealSlotItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: Spacing.md,
    paddingLeft: Spacing.lg,
    paddingRight: Spacing.md,
  },
  mealSlotContent: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  mealSlotName: {
    fontSize: 15,
    lineHeight: TITLE_LINE,
    fontFamily: FontFamily.semiBold,
  },
  mealSlotTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.sm,
  },
  mealSlotNameShrink: {
    flexShrink: 1,
  },
  audienceLabel: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  clashLine: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  audienceButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 44,
    alignSelf: "flex-start",
    // The 44pt target brings its own air; take the row's bottom padding back.
    marginBottom: -Spacing.sm,
  },
  audienceButtonText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  mealSlotCalories: {
    fontSize: 13,
    marginTop: 2,
  },
});
