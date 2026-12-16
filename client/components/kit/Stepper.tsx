import React from "react";

import { CardStepper } from "@/components/coach/blocks/write-cards/CardStepper";
import { formatStat } from "./display-utils";
import { stepBy } from "./input-utils";

interface StepperProps {
  /** What is counted, for screen readers ("Servings"). */
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Unit after the number ("g", "servings"). */
  unit?: string;
  onChange: (next: number) => void;
}

/**
 * − value + with a step size. Reuses today's write-card stepper (44pt
 * targets, one adjustable control for screen readers, a detent haptic per
 * step) and adds decimal steps and a unit.
 */
export function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: StepperProps) {
  const decimals = step % 1 === 0 ? 0 : String(step).split(".")[1].length;
  const shown = formatStat(value, decimals);
  return (
    <CardStepper
      name={label}
      value={value}
      min={min}
      max={max}
      onChange={onChange}
      next={(v, d) => stepBy(v, d, min, max, step)}
      display={unit ? `${shown} ${unit}` : shown}
    />
  );
}
