import React from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/Chip";
import { KitText, StringSlider, type ExpandCardPart } from "@/components/kit";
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
import { MAIN_PART } from "./save-card-parts";
import { dayChipLabel, mealChipLabel } from "./write-card-utils";

const MEALS: WriteCardMealType[] = ["breakfast", "lunch", "dinner", "snack"];
const DAYS: WriteCardDay[] = ["today", "yesterday"];

interface Props {
  payload: FoodCardPayload;
  edits: FoodCardEdits;
  onEdit: (e: FoodCardEdits) => void;
}

/** A single food's slider goes up to at least this, for room to add. */
const SLIDER_LEAST = 6;
/** The most of one food, whatever it came with. */
const COUNT_MAX = 20;

/** A counter for each food; one food by itself can have a slider. */
function foodRows({ payload, edits, onEdit }: Props, slider: boolean) {
  const counts = foodCounts(payload, edits);
  const [only] = payload.items;
  const caption = (item: typeof only) =>
    `${Math.round(item.perUnit.calories)} cal per ${item.unitLabel}`;
  // It stops at 1: leaving out the only food is the same as not logging it.
  if (slider && payload.items.length === 1 && only.count > 0) {
    return (
      <>
        <StringSlider
          label={only.name}
          value={counts[0]}
          min={1}
          max={Math.min(COUNT_MAX, Math.max(SLIDER_LEAST, only.count * 2))}
          step={1}
          onChange={(n) => onEdit({ ...edits, counts: [n] })}
        />
        <KitText variant="caption">{caption(only)}</KitText>
      </>
    );
  }
  return (
    <>
      {payload.items.map((item, i) => (
        <CardStepperRow
          key={`${item.name}-${i}`}
          label={item.name}
          caption={caption(item)}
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
    </>
  );
}

/** The day and the meal, for a food typed or from a photo. */
function whenRows({ payload, edits, onEdit }: Props) {
  const meal = edits.mealType ?? payload.mealType;
  const day = edits.day ?? payload.day;
  return (
    <>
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
    </>
  );
}

/** "Meal", for either food card. */
export function mealPart(props: Props): ExpandCardPart {
  return {
    id: "meal",
    title: "Meal",
    count: mealChipLabel(props.edits.mealType ?? props.payload.mealType),
    content: whenRows(props),
  };
}

/** A typed food's parts: how many of each, then which meal. */
export function foodParts(props: Props): ExpandCardPart[] {
  const kept = foodCounts(props.payload, props.edits).filter((n) => n > 0);
  return [
    {
      ...MAIN_PART.food,
      count: String(kept.length),
      content: foodRows(props, true),
    },
    mealPart(props),
  ];
}

/** The same controls all at once. Nothing draws it: the card uses `foodParts`. */
export function FoodWriteCard(props: Props) {
  return (
    <View>
      {foodRows(props, false)}
      {whenRows(props)}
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
