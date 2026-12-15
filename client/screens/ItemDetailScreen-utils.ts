/** A nutrient string from the API ("12.5", "", null) as grams; anything unusable is 0. */
export function toGrams(value?: string | null): number {
  const n = value ? parseFloat(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

type MacroInput = {
  protein?: string | null;
  carbs?: string | null;
  fat?: string | null;
};

export type MacroSplitEntry = {
  label: "Protein" | "Carbs" | "Fat";
  /** false when the item has no value at all, so the UI shows "—" rather than "0 g". */
  known: boolean;
  grams: number;
  a11yLabel: string;
};

/** Protein, carbs and fat for the summary card's split bar and legend. */
export function getMacroSplit(item: MacroInput): {
  macros: MacroSplitEntry[];
  total: number;
} {
  const macros = (
    [
      ["Protein", item.protein],
      ["Carbs", item.carbs],
      ["Fat", item.fat],
    ] as const
  ).map(([label, value]) => {
    const known = !!value;
    const grams = toGrams(value);
    return {
      label,
      known,
      grams,
      a11yLabel: known
        ? `${label}, ${Math.round(grams)} grams`
        : `${label}, unknown`,
    };
  });
  return { macros, total: macros.reduce((sum, m) => sum + m.grams, 0) };
}

type OtherNutrientInput = {
  fiber?: string | null;
  sugar?: string | null;
  sodium?: string | null;
};

/**
 * The facts list under the summary card. Protein, carbs and fat already lead
 * the card, so the list carries only the rest, and only those with a value.
 */
export function getOtherNutrients(item: OtherNutrientInput) {
  return [
    { label: "Fiber", value: item.fiber, unit: "g" },
    { label: "Sugar", value: item.sugar, unit: "g" },
    { label: "Sodium", value: item.sodium, unit: "mg" },
  ].filter(
    (n): n is { label: string; value: string; unit: string } => !!n.value,
  );
}
