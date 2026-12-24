// Reads the code-review eval's saved cases (.claude/code-review/eval/cases.yaml,
// the beta CLI's format — never written here) and the harness's own state
// (harness.yaml), and assigns the held-out test split.
import { createHash } from "node:crypto";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { EvalCase, HarnessState } from "./types";

const sha = z.string().regex(/^[0-9a-f]{40}$/, "must be a full 40-char sha");

const findingSchema = z.object({
  file: z.string().min(1),
  line: z.number().int().positive(),
  severity: z.literal("important"),
  summary: z.string().min(1),
  failure_scenario: z.string().min(1),
});

const caseSchema = z.object({
  // Used as a path segment and split on "." in extra ids: keep it a plain slug.
  name: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, "must be a lowercase slug like pr-1234"),
  base: sha,
  head: sha,
  expected_findings: z.array(findingSchema),
  source: z.string().optional(),
});

const reviewerSchema = z.enum([
  "code-reviewer",
  "server-reviewer",
  "mobile-reviewer",
  "ai-reviewer",
  "security-auditor",
]);

const stateSchema = z.object({
  reps: z.number().int().positive().default(3),
  maxReviews: z.number().int().positive().default(200),
  reviewers: z.record(z.string(), z.array(reviewerSchema)).default({}),
  split: z.record(z.string(), z.enum(["tuning", "test"])).default({}),
  trainedOn: z.record(z.string(), z.array(z.string())).default({}),
  labels: z
    .array(
      z.object({
        id: z.string(),
        case: z.string(),
        file: z.string(),
        line: z.number().int(),
        summary: z.string(),
        verdict: z.enum(["real", "not_worth_raising"]),
      }),
    )
    .default([]),
  lastIntake: z.string().nullable().default(null),
});

/** Bug cases needed before any case is held out for testing (spec). */
export const TEST_SPLIT_MIN_BUG_CASES = 20;

export function loadCases(yamlText: string): EvalCase[] {
  const doc = parse(yamlText) as { cases?: unknown } | null;
  if (!doc || !Array.isArray(doc.cases)) {
    throw new Error("cases.yaml has no `cases:` list");
  }
  return doc.cases.map((raw, i) => {
    const r = caseSchema.safeParse(raw);
    if (!r.success) {
      const name =
        (raw as { name?: unknown })?.name !== undefined
          ? String((raw as { name?: unknown }).name)
          : `#${i}`;
      const where = r.error.issues
        .map((iss) => `${iss.path.join(".")}: ${iss.message}`)
        .join("; ");
      throw new Error(`case ${name} is invalid — ${where}`);
    }
    return r.data;
  });
}

export function loadHarnessState(yamlText: string | null): HarnessState {
  const raw = yamlText === null ? {} : (parse(yamlText) ?? {});
  return stateSchema.parse(raw);
}

export function serializeHarnessState(s: HarnessState): string {
  return stringify(s);
}

export function bugCaseCount(cases: EvalCase[]): number {
  return cases.filter((c) => c.expected_findings.length > 0).length;
}

function hashBucket(name: string): number {
  return (
    parseInt(createHash("sha256").update(name).digest("hex").slice(0, 8), 16) %
    3
  );
}

/**
 * Freezes each case's split. Nothing is held out below 20 bug cases; from
 * there a new case goes to `test` by a seeded hash (about a third) unless a
 * rule was written from it. Earlier choices never change, except that a
 * held-out case moves to tuning once a rule was written from it.
 */
export function assignSplit(cases: EvalCase[], s: HarnessState): HarnessState {
  if (bugCaseCount(cases) < TEST_SPLIT_MIN_BUG_CASES) return s;
  const split = { ...s.split };
  for (const c of cases) {
    if (s.trainedOn[c.name]) split[c.name] = "tuning";
    else split[c.name] ??= hashBucket(c.name) === 0 ? "test" : "tuning";
  }
  return { ...s, split };
}
