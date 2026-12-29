import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import type { ExpandCardPart } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { Spacing } from "@/constants/theme";
import type {
  PlanCardEdits,
  PlanCardPayload,
} from "@shared/schemas/coach-write-cards";
import {
  planKept,
  planShoppingNames,
  planShoppingOn,
} from "@shared/lib/coach-write-card-math";
import { CardCheckRow } from "./CardCheckRow";
import { PlanMealRow } from "./PlanMealRow";
import { MAIN_PART } from "./save-card-parts";
import { rowDivider } from "./WriteCardShell";
import {
  mealChipLabel,
  planDayLabel,
  planShoppingPreview,
} from "./write-card-utils";

interface Props {
  payload: PlanCardPayload;
  edits: PlanCardEdits;
  onEdit: (e: PlanCardEdits) => void;
}

const SHOPPING_LABEL = "Also add the shopping to my grocery list";
const COMBINED_SHOPPING_LABEL = "Add the shopping for these meals";

/**
 * A row per day with Swap (two or three alternatives, picked in place) and
 * Remove. In the new home each meal is one row that opens (`PlanMealRow`).
 */
function PlanMeals({
  payload,
  edits,
  onEdit,
  home,
}: Props & { home?: boolean }) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const [openRow, setOpenRow] = useState<number | null>(null);
  const n = payload.rows.length;
  const { shopping } = payload;
  const removed = payload.rows.map((_, i) => edits.removed?.[i] ?? false);
  const chosen = payload.rows.map((_, i) => edits.chosen?.[i] ?? null);

  const setRemoved = (i: number, value: boolean) => {
    const next = [...removed];
    next[i] = value;
    if (openRow === i) setOpenRow(null);
    onEdit({ ...edits, removed: next });
  };
  const choose = (i: number, alt: number | null) => {
    const next = [...chosen];
    next[i] = alt;
    haptics.selection();
    setOpenRow(null);
    onEdit({ ...edits, chosen: next });
  };

  return (
    <View>
      {payload.rows.map((row, i) => {
        if (home) {
          return (
            <PlanMealRow
              key={`${row.plannedDate}-${row.mealType}-${i}`}
              row={row}
              chosen={chosen[i]}
              removed={removed[i]}
              open={openRow === i}
              divided={i < n - 1}
              onToggle={() => setOpenRow(openRow === i ? null : i)}
              onChoose={(alt) => choose(i, alt)}
              onRemove={(value) => setRemoved(i, value)}
            />
          );
        }
        const pick = chosen[i];
        const recipe =
          pick != null && row.alternatives[pick]
            ? row.alternatives[pick]
            : row.recipe;
        const day = `${planDayLabel(row.plannedDate)} · ${mealChipLabel(row.mealType)}`;
        const options = [row.recipe, ...row.alternatives];
        return (
          <View
            key={`${row.plannedDate}-${row.mealType}-${i}`}
            style={[
              styles.row,
              (i < n - 1 || shopping) && rowDivider(theme.border),
            ]}
          >
            <View style={removed[i] ? styles.removed : undefined}>
              <ThemedText type="caption" style={{ color: theme.textSecondary }}>
                {day}
              </ThemedText>
              <ThemedText type="body">{recipe.title}</ThemedText>
              <ThemedText type="caption" style={{ color: theme.textSecondary }}>
                {recipe.calories} cal · {recipe.protein} g protein
              </ThemedText>
              {row.alreadyPlanned ? (
                <ThemedText
                  type="caption"
                  style={{ color: theme.textSecondary }}
                >
                  {`Already planned: ${row.alreadyPlanned}`}
                </ThemedText>
              ) : null}
            </View>
            <View style={styles.actions}>
              {removed[i] ? (
                <Button
                  variant="ghost"
                  size="compact"
                  onSecondary
                  onPress={() => setRemoved(i, false)}
                  accessibilityLabel={`Add back ${recipe.title}`}
                >
                  Add back
                </Button>
              ) : (
                <>
                  {row.alternatives.length > 0 ? (
                    <Button
                      variant="ghost"
                      size="compact"
                      onSecondary
                      onPress={() => setOpenRow(openRow === i ? null : i)}
                      accessibilityLabel={`Swap ${recipe.title}`}
                      expanded={openRow === i}
                    >
                      Swap
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="compact"
                    onSecondary
                    onPress={() => setRemoved(i, true)}
                    accessibilityLabel={`Remove ${recipe.title}`}
                  >
                    Remove
                  </Button>
                </>
              )}
            </View>
            {openRow === i && !removed[i] ? (
              <Animated.View
                entering={reducedMotion ? undefined : FadeIn}
                style={styles.picker}
                accessibilityRole="radiogroup"
                accessibilityLabel={`Alternatives for ${recipe.title}`}
              >
                {options.map((o, oi) => {
                  const altIndex = oi === 0 ? null : oi - 1;
                  return (
                    <Chip
                      key={`${o.source}-${o.id}`}
                      label={`${o.title}, ${o.calories} cal`}
                      variant="outline"
                      accessibilityRole="radio"
                      selected={pick === altIndex}
                      onPress={() => choose(i, altIndex)}
                    />
                  );
                })}
              </Animated.View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * One tick for the user's latest list, or (Coach roadmap A1, when the user
 * asked for the list too) a section that starts ticked, names what the kept
 * meals need and lets the user pick the list.
 */
function PlanShopping({ payload, edits, onEdit }: Props) {
  const { theme } = useTheme();
  const { shopping } = payload;
  const shoppingOn = planShoppingOn(payload, edits);
  const names = shopping ? planShoppingNames(payload, edits) : [];
  const list = edits.shoppingListId ?? shopping?.defaultListId ?? "new";
  return (
    <View>
      {shopping ? (
        <>
          <CardCheckRow
            label={COMBINED_SHOPPING_LABEL}
            checked={shoppingOn}
            onToggle={() => onEdit({ ...edits, addShopping: !shoppingOn })}
          />
          {shoppingOn ? (
            <>
              {names.length > 0 ? (
                <ThemedText type="small">
                  {planShoppingPreview(names)}
                </ThemedText>
              ) : null}
              <ThemedText
                type="caption"
                style={[styles.note, { color: theme.textSecondary }]}
              >
                Amounts are added up when you save, and what your pantry already
                has is left off.
              </ThemedText>
              <View
                style={styles.picker}
                accessibilityRole="radiogroup"
                accessibilityLabel="Shopping list"
              >
                {shopping.lists.map((l) => (
                  <Chip
                    key={l.id}
                    label={l.title}
                    variant="outline"
                    accessibilityRole="radio"
                    selected={list === l.id}
                    onPress={() => onEdit({ ...edits, shoppingListId: l.id })}
                  />
                ))}
                <Chip
                  label={`New list (${shopping.newListName})`}
                  variant="outline"
                  accessibilityRole="radio"
                  selected={list === "new"}
                  onPress={() => onEdit({ ...edits, shoppingListId: "new" })}
                />
              </View>
            </>
          ) : null}
        </>
      ) : payload.shoppingListId !== null ? (
        <CardCheckRow
          label={SHOPPING_LABEL}
          checked={edits.addShopping ?? false}
          onToggle={() =>
            onEdit({ ...edits, addShopping: !(edits.addShopping ?? false) })
          }
        />
      ) : null}
    </View>
  );
}

/** The new card's parts: the meals, and the shopping when it has any. */
export function planParts(props: Props): ExpandCardPart[] {
  const { payload, edits } = props;
  const meals = {
    ...MAIN_PART.plan,
    count: String(planKept(payload, edits).length),
    content: <PlanMeals {...props} home />,
  };
  if (!payload.shopping && payload.shoppingListId === null) return [meals];
  return [
    meals,
    {
      id: "shopping",
      title: "Shopping",
      count: planShoppingOn(payload, edits) ? "On" : "Off",
      content: <PlanShopping {...props} />,
    },
  ];
}

/** The old Coach's plan card: the same controls, all at once. */
export function PlanWriteCard(props: Props) {
  return (
    <View>
      <PlanMeals {...props} />
      <View style={props.payload.shopping && styles.shopping}>
        <PlanShopping {...props} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: Spacing.sm },
  removed: { opacity: 0.45 },
  shopping: { marginTop: Spacing.xs, paddingTop: Spacing.xs },
  note: { marginTop: Spacing.xs },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Spacing.xs,
  },
  picker: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
});
