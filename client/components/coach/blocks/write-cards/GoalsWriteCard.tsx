import React from "react";
import { View } from "react-native";
import { goalsValues } from "@shared/lib/coach-write-card-math";
import {
  GOAL_LIMITS,
  type GoalKey,
  type GoalsCardEdits,
  type GoalsCardPayload,
} from "@shared/schemas/coach-write-cards";
import { stepFormNumber } from "../form-utils";
import { CardStepper } from "./CardStepper";
import { CardStepperRow } from "./CardStepperRow";

interface Props {
  payload: GoalsCardPayload;
  edits: GoalsCardEdits;
  onEdit: (e: GoalsCardEdits) => void;
}

const LABEL: Record<GoalKey, string> = {
  calories: "Calories",
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
};

const amount = (key: GoalKey, value: number) =>
  `${value.toLocaleString("en-US")} ${key === "calories" ? "cal" : "g"}`;

/**
 * The goals card's controls (Coach roadmap T1): one − / + row per daily goal
 * the Coach proposed, with the goal as it is now underneath. The bounds are
 * the server's too (GOAL_LIMITS); it checks them again at save.
 */
export function GoalsWriteCard({ payload, edits, onEdit }: Props) {
  const values = goalsValues(payload, edits);

  return (
    <View>
      {payload.rows.map((row, i) => (
        <CardStepperRow
          key={row.key}
          tight
          label={LABEL[row.key]}
          caption={
            row.current === null
              ? "Not set yet"
              : `Now ${amount(row.key, row.current)}`
          }
        >
          <CardStepper
            name={LABEL[row.key]}
            value={values[i]}
            min={GOAL_LIMITS[row.key].min}
            max={GOAL_LIMITS[row.key].max}
            next={(v, delta) => stepFormNumber(GOAL_LIMITS[row.key], v, delta)}
            display={amount(row.key, values[i])}
            onChange={(next) => {
              const nextValues = [...values];
              nextValues[i] = next;
              onEdit({ ...edits, values: nextValues });
            }}
          />
        </CardStepperRow>
      ))}
    </View>
  );
}
