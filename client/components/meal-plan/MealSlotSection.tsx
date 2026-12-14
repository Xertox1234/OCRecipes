import React, { useCallback, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { SwipeableRow } from "@/components/SwipeableRow";
import { DraggableList } from "@/components/DraggableList";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { type ItemFamilyInfo } from "@/components/meal-plan/family-utils";
import { MealSlotItem } from "@/components/meal-plan/MealSlotItem";
import {
  MEAL_LABELS,
  formatDishList,
  type MealType,
} from "@/components/meal-plan/meal-plan-utils";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

const MEAL_ICONS: Record<MealType, string> = {
  breakfast: "sunrise",
  lunch: "sun",
  dinner: "moon",
  snack: "coffee",
};

// ── Meal Slot Section ────────────────────────────────────────────────
//
// One surface per meal: a header that names the meal and its calories, the
// meal's dishes as rows, and one footer with Add and Suggest. A closed meal
// names its dishes under the title, so the day reads without opening it.

export const MealSlotSection = React.memo(function MealSlotSection({
  mealType,
  items,
  confirmedIds,
  onItemPress,
  onRemoveItem,
  onAddItem,
  onSuggest,
  onConfirmItem,
  onReorder,
  canSuggest,
  canConfirm,
  isExpanded,
  onToggle,
  sectionSummary,
  familyById,
  onChangeAudience,
}: {
  mealType: MealType;
  items: MealPlanItemWithRelations[];
  confirmedIds: Set<number>;
  onItemPress: (item: MealPlanItemWithRelations) => void;
  onRemoveItem: (id: number) => void;
  onAddItem: (mealType: MealType) => void;
  onSuggest: (mealType: MealType) => void;
  onConfirmItem: (id: number) => void;
  onReorder?: (items: MealPlanItemWithRelations[]) => void;
  canSuggest: boolean;
  canConfirm: boolean;
  isExpanded: boolean;
  onToggle: (mealType: MealType) => void;
  sectionSummary: { itemCount: number; totalCalories: number };
  /** Family info per item id; absent when family planning is off. */
  familyById?: Record<number, ItemFamilyInfo>;
  onChangeAudience?: (item: MealPlanItemWithRelations) => void;
}) {
  const { theme, isDark } = useTheme();
  const iconName = MEAL_ICONS[mealType] || "circle";
  const label = MEAL_LABELS[mealType] || mealType;
  const lowerLabel = label.toLowerCase();

  const summaryText =
    sectionSummary.itemCount > 0
      ? ` · ${sectionSummary.itemCount} item${sectionSummary.itemCount !== 1 ? "s" : ""} · ${sectionSummary.totalCalories} cal`
      : "";

  const headerAccessLabel = isExpanded
    ? `${label}, expanded`
    : `${label}${summaryText}, collapsed`;

  // The header Pressable is accessible by default, which collapses its whole
  // subtree into a single iOS VoiceOver focus stop (device-verified: an RN
  // accessible={true} wrapper collapses its subtree on iOS but NOT on
  // Android — see docs/solutions/best-practices/adb-uiautomator-ondevice-android-verification-2026-07-12.md
  // item 9). The closed, empty meal's "Add" sits inside it, so it is also
  // offered as an action on the header. Suggest has its own footer button;
  // the open header offers it as an action too, so the rotor reaches it from
  // the meal's name.
  const showCompactAdd = !isExpanded && items.length === 0;
  const addLabel = `Add ${lowerLabel} item`;
  const suggestLabel = canSuggest
    ? `AI suggest ${lowerLabel}`
    : `Upgrade to suggest ${lowerLabel}`;

  const headerAccessibilityActions = useMemo(
    () =>
      isExpanded
        ? [{ name: "suggest", label: suggestLabel }]
        : showCompactAdd
          ? [{ name: "add", label: addLabel }]
          : undefined,
    [isExpanded, suggestLabel, showCompactAdd, addLabel],
  );

  const handleHeaderAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === "suggest") onSuggest(mealType);
      else if (event.nativeEvent.actionName === "add") onAddItem(mealType);
    },
    [onSuggest, onAddItem, mealType],
  );

  const dishes = isExpanded ? null : formatDishList(items);
  const hairline = withOpacity(theme.border, isDark ? 0.9 : 0.7);

  // A drag row stays SwipeableRow > MealSlotItem: the reorder stability test
  // reads the row's callbacks straight off that element.
  const renderRow = (item: MealPlanItemWithRelations, index: number) => (
    <SwipeableRow
      rightAction={{
        icon: "trash-2",
        label: "Remove",
        backgroundColor: theme.errorSolid,
        onAction: () => onRemoveItem(item.id),
      }}
    >
      <MealSlotItem
        item={item}
        isConfirmed={confirmedIds.has(item.id)}
        onPress={onItemPress}
        onRemove={onRemoveItem}
        onConfirm={onConfirmItem}
        canConfirm={canConfirm}
        family={familyById?.[item.id]}
        onChangeAudience={onChangeAudience}
        dividerColor={index > 0 ? hairline : undefined}
      />
    </SwipeableRow>
  );

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface },
        // Light mode lifts the card with a shadow; dark mode, where a shadow
        // does not show, draws its edge.
        isDark
          ? { borderWidth: 1, borderColor: theme.border }
          : styles.cardShadow,
      ]}
    >
      <Pressable
        onPress={() => onToggle(mealType)}
        style={({ pressed }) => [styles.header, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={headerAccessLabel}
        accessibilityActions={headerAccessibilityActions}
        onAccessibilityAction={handleHeaderAccessibilityAction}
      >
        <View
          style={[
            styles.iconTile,
            { backgroundColor: withOpacity(theme.link, isDark ? 0.18 : 0.1) },
          ]}
        >
          <Feather
            name={iconName as keyof typeof Feather.glyphMap}
            size={16}
            color={theme.link}
          />
        </View>
        <View style={styles.titles}>
          <ThemedText style={styles.label}>{label}</ThemedText>
          {dishes !== null ? (
            <ThemedText
              style={[styles.dishes, { color: theme.textSecondary }]}
              numberOfLines={1}
            >
              {dishes || "Nothing planned"}
            </ThemedText>
          ) : null}
        </View>
        {sectionSummary.totalCalories > 0 ? (
          <ThemedText style={[styles.kcal, { color: theme.textSecondary }]}>
            {`${sectionSummary.totalCalories.toLocaleString("en-US")} kcal`}
          </ThemedText>
        ) : null}
        {showCompactAdd ? (
          <Pressable
            onPress={() => onAddItem(mealType)}
            style={({ pressed }) => [
              styles.compactAdd,
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={addLabel}
          >
            <View
              style={[styles.addDisc, { backgroundColor: theme.accentSolid }]}
            >
              <Feather name="plus" size={18} color={theme.buttonText} />
            </View>
          </Pressable>
        ) : null}
        <Feather
          name={isExpanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={theme.textSecondary}
        />
      </Pressable>

      {isExpanded ? (
        <>
          {items.length > 0 ? (
            <View style={[styles.rowDivider, { borderTopColor: hairline }]}>
              {items.length > 1 && onReorder ? (
                <DraggableList
                  items={items}
                  keyExtractor={(item) => item.id}
                  renderItem={(item) => renderRow(item, items.indexOf(item))}
                  onReorder={onReorder}
                />
              ) : (
                items.map((item, index) => (
                  <React.Fragment key={item.id}>
                    {renderRow(item, index)}
                  </React.Fragment>
                ))
              )}
            </View>
          ) : null}
          <View
            style={[
              styles.footer,
              styles.rowDivider,
              { borderTopColor: hairline },
            ]}
          >
            <PressableScale
              scaleTo={0.97}
              onPress={() => onAddItem(mealType)}
              style={[styles.footerAction, styles.footerAdd]}
              accessibilityRole="button"
              accessibilityLabel={addLabel}
            >
              <Feather name="plus" size={16} color={theme.link} />
              <ThemedText style={[styles.actionText, { color: theme.link }]}>
                {`Add to ${lowerLabel}`}
              </ThemedText>
            </PressableScale>
            <PressableScale
              scaleTo={0.97}
              onPress={() => onSuggest(mealType)}
              style={styles.footerAction}
              accessibilityRole="button"
              accessibilityLabel={suggestLabel}
            >
              <Feather
                name={canSuggest ? "zap" : "lock"}
                size={14}
                color={canSuggest ? theme.link : theme.textSecondary}
              />
              <ThemedText
                style={[
                  styles.actionText,
                  { color: canSuggest ? theme.link : theme.textSecondary },
                ]}
              >
                Suggest
              </ThemedText>
            </PressableScale>
          </View>
        </>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.card,
    overflow: "hidden",
  },
  cardShadow: {
    // Same depth as the shared Card in light mode; dark mode separates by tone.
    shadowColor: "#000", // hardcoded
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 64,
    paddingVertical: Spacing.md,
    paddingLeft: Spacing.lg,
    paddingRight: Spacing.lg,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  titles: {
    flex: 1,
    gap: 1,
  },
  label: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: FontFamily.semiBold,
  },
  dishes: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FontFamily.regular,
  },
  kcal: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    fontVariant: ["tabular-nums"],
  },
  // A closed, empty meal's one action: a filled disc in a 44pt target.
  compactAdd: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.sm,
  },
  footerAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: Spacing.sm,
  },
  footerAdd: {
    flex: 1,
  },
  actionText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
});
