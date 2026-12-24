import React from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/Chip";
import { Spacing } from "@/constants/theme";
import { foodCounts } from "@shared/lib/coach-write-card-math";
import type {
  FoodCardEdits,
  FoodCardPayload,
  WriteCardDay,
  WriteCardMealType,
} from "@shared/schemas/coach-write-cards";
import { CardStepper } from "./CardStepper";
import { CardStepperRow } from "./CardStepperRow";
import { dayChipLabel, mealChipLabel } from "./write-card-utils";

const MEALS: WriteCardMealType[] = ["breakfast", "lunch", "dinner", "snack"];
const DAYS: WriteCardDay[] = ["today", "yesterday"];

interface Props {
  payload: FoodCardPayload;
  edits: FoodCardEdits;
  onEdit: (e: FoodCardEdits) => void;
}

/** The food card's controls: a stepper per item, then day and meal chips. */
export function FoodWriteCard({ payload, edits, onEdit }: Props) {
  const counts = foodCounts(payload, edits);
  const meal = edits.mealType ?? payload.mealType;
  const day = edits.day ?? payload.day;

  return (
    <View>
      {payload.items.map((item, i) => (
        <CardStepperRow
          key={`${item.name}-${i}`}
          label={item.name}
          caption={`${Math.round(item.perUnit.calories)} cal per ${item.unitLabel}`}
          divided={i < payload.items.length - 1}
        >
          <CardStepper
            value={counts[i]}
            name={item.name}
            onChange={(n) => {
              const next = [...counts];
              next[i] = n;
              onEdit({ ...edits, counts: next });
            }}
          />
        </CardStepperRow>
      ))}
      {/* Named groups: TalkBack read "Lunch, radio button" with no sign it
          was the meal. iOS Fabric drops a group's label (accepted,
          docs/rules/accessibility.md). */}
      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel="Day"
      >
        {DAYS.map((d) => (
          <Chip
            key={d}
            label={dayChipLabel(d)}
            variant="outline"
            accessibilityRole="radio"
            selected={day === d}
            onPress={() => onEdit({ ...edits, day: d })}
          />
        ))}
      </View>
      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel="Meal"
      >
        {MEALS.map((m) => (
          <Chip
            key={m}
            label={mealChipLabel(m)}
            variant="outline"
            accessibilityRole="radio"
            selected={meal === m}
            onPress={() => onEdit({ ...edits, mealType: m })}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
});
