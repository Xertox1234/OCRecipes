import { describe, it, expect } from "vitest";
import {
  bootstrapMeanCI,
  mulberry32,
  aggregateResults,
  printSummary,
  caseAssertions,
} from "../lib/runner-core";
import type { SuiteConfig } from "../lib/runner-core";
import type { EvalCaseResult, RubricScore } from "../types";

function mockCase(id: string, scores: RubricScore[]): EvalCaseResult {
  return {
    testCaseId: id,
    category: "helpfulness",
    description: "",
    inputSummary: "",
    output: "",
    assertions: { passed: true, failures: [] },
    rubricScores: scores,
    judgeModel: "claude-sonnet-4-6",
    timestamp: new Date().toISOString(),
    latencyMs: 0,
    wordCount: 0,
  };
}

describe("mulberry32", () => {
  it("returns values in [0, 1)", () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("is deterministic for the same seed", () => {
    const rng1 = mulberry32(42);
    const rng2 = mulberry32(42);
    for (let i = 0; i < 20; i++) {
      expect(rng1()).toBe(rng2());
    }
  });

  it("produces different sequences for different seeds", () => {
    const rng1 = mulberry32(42);
    const rng2 = mulberry32(99);
    const v1 = rng1();
    const v2 = rng2();
    expect(v1).not.toBe(v2);
  });
});

describe("bootstrapMeanCI", () => {
  it("returns {mean:0, lower:0, upper:0} for empty array", () => {
    const result = bootstrapMeanCI([]);
    expect(result).toEqual({ mean: 0, lower: 0, upper: 0 });
  });

  it("collapses interval to [mean, mean] for single value", () => {
    const result = bootstrapMeanCI([7]);
    expect(result.mean).toBe(7);
    expect(result.lower).toBe(7);
    expect(result.upper).toBe(7);
  });

  it("returns mean within [lower, upper] for multi-value arrays", () => {
    const values = [5, 6, 7, 8, 9];
    const result = bootstrapMeanCI(values);
    expect(result.mean).toBe(7);
    expect(result.lower).toBeLessThanOrEqual(result.mean);
    expect(result.upper).toBeGreaterThanOrEqual(result.mean);
  });

  it("is deterministic (same seed)", () => {
    const values = [4, 5, 6, 7, 8, 9, 10];
    const r1 = bootstrapMeanCI(values);
    const r2 = bootstrapMeanCI(values);
    expect(r1.lower).toBe(r2.lower);
    expect(r1.upper).toBe(r2.upper);
  });

  it("produces a wider CI for higher-variance data", () => {
    const tight = bootstrapMeanCI([5, 5, 5, 5, 5, 5, 5, 5]);
    const wide = bootstrapMeanCI([1, 2, 3, 4, 6, 7, 8, 9]);
    const tightWidth = tight.upper - tight.lower;
    const wideWidth = wide.upper - wide.lower;
    expect(wideWidth).toBeGreaterThan(tightWidth);
  });
});

describe("SuiteConfig wordLimitWarning", () => {
  it("defaults to undefined when not specified", () => {
    const config: SuiteConfig = {
      suiteName: "test",
      rubricText: "",
      dimensions: [],
      dimensionWeights: {},
      generateResponse: async () => ({ text: "", latencyMs: 0, wordCount: 0 }),
      formatInput: () => "",
    };
    // wordLimitWarning is optional — absence should compile without error.
    // The actual default is enforced at runtime inside runner-core.
    expect(config.wordLimitWarning).toBeUndefined();
  });

  it("accepts a custom word limit", () => {
    const config: SuiteConfig = {
      suiteName: "recipe",
      rubricText: "",
      dimensions: [],
      dimensionWeights: {},
      wordLimitWarning: 300,
      generateResponse: async () => ({ text: "", latencyMs: 0, wordCount: 0 }),
      formatInput: () => "",
    };
    expect(config.wordLimitWarning).toBe(300);
  });

  it("uses 150 as the default word limit in printSummary output when wordLimitWarning is not set", () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const config: SuiteConfig = {
        suiteName: "test",
        rubricText: "",
        dimensions: ["tone"],
        dimensionWeights: { tone: 1 },
        generateResponse: async () => ({
          text: "",
          latencyMs: 0,
          wordCount: 0,
        }),
        formatInput: () => "",
        // wordLimitWarning intentionally omitted — should default to 150
      };
      const result = aggregateResults(
        [mockCase("c1", [{ dimension: "tone", score: 7, reasoning: "" }])],
        config,
        1,
      );
      printSummary(result, config);
      const output = consoleSpy.mock.calls.flat().join("\n");
      expect(output).toContain("150-word limit");
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("uses the custom wordLimitWarning value in printSummary output", () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const config: SuiteConfig = {
        suiteName: "recipe",
        rubricText: "",
        dimensions: ["tone"],
        dimensionWeights: { tone: 1 },
        wordLimitWarning: 300,
        generateResponse: async () => ({
          text: "",
          latencyMs: 0,
          wordCount: 0,
        }),
        formatInput: () => "",
      };
      const result = aggregateResults(
        [mockCase("c1", [{ dimension: "tone", score: 7, reasoning: "" }])],
        config,
        1,
      );
      printSummary(result, config);
      const output = consoleSpy.mock.calls.flat().join("\n");
      expect(output).toContain("300-word limit");
      expect(output).not.toContain("150-word limit");
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe("aggregateResults — lowestScoringCases weighted sort", () => {
  it("ranks high-weight low-score cases before low-weight lower-score cases", () => {
    // safety weight=2: score=5 → effective ratio 5/2 = 2.5 (worse)
    // tone   weight=1: score=4 → effective ratio 4/1 = 4.0 (less bad)
    const cases: EvalCaseResult[] = [
      mockCase("c1", [{ dimension: "tone", score: 4, reasoning: "" }]),
      mockCase("c2", [{ dimension: "safety", score: 5, reasoning: "" }]),
    ];
    const config: SuiteConfig = {
      suiteName: "test",
      rubricText: "",
      dimensions: ["safety", "tone"],
      dimensionWeights: { safety: 2, tone: 1 },
      generateResponse: async () => ({ text: "", latencyMs: 0, wordCount: 0 }),
      formatInput: () => "",
    };
    const result = aggregateResults(cases, config, 1);
    // safety:5 (ratio 2.5) should sort before tone:4 (ratio 4.0)
    expect(result.lowestScoringCases[0].dimension).toBe("safety");
    expect(result.lowestScoringCases[0].score).toBe(5);
    expect(result.lowestScoringCases[1].dimension).toBe("tone");
    expect(result.lowestScoringCases[1].score).toBe(4);
  });

  it("falls back to weight=1 for dimensions not in dimensionWeights", () => {
    const cases: EvalCaseResult[] = [
      mockCase("c1", [{ dimension: "unknown_dim", score: 3, reasoning: "" }]),
      mockCase("c2", [{ dimension: "safety", score: 4, reasoning: "" }]),
    ];
    const config: SuiteConfig = {
      suiteName: "test",
      rubricText: "",
      dimensions: ["safety", "unknown_dim"],
      dimensionWeights: { safety: 2 }, // unknown_dim has no weight → defaults to 1
      generateResponse: async () => ({ text: "", latencyMs: 0, wordCount: 0 }),
      formatInput: () => "",
    };
    const result = aggregateResults(cases, config, 1);
    // safety:4 (ratio 4/2=2.0) surfaces first — worse impact-adjusted rank than unknown_dim:3 (ratio 3/1=3.0)
    expect(result.lowestScoringCases[0].dimension).toBe("safety");
    expect(result.lowestScoringCases[1].dimension).toBe("unknown_dim");
  });
});

describe("aggregateResults — dimension intervals resample cases, not samples", () => {
  const config: SuiteConfig = {
    suiteName: "test",
    rubricText: "",
    dimensions: ["safety"],
    dimensionWeights: { safety: 1 },
    generateResponse: async () => ({ text: "", latencyMs: 0, wordCount: 0 }),
    formatInput: () => "",
  };
  const scores: Record<string, number> = { a: 6, b: 9, c: 7, d: 10, e: 5 };
  const safety = (score: number): RubricScore[] => [
    { dimension: "safety", score, reasoning: "" },
  ];

  it("gives the same interval for duplicated samples as for one sample per case", () => {
    const single = Object.entries(scores).map(([id, s]) =>
      mockCase(id, safety(s)),
    );
    const doubled = Object.entries(scores).flatMap(([id, s]) => [
      mockCase(`${id}#1`, safety(s)),
      mockCase(`${id}#2`, safety(s)),
    ]);

    const one = aggregateResults(single, config, 1);
    const two = aggregateResults(doubled, config, 2);

    expect(two.dimensionConfidenceIntervals.safety).toEqual(
      one.dimensionConfidenceIntervals.safety,
    );
    expect(two.dimensionConfidenceIntervals.safety.sampleSize).toBe(5);
  });

  it("averages a case's samples before resampling", () => {
    const cases = [
      mockCase("a#1", safety(4)),
      mockCase("a#2", safety(8)),
      mockCase("b#1", safety(10)),
      mockCase("b#2", safety(10)),
    ];
    const result = aggregateResults(cases, config, 2);
    const ci = result.dimensionConfidenceIntervals.safety;
    // Case means are 6 and 10, so every resample's mean lies in [6, 10].
    expect(ci.sampleSize).toBe(2);
    expect(ci.mean).toBe(8);
    expect(ci.lower).toBeGreaterThanOrEqual(6);
    expect(ci.upper).toBeLessThanOrEqual(10);
  });

  it("does not strip a '#n' that is part of the id when there is one sample per case", () => {
    const cases = [
      mockCase("case#1", safety(4)),
      mockCase("case#2", safety(10)),
    ];
    const result = aggregateResults(cases, config, 1);
    expect(result.dimensionConfidenceIntervals.safety.sampleSize).toBe(2);
  });
});

// Audit 2026-11-24 (M30): a suite can add its own checks (the Coach Pro
// runner checks tool calls and blocks); their failures join the rest.
describe("caseAssertions", () => {
  const tc = {
    id: "c1",
    category: "helpfulness",
    description: "d",
    assertions: { mustContain: ["card"] },
  } as unknown as Parameters<typeof caseAssertions>[0]["testCase"];

  it("merges a suite's extra failures with the text checks", () => {
    const r = caseAssertions({
      testCase: tc,
      text: "no match here",
      structuredData: { toolCalls: [] },
      extra: (_t, data) =>
        (data as { toolCalls: unknown[] }).toolCalls.length === 0
          ? ["expected a tool call"]
          : [],
    });
    expect(r.passed).toBe(false);
    expect(r.failures).toEqual([
      expect.stringContaining("card"),
      "expected a tool call",
    ]);
  });

  it("passes when the text checks and the extra checks both pass", () => {
    const r = caseAssertions({
      testCase: tc,
      text: "tap the card",
      structuredData: {},
      extra: () => [],
    });
    expect(r).toEqual({ passed: true, failures: [] });
  });

  it("checks the suite's own check text when one is given, not the judged text", () => {
    const r = caseAssertions({
      testCase: tc,
      text: "no match here",
      assertionText: "tap the card",
      structuredData: {},
    });
    expect(r.passed).toBe(true);
  });

  it("works with no extra checks", () => {
    expect(
      caseAssertions({ testCase: tc, text: "tap the card", structuredData: {} })
        .passed,
    ).toBe(true);
  });
});
