import { normalizeQuantityToDecimal } from "@shared/lib/quantity";

// ── Title Case ──────────────────────────────────────────────────────────────

const LOWERCASE_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "but",
  "or",
  "for",
  "nor",
  "on",
  "at",
  "to",
  "in",
  "of",
  "with",
  "by",
  "from",
]);

// A character whose uppercase is longer ("ß" → "SS", "ﬁ" → "FI") stays as is:
// the next pass would lowercase the extra letter and change the title again.
function capitalizeFirst(word: string): string {
  const first = word.charAt(0);
  const upper = first.toUpperCase();
  return (upper.length === 1 ? upper : first) + word.slice(1);
}

export function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return trimmed;
  return trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) =>
      i === 0 || !LOWERCASE_WORDS.has(word) ? capitalizeFirst(word) : word,
    )
    .join(" ");
}

// ── Description ─────────────────────────────────────────────────────────────

export function normalizeDescription(
  desc: string | null | undefined,
): string | null {
  if (!desc || !desc.trim()) return null;
  let result = desc.trim();
  result = result.charAt(0).toUpperCase() + result.slice(1);
  if (!/[.!?]$/.test(result)) {
    result += ".";
  }
  return result;
}

// ── Difficulty ──────────────────────────────────────────────────────────────

const DIFFICULTY_MAP: Record<string, string> = {
  easy: "Easy",
  simple: "Easy",
  beginner: "Easy",
  medium: "Medium",
  moderate: "Medium",
  intermediate: "Medium",
  hard: "Hard",
  difficult: "Hard",
  advanced: "Hard",
  expert: "Hard",
};

export function normalizeDifficulty(
  difficulty: string | null | undefined,
): string | null {
  if (!difficulty) return null;
  const key = difficulty.toLowerCase().trim();
  return Object.hasOwn(DIFFICULTY_MAP, key) ? DIFFICULTY_MAP[key] : null;
}

// ── Instructions ────────────────────────────────────────────────────────────

// The `(?!\d)` keeps a decimal quantity: "2.5 cups" is not step "2." + "5 cups".
const STEP_PREFIX_RE = /^\s*(?:\d+[.)](?!\d)\s*|step\s+\d+[:.]\s*)/i;

// Strip every leading prefix ("1. 2. Mix"), not just the first, so a second
// pass finds none to remove.
function stripStepPrefixes(step: string): string {
  let rest = step;
  let prev: string;
  do {
    prev = rest;
    rest = rest.replace(STEP_PREFIX_RE, "");
  } while (rest !== prev);
  return rest;
}

export function normalizeInstructions(
  instructions: string[] | null | undefined,
): string[] {
  if (!instructions) return [];
  return instructions
    .map((step) => stripStepPrefixes(step).trim())
    .filter((step) => step.length > 0)
    .map((step) => step.charAt(0).toUpperCase() + step.slice(1));
}

// ── Units ───────────────────────────────────────────────────────────────────

const UNIT_MAP: Record<string, string> = {
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tbsp: "tbsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tsp: "tsp",
  ounce: "oz",
  ounces: "oz",
  oz: "oz",
  pound: "lb",
  pounds: "lb",
  lb: "lb",
  lbs: "lb",
  cup: "cup",
  cups: "cup",
  gram: "g",
  grams: "g",
  g: "g",
  kilogram: "kg",
  kilograms: "kg",
  kg: "kg",
  milliliter: "ml",
  milliliters: "ml",
  ml: "ml",
  liter: "l",
  liters: "l",
  l: "l",
};

export function normalizeUnit(unit: string | null | undefined): string {
  if (!unit) return "";
  const lower = unit.toLowerCase().trim();
  return Object.hasOwn(UNIT_MAP, lower) ? UNIT_MAP[lower] : lower;
}

// ── Ingredients ─────────────────────────────────────────────────────────────

// The name starts with a non-space character, so a run of spaces has only
// one reading and a failed match cannot retry them (CodeQL js/polynomial-redos).
export const MEASUREMENT_RE =
  /^(\d+(?:\/\d+)?(?:\.\d+)?)\s+(tablespoons?|tbsp|teaspoons?|tsp|ounces?|oz|pounds?|lbs?|cups?|grams?|g|kg|ml|l)\s+(\S.*)$/i;

export interface IngredientInput {
  name: string;
  quantity: string;
  unit: string;
}

export function normalizeIngredient(ing: IngredientInput): IngredientInput {
  let { name, quantity, unit } = ing;

  // If quantity is empty, try to extract measurement from the name field.
  // Match the normalised name — the text a second pass sees — so leading
  // whitespace or case folding cannot defer the extraction to that pass.
  if (!quantity.trim() && !unit.trim()) {
    const match = normalizeTitle(name).match(MEASUREMENT_RE);
    if (match) {
      quantity = match[1];
      unit = match[2];
      name = match[3];
    }
  }

  const trimmedQuantity = quantity.trim();

  return {
    name: normalizeTitle(name),
    quantity: normalizeQuantityToDecimal(trimmedQuantity) ?? trimmedQuantity,
    unit: normalizeUnit(unit),
  };
}

// ── Recipe fields (aggregate) ─────────────────────────────────────────────────

interface RawIngredient {
  name: string;
  quantity?: string | null;
  unit?: string | null;
}

export interface RecipeFieldsInput {
  title?: string;
  description?: string | null;
  difficulty?: string | null;
  instructions?: string[] | null;
  ingredients?: RawIngredient[] | null;
}

export interface NormalizedRecipeFields {
  title?: string;
  description?: string | null;
  difficulty?: string | null;
  instructions?: string[] | null;
  ingredients?: IngredientInput[];
}

/**
 * Normalize the common recipe fields in one place. Pure function over a plain
 * object — no Express/req coupling. Only the keys present in the input appear in
 * the output, so the result is spread-friendly and preserves each caller's
 * presence semantics (e.g. an absent `instructions` stays absent rather than
 * becoming `[]`). `title` follows the same presence-guard pattern as the other
 * four fields — a partial update (e.g. a difficulty-only edit) may omit it.
 *
 * Callers retain their own post-normalization fallback policy (`?? ""`,
 * `?? original`, store `null`) — the helper centralizes the normalization, not
 * the per-caller fallback.
 */
export function normalizeRecipeFields(
  data: RecipeFieldsInput,
): NormalizedRecipeFields {
  const result: NormalizedRecipeFields = {};

  if ("title" in data && data.title != null) {
    result.title = normalizeTitle(data.title);
  }
  if ("description" in data) {
    result.description = normalizeDescription(data.description);
  }
  if ("difficulty" in data) {
    result.difficulty = normalizeDifficulty(data.difficulty);
  }
  if ("instructions" in data) {
    result.instructions =
      data.instructions == null
        ? data.instructions
        : normalizeInstructions(data.instructions);
  }
  if ("ingredients" in data && data.ingredients != null) {
    result.ingredients = data.ingredients.map((ing) =>
      normalizeIngredient({
        name: ing.name,
        quantity: ing.quantity ?? "",
        unit: ing.unit ?? "",
      }),
    );
  }

  return result;
}
