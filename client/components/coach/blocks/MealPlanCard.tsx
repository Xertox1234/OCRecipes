import React, { useState } from "react";
import { FontFamily } from "@/constants/theme";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { coachCardSurface } from "./coach-card-style";
import { PressableScale } from "@/components/PressableScale";
import type { MealPlanCard as MealPlanCardType } from "@shared/schemas/coach-blocks";

interface Props {
  block: MealPlanCardType;
  onAction?: (action: Record<string, unknown>) => void;
  /** Tells the chat "Add to Meal Plan" was tapped (Coach roadmap C2). */
  onTap?: (control: "add_plan") => void;
  /** Open with every day shown (the card sheet, Coach roadmap M1). */
  initiallyExpanded?: boolean;
}

const MealPlanCard = React.memo(function MealPlanCard({
  block,
  onAction,
  onTap,
  initiallyExpanded = false,
}: Props) {
  const { theme } = useTheme();
  const [expanded, setExpanded] = useState(initiallyExpanded);

  return (
    <View
      style={[styles.container, coachCardSurface(theme)]}
      role="group"
      accessibilityLabel={`Meal plan: ${block.title}`}
    >
      <Pressable
        onPress={() => setExpanded(!expanded)}
        style={({ pressed }) => [styles.header, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        // The label replaces the child text, so it carries the title: two
        // plans in one reply must not be two identical buttons.
        accessibilityLabel={`${expanded ? "Collapse" : "Expand"} meal plan: ${block.title}`}
        accessibilityState={{ expanded }}
      >
        <Text style={[styles.title, { color: theme.text }]}>{block.title}</Text>
        <Text style={{ color: theme.textSecondary }}>
          {expanded ? "\u25B2" : "\u25BC"}
        </Text>
      </Pressable>

      {expanded &&
        block.days.map((day, di) => (
          <View key={di} style={styles.day}>
            <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>
              {day.label}
            </Text>
            {day.meals.map((meal, mi) => (
              <View key={mi} style={styles.meal}>
                <Text style={[styles.mealType, { color: theme.textSecondary }]}>
                  {meal.type}
                </Text>
                <Text style={[styles.mealTitle, { color: theme.text }]}>
                  {meal.title}
                </Text>
                <Text style={[styles.mealMeta, { color: theme.textSecondary }]}>
                  {meal.calories} cal {"\u00B7"} {meal.protein}g P
                </Text>
              </View>
            ))}
            <View style={[styles.totals, { borderTopColor: theme.border }]}>
              <Text style={[styles.totalsText, { color: theme.text }]}>
                Total: {day.totals.calories} cal {"\u00B7"} {day.totals.protein}
                g protein
              </Text>
            </View>
          </View>
        ))}

      {expanded && (
        <PressableScale
          style={[styles.addBtn, { backgroundColor: theme.text }]}
          onPress={() => {
            onTap?.("add_plan");
            onAction?.({ type: "add_meal_plan", plan: block.days });
          }}
          accessibilityRole="button"
          accessibilityLabel="Add to meal plan"
        >
          <Text style={[styles.addBtnText, { color: theme.backgroundRoot }]}>
            Add to Meal Plan
          </Text>
        </PressableScale>
      )}
    </View>
  );
});

export default MealPlanCard;

const styles = StyleSheet.create({
  container: { marginTop: 8, overflow: "hidden" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
  },
  title: { fontFamily: FontFamily.semiBold, fontSize: 14, fontWeight: "600" },
  day: { paddingHorizontal: 12, paddingBottom: 8 },
  dayLabel: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  meal: { paddingVertical: 4 },
  mealType: {
    fontFamily: FontFamily.regular,
    fontSize: 10,
    textTransform: "capitalize",
  },
  mealTitle: { fontFamily: FontFamily.medium, fontSize: 13, fontWeight: "500" },
  mealMeta: { fontFamily: FontFamily.regular, fontSize: 11 },
  totals: { borderTopWidth: 1, paddingTop: 6, marginTop: 4 },
  totalsText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    fontWeight: "600",
  },
  addBtn: {
    margin: 12,
    borderRadius: 8,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    fontWeight: "600",
  },
});
