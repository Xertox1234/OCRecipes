/**
 * Coach v2 meal estimate (Phase 3, PR 4): a meal photo's food card drawn as
 * an estimate. The calories as a range (a photo can't show everything), the
 * foods as chips to take out what isn't there, a portion ruler for how much
 * was eaten, and the cooking-oil question. Save and Undo stay the food
 * card's own (WriteCard). Spec:
 * docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import React from "react";
import { View } from "react-native";

import {
  Button,
  Chip,
  ChoiceChips,
  KitText,
  PortionRuler,
  Row,
  Stack,
  type Choice,
} from "@/components/kit";
import { foodCounts } from "@shared/lib/coach-write-card-math";
import {
  PORTION_STEPS,
  mealEstimateRange,
  type CookingOil,
} from "@shared/lib/meal-estimate";
import type {
  FoodCardEdits,
  FoodCardPayload,
} from "@shared/schemas/coach-write-cards";
import { portionText, rangeText, toggleFood } from "./meal-estimate-utils";

const OIL_CHOICES: Choice<CookingOil>[] = [
  { value: "none", label: "None" },
  { value: "little", label: "A little" },
  { value: "lot", label: "A lot" },
];

interface Props {
  payload: FoodCardPayload;
  edits: FoodCardEdits;
  onEdit: (e: FoodCardEdits) => void;
  /** "Just curious": fold the card without logging. */
  onCurious: () => void;
}

export function MealEstimateBody({ payload, edits, onEdit, onCurious }: Props) {
  const counts = foodCounts(payload, edits);
  const range = rangeText(mealEstimateRange(payload, edits));
  const nothing = counts.every((c) => c === 0);
  const portion = edits.portion ?? 1;

  return (
    <Stack gap="md">
      <View
        accessible
        accessibilityLabel={
          nothing
            ? "Nothing selected"
            : `About ${range.spoken}, estimated from your photo`
        }
      >
        <KitText variant="caption">Estimated from your photo</KitText>
        <KitText variant="title">
          {nothing ? "Nothing selected" : `About ${range.text}`}
        </KitText>
      </View>

      <Stack gap="xs">
        <KitText variant="secondary">{"Tap anything that isn't there"}</KitText>
        <Row wrap>
          {payload.items.map((item, i) => (
            <Chip
              key={`${item.name}-${i}`}
              label={item.name}
              selected={counts[i] > 0}
              // The chip reads "selected" itself; only a food left out says so.
              accessibilityLabel={
                counts[i] > 0 ? item.name : `${item.name}, left out`
              }
              onPress={() =>
                onEdit({ ...edits, counts: toggleFood(payload, edits, i) })
              }
            />
          ))}
        </Row>
      </Stack>

      <PortionRuler
        label="How much you ate"
        value={portion}
        min={PORTION_STEPS[0]}
        max={PORTION_STEPS[PORTION_STEPS.length - 1]}
        step={0.25}
        majorEvery={2}
        format={portionText}
        formatMajor={(v) => `${v}×`}
        onChange={(next) => onEdit({ ...edits, portion: next })}
      />

      <Stack gap="xs">
        {/* The radio group reads the question itself. */}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <KitText variant="secondary">Cooked in oil or butter?</KitText>
        </View>
        <ChoiceChips
          label="Cooked in oil or butter?"
          choices={OIL_CHOICES}
          selected={edits.cookingOil ?? null}
          onChange={(oil) => onEdit({ ...edits, cookingOil: oil })}
        />
      </Stack>

      <Button variant="ghost" size="compact" onPress={onCurious}>
        Just curious
      </Button>
    </Stack>
  );
}
