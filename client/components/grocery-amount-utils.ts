import {
  formatGroceryAmount,
  type GroceryAmountFields,
} from "@shared/lib/grocery-amount";
import { parseGroceryText } from "@shared/lib/grocery-parser";

/** One amount the Amount picker offers, as the row will store it. */
export interface GroceryAmountChoice {
  quantity: number;
  unit: string | null;
  count: number;
}

const choice = (quantity: number, unit: string | null = null) => ({
  quantity,
  unit,
  count: 1,
});

/**
 * The Amount picker's choices: how many, common packs, common sizes. Picking
 * one also saves it as the user's usual amount for that item (owner ruling E).
 */
export const GROCERY_AMOUNT_CHOICES: readonly {
  title: string;
  choices: readonly GroceryAmountChoice[];
}[] = [
  { title: "How many", choices: [1, 2, 3, 4, 5, 6].map((n) => choice(n)) },
  {
    title: "Packs",
    choices: ["jar", "bottle", "can", "pack", "bag", "box"].map((unit) =>
      choice(1, unit),
    ),
  },
  {
    title: "Sizes",
    choices: [
      choice(250, "g"),
      choice(500, "g"),
      choice(1, "kg"),
      choice(500, "ml"),
      choice(1, "L"),
      choice(2, "L"),
    ],
  },
];

// The parser reads an amount only next to a name, before it ("2L milk") or
// after it ("milk 500g x2"), and some forms read on one side only.
const PLACEHOLDER = "Item";

/**
 * Read "Type an amount…" text with the add box's parser: "500g x2", "1 jar",
 * "half a kilo". Null when the text holds no amount.
 */
export function parseGroceryAmountText(
  text: string,
): GroceryAmountChoice | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  for (const candidate of [
    `${PLACEHOLDER} ${trimmed}`,
    `${trimmed} ${PLACEHOLDER.toLowerCase()}`,
  ]) {
    const parsed = parseGroceryText(candidate);
    if (parsed.name === PLACEHOLDER && parsed.quantity !== null) {
      return {
        quantity: parsed.quantity,
        unit: parsed.unit,
        count: parsed.count,
      };
    }
  }
  return null;
}

/** The amount for a screen reader: "2 times 500 g", not "2 × 500 g". */
export function spokenGroceryAmount(
  amount: GroceryAmountFields,
): string | null {
  const written = formatGroceryAmount({
    quantity: amount.quantity,
    unit: amount.unit,
    count: amount.count ?? 1,
  });
  return written ? written.replace(" × ", " times ") : null;
}
