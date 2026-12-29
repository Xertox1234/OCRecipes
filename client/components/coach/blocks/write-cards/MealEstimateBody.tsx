/**
 * Coach v2 meal estimate, redrawn in Line stage 4: the parts of a meal
 * photo's food card. The foods as chips to take out what isn't there, how
 * much was eaten, the cooking-oil question, and the meal. Its row gives the
 * calories as a range (a photo can't show everything: `saveCardRow`). Save
 * and Undo stay the food card's own (WriteCard). Specs:
 * docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md and
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 6.
 */
import React from "react";

import {
  Chip,
  ChoiceChips,
  KitText,
  Row,
  StringSlider,
  type Choice,
  type ExpandCardPart,
} from "@/components/kit";
import { foodCounts } from "@shared/lib/coach-write-card-math";
import { PORTION_STEPS, type CookingOil } from "@shared/lib/meal-estimate";
import type {
  FoodCardEdits,
  FoodCardPayload,
} from "@shared/schemas/coach-write-cards";
import { mealPart } from "./FoodWriteCard";
import {
  portionSpoken,
  portionText,
  portionWord,
  toggleFood,
} from "./meal-estimate-utils";
import { MAIN_PART } from "./save-card-parts";

const OIL_CHOICES: Choice<CookingOil>[] = [
  { value: "none", label: "None" },
  { value: "little", label: "A little" },
  { value: "lot", label: "A lot" },
];

interface Props {
  payload: FoodCardPayload;
  edits: FoodCardEdits;
  onEdit: (e: FoodCardEdits) => void;
}

export function mealEstimateParts(props: Props): ExpandCardPart[] {
  const { payload, edits, onEdit } = props;
  const counts = foodCounts(payload, edits);
  const portion = edits.portion ?? 1;
  return [
    {
      ...MAIN_PART.food,
      count: String(counts.filter((n) => n > 0).length),
      content: (
        <>
          <KitText variant="secondary">
            {"Tap anything that isn't there"}
          </KitText>
          <Row wrap>
            {payload.items.map((item, i) => (
              <Chip
                key={`${item.name}-${i}`}
                label={item.name}
                selected={counts[i] > 0}
                // The chip reads "selected" itself; only a food left out
                // says so.
                accessibilityLabel={
                  counts[i] > 0 ? item.name : `${item.name}, left out`
                }
                onPress={() =>
                  onEdit({ ...edits, counts: toggleFood(payload, edits, i) })
                }
              />
            ))}
          </Row>
        </>
      ),
    },
    {
      id: "portion",
      title: "How much",
      count: portionText(portion),
      content: (
        <StringSlider
          label="How much you ate"
          value={portion}
          min={PORTION_STEPS[0]}
          max={PORTION_STEPS[PORTION_STEPS.length - 1]}
          step={0.25}
          format={portionText}
          labels={portionWord}
          spoken={portionSpoken}
          onChange={(next) => onEdit({ ...edits, portion: next })}
        />
      ),
    },
    {
      id: "oil",
      title: "Oil or butter",
      count: OIL_CHOICES.find((c) => c.value === edits.cookingOil)?.label,
      content: (
        <ChoiceChips
          label="Cooked in oil or butter?"
          choices={OIL_CHOICES}
          selected={edits.cookingOil ?? null}
          onChange={(oil) => onEdit({ ...edits, cookingOil: oil })}
        />
      ),
    },
    mealPart(props),
  ];
}
