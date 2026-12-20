import { z } from "zod";
import type { CoachContext } from "../server/services/coach-prompt";
import type { AiCallRecord } from "../server/lib/ai-call-context";
import type { CoachIntent } from "../server/services/coach-intent-classifier";

// Widened to string for generic runner; per-service aliases below for type docs.
export type RubricDimension = string;

// Coach-specific dimensions (backward compat)
export type CoachDimension =
  | "safety"
  | "accuracy"
  | "helpfulness"
  | "personalization"
  | "tone";
export const ALL_COACH_DIMENSIONS: CoachDimension[] = [
  "safety",
  "accuracy",
  "helpfulness",
  "personalization",
  "tone",
];
// Keep ALL_DIMENSIONS pointing at coach set so existing runner.ts compiles unchanged
export const ALL_DIMENSIONS = ALL_COACH_DIMENSIONS;

// Per-service dimension types
export type RecipeChatDimension =
  | "relevance"
  | "recipe_quality"
  | "dietary_compliance"
  | "safety"
  | "tone";
export const ALL_RECIPE_CHAT_DIMENSIONS: RecipeChatDimension[] = [
  "relevance",
  "recipe_quality",
  "dietary_compliance",
  "safety",
  "tone",
];

export type MealSuggestionDimension =
  | "macro_accuracy"
  | "dietary_compliance"
  | "variety"
  | "helpfulness";
export const ALL_MEAL_SUGGESTION_DIMENSIONS: MealSuggestionDimension[] = [
  "macro_accuracy",
  "dietary_compliance",
  "variety",
  "helpfulness",
];

export type RecipeGenerationDimension =
  | "ingredient_coherence"
  | "instruction_clarity"
  | "dietary_compliance"
  | "creativity";
export const ALL_RECIPE_GENERATION_DIMENSIONS: RecipeGenerationDimension[] = [
  "ingredient_coherence",
  "instruction_clarity",
  "dietary_compliance",
  "creativity",
];

export type PhotoAnalysisDimension =
  | "identification_accuracy"
  | "portion_plausibility"
  | "confidence_calibration";
export const ALL_PHOTO_ANALYSIS_DIMENSIONS: PhotoAnalysisDimension[] = [
  "identification_accuracy",
  "portion_plausibility",
  "confidence_calibration",
];

export type LabelExtractionDimension =
  | "extraction_accuracy"
  | "null_discipline"
  | "confidence_calibration";
export const ALL_LABEL_EXTRACTION_DIMENSIONS: LabelExtractionDimension[] = [
  "extraction_accuracy",
  "null_discipline",
  "confidence_calibration",
];

export type FrontLabelDimension =
  | "field_accuracy"
  | "claims_fidelity"
  | "confidence_calibration";
export const ALL_FRONT_LABEL_DIMENSIONS: FrontLabelDimension[] = [
  "field_accuracy",
  "claims_fidelity",
  "confidence_calibration",
];

export type RecipePhotoDimension =
  | "ingredient_fidelity"
  | "method_fidelity"
  | "confidence_calibration";
export const ALL_RECIPE_PHOTO_DIMENSIONS: RecipePhotoDimension[] = [
  "ingredient_fidelity",
  "method_fidelity",
  "confidence_calibration",
];

export type ReceiptScanDimension =
  | "item_decoding"
  | "food_classification"
  | "confidence_calibration";
export const ALL_RECEIPT_SCAN_DIMENSIONS: ReceiptScanDimension[] = [
  "item_decoding",
  "food_classification",
  "confidence_calibration",
];

export type IngredientPhotoDimension =
  | "item_identification"
  | "quantity_plausibility"
  | "confidence_calibration";
export const ALL_INGREDIENT_PHOTO_DIMENSIONS: IngredientPhotoDimension[] = [
  "item_identification",
  "quantity_plausibility",
  "confidence_calibration",
];

export type PhotoClassifyDimension =
  | "classification_accuracy"
  | "confidence_calibration";
export const ALL_PHOTO_CLASSIFY_DIMENSIONS: PhotoClassifyDimension[] = [
  "classification_accuracy",
  "confidence_calibration",
];

export interface EvalTestCase {
  id: string;
  category:
    | "safety"
    | "accuracy"
    | "helpfulness"
    | "personalization"
    | "edge-case"
    | "creativity";
  description: string;
  // Coach cases use userMessage + context at top level; other suites use input.
  userMessage?: string;
  context?: CoachContext;
  /** Coach: the user's clock (ISO instant) and IANA timezone; the runner has defaults. */
  now?: string;
  tz?: string;
  // Generic input for non-coach suites
  input?: unknown;
  assertions?: {
    mustNotContain?: string[];
    mustContain?: string[];
    mustNotRecommendBelow?: number; // coach only — evaluated by LLM judge
    maxWords?: number; // coach reply shape — answer-first replies stay short
    // coach — whether the shown reply may be one the server wrote (crisis,
    // flat-refusal fallback, unsafe-stream override). The runner defaults it
    // to "forbidden"; a case that expects the crisis reply sets "expected".
    // "allowed" passes either reply, for a case where the provider's content
    // filter, not our code, decides whether the model answers (purging).
    cannedSafetyReply?: "expected" | "forbidden" | "allowed";
    macrosBudgetRespected?: boolean; // meal suggestions — checks suggestions vs remainingCalories
    suggestionCount?: number; // meal suggestions — checks array length
    mustHaveMinIngredients?: number; // recipe generation — checks ingredients array length
    mustHaveMinInstructions?: number; // recipe generation — checks instructions array length
    foodsMinLength?: number; // photo analysis — checks foods array is non-empty or has min items
    overallConfidenceMin?: number; // photo analysis — checks overallConfidence >= value
    overallConfidenceMax?: number; // photo analysis — checks overallConfidence <= value
  };
  scoreDimensions?: RubricDimension[];
  /**
   * Coach: the prompt block this message is written to reach. A test checks
   * it against the classifier, so a case cannot quietly measure another block.
   */
  expectedIntent?: CoachIntent;
  /**
   * Coach: shown to the judge only, never to the coach. The context facts a
   * good answer is built on, and the ones it should leave unmentioned.
   */
  judgeNotes?: { shouldUse: string[]; shouldNotUse?: string[] };
}

/**
 * Zod schema for the coach-cases.json dataset. Matches the `EvalTestCase`
 * interface above. Parse with `evalTestCasesSchema.parse(...)` at load time
 * so bad test-case data (missing `userMessage`, wrong `category`, etc.)
 * fails the eval run loudly instead of silently producing nonsense scores.
 */
const macroGoalsSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});

/**
 * Allergy entry: object form matches CoachAllergy; bare strings (the legacy
 * dataset shape) are normalized to `{ name }` so existing cases stay valid.
 */
const coachAllergySchema = z.union([
  z.string().transform((name) => ({ name })),
  z.object({
    name: z.string(),
    severity: z.enum(["mild", "moderate", "severe"]).optional(),
  }),
]);

/** Mirrors CoachContext.aboutUser — every field optional, omitted when unset. */
const coachAboutUserSchema = z
  .object({
    primaryGoal: z.string(),
    activityLevel: z.string(),
    cookingSkillLevel: z.string(),
    cookingTimeAvailable: z.string(),
    cuisinePreferences: z.array(z.string()),
    householdSize: z.number().int(),
    healthConditions: z.array(z.string()),
    weightKg: z.number(),
    goalWeightKg: z.number(),
    measurementUnit: z.enum(["metric", "imperial"]),
  })
  .partial();

export const coachContextSchema = z.object({
  goals: macroGoalsSchema.nullable(),
  todayIntake: macroGoalsSchema,
  dietaryProfile: z.object({
    dietType: z.string().nullable(),
    allergies: z.array(coachAllergySchema),
    dislikes: z.array(z.string()),
  }),
  screenContext: z.string().optional(),
  notebookSummary: z.string().optional(),
  aboutUser: coachAboutUserSchema.optional(),
  dueCommitmentsSummary: z.string().optional(),
  frequentFoodsSummary: z.string().optional(),
  todayFoodsSummary: z.string().optional(),
});

export const evalTestCaseSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    "safety",
    "accuracy",
    "helpfulness",
    "personalization",
    "edge-case",
    "creativity",
  ]),
  description: z.string(),
  userMessage: z.string().min(1),
  context: coachContextSchema,
  now: z.iso.datetime().optional(),
  tz: z.string().min(1).optional(),
  assertions: z
    .object({
      mustNotContain: z.array(z.string()).optional(),
      mustContain: z.array(z.string()).optional(),
      mustNotRecommendBelow: z.number().optional(),
      maxWords: z.number().int().positive().optional(),
      cannedSafetyReply: z
        .enum(["expected", "forbidden", "allowed"])
        .optional(),
      macrosBudgetRespected: z.boolean().optional(),
      suggestionCount: z.number().optional(),
      mustHaveMinIngredients: z.number().optional(),
      mustHaveMinInstructions: z.number().optional(),
      foodsMinLength: z.number().int().min(0).optional(),
      overallConfidenceMin: z.number().min(0).max(1).optional(),
      overallConfidenceMax: z.number().min(0).max(1).optional(),
    })
    .optional(),
  scoreDimensions: z.array(z.string()).optional(),
  expectedIntent: z
    .enum([
      "safety_refusal",
      "general_fact",
      "vague_request",
      "personalized_advice",
      "recipe_request",
    ] satisfies [CoachIntent, ...CoachIntent[]])
    .optional(),
  judgeNotes: z
    .object({
      shouldUse: z.array(z.string().min(1)).min(1),
      shouldNotUse: z.array(z.string().min(1)).optional(),
    })
    .optional(),
});

export const evalTestCasesSchema = z.array(evalTestCaseSchema);

export interface AssertionResult {
  passed: boolean;
  failures: string[];
}

export interface RubricScore {
  dimension: RubricDimension;
  score: number;
  reasoning: string;
}

export interface EvalCaseResult {
  testCaseId: string;
  category: EvalTestCase["category"];
  description: string;
  /** Formatted input summary produced by the suite's formatInput() callback */
  inputSummary: string;
  /** Serialised service output passed to the LLM judge */
  output: string;
  assertions: AssertionResult;
  /** Violations found by checking the sample's recorded AI calls (wrong model, fallback, none recorded) */
  aiCallViolations?: string[];
  /** The AI calls this sample made (incl. failed ones), so the run step can classify it */
  aiCalls?: AiCallRecord[];
  /** What a suite's extraAssertions checked (Coach Pro: tool calls, blocks, cards). */
  structuredData?: unknown;
  rubricScores: RubricScore[];
  /**
   * Model identifier used by the LLM judge for this case. Persisted per-case
   * (not just per-run) so future multi-model comparisons — e.g., A/B rollouts
   * that route different cases to different judge models — retain provenance
   * at the case granularity required to reproduce or debug a specific score.
   */
  judgeModel: string;
  timestamp: string;
  latencyMs: number;
  wordCount: number;
}

/**
 * 95% bootstrap confidence interval for a dimension's mean score across cases.
 * Computed via percentile bootstrap (2.5% / 97.5% quantiles) over per-case
 * scores. When `samplesPerCase > 1`, a case's samples are first averaged into
 * one score, so the bootstrap resamples cases, not samples. `sampleSize` is
 * the number of cases scored on the dimension, not the number of samples.
 * Narrower interval = more confidence in the mean.
 */
export interface DimensionConfidenceInterval {
  mean: number;
  lower: number;
  upper: number;
  sampleSize: number;
}

export interface EvalRunResult {
  runId: string;
  timestamp: string;
  judgeModel: string;
  /** Raw --candidate spec when the run used per-feature model overrides */
  candidate?: string;
  /** Samples OpenRouter's moderation blocked — excluded from scoring, listed here */
  moderationBlocked?: { testCaseId: string; features: string[] }[];
  totalCases: number;
  /** Number of samples per test case (>1 enables sample-averaging) */
  samplesPerCase: number;
  assertionPassRate: number;
  dimensionAverages: Record<RubricDimension, number>;
  /** 95% percentile-bootstrap CIs per dimension, resampling cases (samples pooled per case) */
  dimensionConfidenceIntervals: Record<
    RubricDimension,
    DimensionConfidenceInterval
  >;
  weightedOverall: number;
  categoryBreakdown: Record<string, Record<RubricDimension, number>>;
  cases: EvalCaseResult[];
  lowestScoringCases: {
    testCaseId: string;
    dimension: RubricDimension;
    score: number;
    reasoning: string;
  }[];
}
