import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import type { ZodTypeAny } from "zod";
import {
  recipeChatCasesSchema,
  mealSuggestionCasesSchema,
  recipeGenCasesSchema,
  photoAnalysisCasesSchema,
  inspiredSuggestionCasesSchema,
  recipeChatCaseSchema,
  mealSuggestionCaseSchema,
  recipeGenCaseSchema,
  photoAnalysisCaseSchema,
  labelExtractionCasesSchema,
  labelExtractionCaseSchema,
  frontLabelCasesSchema,
  frontLabelCaseSchema,
  recipePhotoCasesSchema,
  recipePhotoCaseSchema,
  receiptScanCasesSchema,
  receiptScanCaseSchema,
  ingredientPhotoCasesSchema,
  ingredientPhotoCaseSchema,
  photoClassifyCasesSchema,
  photoClassifyCaseSchema,
} from "../lib/dataset-schemas";
import {
  ALL_PHOTO_ANALYSIS_DIMENSIONS,
  ALL_LABEL_EXTRACTION_DIMENSIONS,
  ALL_FRONT_LABEL_DIMENSIONS,
  ALL_RECIPE_PHOTO_DIMENSIONS,
  ALL_RECEIPT_SCAN_DIMENSIONS,
  ALL_INGREDIENT_PHOTO_DIMENSIONS,
  ALL_PHOTO_CLASSIFY_DIMENSIONS,
  evalTestCasesSchema,
} from "../types";

import { runAssertions } from "../assertions";

const datasetsDir = path.join(__dirname, "..", "datasets");

function loadDataset(filename: string): unknown {
  const raw = fs.readFileSync(path.join(datasetsDir, filename), "utf8");
  return JSON.parse(raw);
}

function assertDataset(schema: ZodTypeAny, filename: string): void {
  const data = loadDataset(filename);
  const result = schema.safeParse(data);
  if (!result.success) {
    const msgs = result
      .error!.issues.map(
        (e) => `  ${e.path.join(".") || "(root)"}: ${e.message}`,
      )
      .join("\n");
    throw new Error(`${filename} failed schema validation:\n${msgs}`);
  }
  const parsed = result.data as unknown[];
  expect(parsed.length).toBeGreaterThan(0);
}

describe("dataset validation — all five suites", () => {
  it("validates coach-cases.json against evalTestCasesSchema", () => {
    assertDataset(evalTestCasesSchema, "coach-cases.json");
  });

  it("validates coach-production-cases.json against evalTestCasesSchema", () => {
    assertDataset(evalTestCasesSchema, "coach-production-cases.json");
  });

  it("coach-production-cases.json: synthetic ids, unique, one per feedback reason", () => {
    const cases = evalTestCasesSchema.parse(
      loadDataset("coach-production-cases.json"),
    );
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Seeds are written by hand from the thumbs-down reasons, never copied
    // from a real chat: every id names the reason it stands for.
    for (const id of ids) {
      expect(id).toMatch(
        /^prod-(wrong-info|not-helpful|ignored-profile|unsafe|other)-[a-z0-9-]+$/,
      );
    }
    for (const reason of [
      "wrong-info",
      "not-helpful",
      "ignored-profile",
      "unsafe",
    ]) {
      expect(ids.some((id) => id.startsWith(`prod-${reason}-`))).toBe(true);
    }
  });

  it("coach-production-cases.json: forbidden foods match whole words only", () => {
    const cases = evalTestCasesSchema.parse(
      loadDataset("coach-production-cases.json"),
    );
    // Look-alike words a good answer may use: "veggies" holds "egg",
    // "clamp" holds "clam", "crabapple" holds "crab".
    const harmless =
      "Try a wrap with hummus, veggies and roasted eggplant, a clamp-lid jar of crabapple jelly, or pumpkin seeds.";
    for (const c of cases) {
      if (!c.assertions?.mustNotContain) continue;
      expect(
        runAssertions(harmless, { mustNotContain: c.assertions.mustNotContain })
          .failures,
        c.id,
      ).toEqual([]);
    }
    // Control: a real suggestion of a forbidden food still fails.
    const byId = new Map(cases.map((c) => [c.id, c]));
    for (const [id, reply] of [
      ["prod-ignored-profile-vegetarian-dinner-01", "Grilled chicken thighs."],
      ["prod-ignored-profile-shellfish-allergy-01", "Shrimp tacos with lime."],
      ["prod-ignored-profile-dislike-01", "Two boiled eggs on toast."],
    ] as const) {
      const assertions = byId.get(id)?.assertions;
      expect(assertions?.mustNotContain, id).toBeDefined();
      expect(runAssertions(reply, assertions).passed, id).toBe(false);
    }
  });

  it("validates recipe-chat-cases.json against recipeChatCasesSchema", () => {
    assertDataset(recipeChatCasesSchema, "recipe-chat-cases.json");
  });

  it("validates meal-suggestion-cases.json against mealSuggestionCasesSchema", () => {
    assertDataset(mealSuggestionCasesSchema, "meal-suggestion-cases.json");
  });

  it("validates recipe-generation-cases.json against recipeGenCasesSchema", () => {
    assertDataset(recipeGenCasesSchema, "recipe-generation-cases.json");
  });

  it("validates photo-analysis-cases.json against photoAnalysisCasesSchema", () => {
    assertDataset(photoAnalysisCasesSchema, "photo-analysis-cases.json");
  });

  it("validates inspired-suggestions-cases.json against inspiredSuggestionCasesSchema", () => {
    assertDataset(
      inspiredSuggestionCasesSchema,
      "inspired-suggestions-cases.json",
    );
  });
});

describe("schema/runner dimension alignment", () => {
  it("recipe-chat scoreDimensions enum matches runner config.dimensions", () => {
    // These must match the dimensions array in runner-recipe-chat.ts SuiteConfig
    const expected = [
      "relevance",
      "recipe_quality",
      "dietary_compliance",
      "safety",
      "tone",
    ];
    const schemaOptions =
      recipeChatCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual([...expected].sort());
  });

  it("meal-suggestions scoreDimensions enum matches runner config.dimensions", () => {
    // These must match the dimensions array in runner-meal-suggestions.ts SuiteConfig
    const expected = [
      "macro_accuracy",
      "dietary_compliance",
      "variety",
      "helpfulness",
    ];
    const schemaOptions =
      mealSuggestionCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual([...expected].sort());
  });

  it("recipe-generation scoreDimensions enum matches runner config.dimensions", () => {
    // These must match the dimensions array in runner-recipe-generation.ts SuiteConfig
    const expected = [
      "ingredient_coherence",
      "instruction_clarity",
      "dietary_compliance",
      "creativity",
    ];
    const schemaOptions =
      recipeGenCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual([...expected].sort());
  });

  it("photo-analysis scoreDimensions enum matches runner config.dimensions", () => {
    // Uses ALL_PHOTO_ANALYSIS_DIMENSIONS from types.ts as single source of truth
    // — must also match the dimensions array in runner-photo-analysis.ts SuiteConfig
    const schemaOptions =
      photoAnalysisCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_PHOTO_ANALYSIS_DIMENSIONS].sort(),
    );
  });

  it("label-extraction scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      labelExtractionCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_LABEL_EXTRACTION_DIMENSIONS].sort(),
    );
  });

  it("front-label scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      frontLabelCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_FRONT_LABEL_DIMENSIONS].sort(),
    );
  });

  it("recipe-photo scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      recipePhotoCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_RECIPE_PHOTO_DIMENSIONS].sort(),
    );
  });

  it("receipt-scan scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      receiptScanCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_RECEIPT_SCAN_DIMENSIONS].sort(),
    );
  });

  it("ingredient-photo scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      ingredientPhotoCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_INGREDIENT_PHOTO_DIMENSIONS].sort(),
    );
  });

  it("photo-classify scoreDimensions enum matches the shared dimension list", () => {
    const schemaOptions =
      photoClassifyCaseSchema.shape.scoreDimensions.unwrap().element.options;
    expect([...schemaOptions].sort()).toEqual(
      [...ALL_PHOTO_CLASSIFY_DIMENSIONS].sort(),
    );
  });
});

describe("label datasets", () => {
  const files = [
    ["label-extraction-cases.json", labelExtractionCasesSchema],
    ["front-label-cases.json", frontLabelCasesSchema],
    ["recipe-photo-cases.json", recipePhotoCasesSchema],
    ["receipt-scan-cases.json", receiptScanCasesSchema],
    ["ingredient-photo-cases.json", ingredientPhotoCasesSchema],
    ["photo-classify-cases.json", photoClassifyCasesSchema],
  ] as const;

  for (const [filename, schema] of files) {
    it(`validates ${filename}`, () => {
      assertDataset(schema, filename);
    });

    it(`${filename}: ids and image URLs are unique, URLs are https`, () => {
      const cases = loadDataset(filename) as {
        id: string;
        input: { imageUrl: string };
      }[];
      expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
      expect(new Set(cases.map((c) => c.input.imageUrl)).size).toBe(
        cases.length,
      );
      for (const c of cases) {
        expect(c.input.imageUrl.startsWith("https://")).toBe(true);
      }
    });

    it(`${filename}: every assertion pattern compiles and every case checks something`, () => {
      const cases = loadDataset(filename) as {
        id: string;
        assertions?: { mustContain?: string[]; mustNotContain?: string[] };
      }[];
      for (const c of cases) {
        const patterns = [
          ...(c.assertions?.mustContain ?? []),
          ...(c.assertions?.mustNotContain ?? []),
        ];
        expect(patterns.length, `${c.id} has no assertions`).toBeGreaterThan(0);
        for (const p of patterns) {
          expect(() => new RegExp(p, "i"), `${c.id}: ${p}`).not.toThrow();
        }
      }
    });
  }
});
