import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { Chip } from "@/components/Chip";
import type { ExpandCardPart } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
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
import { planShoppingPreview } from "./write-card-utils";

interface Props {
  payload: PlanCardPayload;
  edits: PlanCardEdits;
  onEdit: (e: PlanCardEdits) => void;
}

const SHOPPING_LABEL = "Also add the shopping to my grocery list";
const COMBINED_SHOPPING_LABEL = "Add the shopping for these meals";

/** Each meal is one row that opens: other dishes to pick, and Remove. */
function PlanMeals({ payload, edits, onEdit }: Props) {
  const haptics = useHaptics();
  const [openRow, setOpenRow] = useState<number | null>(null);
  const n = payload.rows.length;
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
      {payload.rows.map((row, i) => (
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
      ))}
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
    content: <PlanMeals {...props} />,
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

/** The same controls all at once. Nothing draws it: the card uses `planParts`. */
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
  shopping: { marginTop: Spacing.xs, paddingTop: Spacing.xs },
  note: { marginTop: Spacing.xs },
  picker: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
});
