import { describe, it, expect } from "vitest";
import {
  assignSplit,
  bugCaseCount,
  loadCases,
  loadHarnessState,
  serializeHarnessState,
} from "../code-review/cases";
import type { EvalCase } from "../code-review/types";

const A = "a".repeat(40);
const B = "b".repeat(40);

const FIXTURE_CASES_YAML = `
cases:
  - name: pr-1
    base: ${A}
    head: ${B}
    expected_findings:
      - file: x.ts
        line: 3
        severity: important
        summary: >
          one
        failure_scenario: >
          example
    source: fixed in PR 2
  - name: pr-2
    base: ${A}
    head: ${B}
    expected_findings:
      - file: y.ts
        line: 1
        severity: important
        summary: two
        failure_scenario: e
      - file: y.ts
        line: 9
        severity: important
        summary: three
        failure_scenario: e
  - name: pr-3
    base: ${A}
    head: ${B}
    expected_findings: []
`;

const BAD_SHA_YAML = `
cases:
  - name: pr-1
    base: abc123
    head: ${B}
    expected_findings: []
`;

function makeCases(bugs: number, healthy: number, prefix = ""): EvalCase[] {
  const finding = {
    file: "a.ts",
    line: 1,
    severity: "important" as const,
    summary: "s",
    failure_scenario: "f",
  };
  return [
    ...Array.from({ length: bugs }, (_, i) => ({
      name: `${prefix}bug-${i}`,
      base: A,
      head: B,
      expected_findings: [finding],
    })),
    ...Array.from({ length: healthy }, (_, i) => ({
      name: `${prefix}healthy-${i}`,
      base: A,
      head: B,
      expected_findings: [],
    })),
  ];
}

describe("code-review eval cases", () => {
  it("parses the beta cases format", () => {
    const cases = loadCases(FIXTURE_CASES_YAML);
    expect(cases.map((c) => c.name)).toEqual(["pr-1", "pr-2", "pr-3"]);
    expect(cases[2].expected_findings).toEqual([]);
    expect(bugCaseCount(cases)).toBe(2);
  });

  it("rejects a case whose base is not a 40-char sha", () => {
    expect(() => loadCases(BAD_SHA_YAML)).toThrow(/pr-1.*base/);
  });

  it("rejects a case name that is not a plain lowercase slug", () => {
    for (const bad of ["../../x", "pr/1", "pr.1", "PR-1", ""]) {
      const yaml = FIXTURE_CASES_YAML.replace("name: pr-1", `name: "${bad}"`);
      expect(() => loadCases(yaml), bad).toThrow(/invalid/);
    }
  });

  it("defaults harness state when the file is missing", () => {
    expect(loadHarnessState(null)).toMatchObject({
      reps: 3,
      maxReviews: 200,
      labels: [],
      lastIntake: null,
    });
  });

  it("round-trips harness state", () => {
    const s = {
      ...loadHarnessState(null),
      reviewers: { "pr-1": ["code-reviewer" as const] },
    };
    expect(loadHarnessState(serializeHarnessState(s))).toEqual(s);
  });

  it("assigns no test split below 20 bug cases", () => {
    expect(
      Object.values(
        assignSplit(makeCases(19, 19), loadHarnessState(null)).split,
      ),
    ).not.toContain("test");
  });

  it("puts about a third in test from 20 bug cases, never a trained-on case, and keeps earlier choices", () => {
    const cases = makeCases(21, 21);
    const s0 = { ...loadHarnessState(null), trainedOn: { "bug-8": ["x.md"] } };
    const s1 = assignSplit(cases, s0);
    const test = Object.entries(s1.split)
      .filter(([, v]) => v === "test")
      .map(([k]) => k);
    // A seeded hash over 42 names: about a third, give or take sampling
    // spread (these names pick 10, 9 with bug-8 held back).
    expect(test.length).toBeGreaterThanOrEqual(7);
    expect(test.length).toBeLessThanOrEqual(21);
    // bug-8 hashes to the test bucket, so only trainedOn keeps it out.
    expect(test).not.toContain("bug-8");
    expect(
      assignSplit([...cases, ...makeCases(1, 0, "late")], s1).split,
    ).toMatchObject(s1.split);
  });

  it("moves a held-out case to tuning once a rule was written from it", () => {
    const cases = makeCases(21, 21);
    const s1 = assignSplit(cases, loadHarnessState(null));
    expect(s1.split["bug-8"]).toBe("test");
    const s2 = assignSplit(cases, { ...s1, trainedOn: { "bug-8": ["x.md"] } });
    expect(s2.split).toEqual({ ...s1.split, "bug-8": "tuning" });
  });
});
