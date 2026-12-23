/**
 * Coach v2 Phase 4: one meal on the new home's plan card. A picture, the day
 * and the dish; tapping it opens the other choices and Remove. (Today's Coach
 * keeps the rows in `PlanWriteCard`.) Spec:
 * docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md, 4.
 */
import React, { useEffect, useRef } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn } from "react-native-reanimated";

import { Chip } from "@/components/Chip";
import { FallbackImage } from "@/components/FallbackImage";
import { Button, KitText } from "@/components/kit";
import { stackCardRow } from "@/components/kit/display-utils";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { resolveImageUrl } from "@/lib/query-client";
import type { PlanCardPayload } from "@shared/schemas/coach-write-cards";
import { rowDivider } from "./WriteCardShell";
import { mealChipLabel, planDayLabel } from "./write-card-utils";

interface Props {
  row: PlanCardPayload["rows"][number];
  /** The alternative picked, or null for the Coach's own choice. */
  chosen: number | null;
  removed: boolean;
  open: boolean;
  /** A line under it: more follows. */
  divided: boolean;
  onToggle: () => void;
  onChoose: (alternative: number | null) => void;
  onRemove: (removed: boolean) => void;
}

export function PlanMealRow({
  row,
  chosen,
  removed,
  open,
  divided,
  onToggle,
  onChoose,
  onRemove,
}: Props) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const stacked = stackCardRow(useWindowDimensions().fontScale);

  // A choice, Remove and Add back each take away the button that was pressed:
  // the screen reader goes to the meal. Not when another meal closes this one.
  const mealRef = useRef<ViewInstance>(null);
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    focusForScreenReader(mealRef);
  }, [chosen, removed, open]);
  const choose = (alternative: number | null) => {
    acted.current = true;
    onChoose(alternative);
  };
  const remove = (value: boolean) => {
    acted.current = true;
    onRemove(value);
  };

  const recipe =
    (chosen !== null ? row.alternatives[chosen] : undefined) ?? row.recipe;
  const day = planDayLabel(row.plannedDate);
  const meal = mealChipLabel(row.mealType);
  const calories = `${recipe.calories} cal`;
  const note = row.alreadyPlanned
    ? `Already planned: ${row.alreadyPlanned}`
    : null;
  const words = (
    <View style={styles.fill}>
      <KitText variant="caption">{`${day} · ${meal}`}</KitText>
      <ThemedText type="small" style={styles.strong}>
        {recipe.title}
      </ThemedText>
      {stacked ? <KitText variant="caption">{calories}</KitText> : null}
      {note ? <KitText variant="caption">{note}</KitText> : null}
    </View>
  );
  const picture = stacked ? null : (
    <FallbackImage
      source={{ uri: resolveImageUrl(recipe.imageUrl) }}
      style={styles.picture}
      fallbackIconSize={16}
      accessibilityIgnoresInvertColors
    />
  );

  if (removed) {
    return (
      <View
        style={[
          styles.row,
          stacked && styles.rowStacked,
          divided && rowDivider(theme.border),
        ]}
      >
        <View
          ref={mealRef}
          accessible
          accessibilityLabel={[
            `${day}, ${meal}, ${recipe.title}, removed`,
            note,
          ]
            .filter(Boolean)
            .join(", ")}
          style={[styles.head, !stacked && styles.fill, styles.removed]}
        >
          {picture}
          {words}
        </View>
        <Button
          variant="ghost"
          size="compact"
          onSecondary
          onPress={() => remove(false)}
          accessibilityLabel={`Add back ${recipe.title}`}
        >
          Add back
        </Button>
      </View>
    );
  }
  return (
    <View style={divided && rowDivider(theme.border)}>
      <Pressable
        ref={mealRef}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[`${day}, ${meal}`, recipe.title, calories, note]
          .filter(Boolean)
          .join(", ")}
        accessibilityHint={
          row.alternatives.length > 0
            ? "Shows other choices, and Remove"
            : "Shows Remove"
        }
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        {picture}
        {words}
        {stacked ? null : <KitText variant="secondary">{calories}</KitText>}
        <Feather
          name={open ? "chevron-up" : "chevron-down"}
          size={20}
          color={theme.textSecondary}
          accessible={false}
        />
      </Pressable>
      {open ? (
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn}
          style={styles.panel}
        >
          <KitText variant="caption">{`${recipe.protein} g protein`}</KitText>
          {row.alternatives.length > 0 ? (
            <View
              style={styles.choices}
              accessibilityRole="radiogroup"
              accessibilityLabel={`Choices for ${day}, ${meal}`}
            >
              {[row.recipe, ...row.alternatives].map((o, i) => (
                <Chip
                  key={`${o.source}-${o.id}`}
                  label={`${o.title}, ${o.calories} cal`}
                  accessibilityRole="radio"
                  selected={(chosen ?? -1) === i - 1}
                  onPress={() => choose(i === 0 ? null : i - 1)}
                />
              ))}
            </View>
          ) : null}
          <Button
            variant="ghost"
            size="compact"
            onSecondary
            onPress={() => remove(true)}
            accessibilityLabel={`Remove ${recipe.title}`}
          >
            Remove
          </Button>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  rowStacked: { flexDirection: "column", alignItems: "flex-start" },
  head: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  fill: { flex: 1 },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  removed: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
  picture: { width: 44, height: 44, borderRadius: BorderRadius.xs },
  panel: { gap: Spacing.xs, paddingBottom: Spacing.sm },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
});
