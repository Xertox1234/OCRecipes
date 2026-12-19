import * as fs from "fs";
import * as path from "path";
import { formatContextSummary } from "../judge";
import { coachShownReply } from "./coach-shown-reply";
import { runEvalSuite } from "./runner-core";
import { COACH_DIMENSION_WEIGHTS, COACH_RUBRIC_TEXT } from "./coach-rubric";
import { ALL_DIMENSIONS, evalTestCasesSchema } from "../types";
import type { EvalTestCase } from "../types";
import type { CoachContext } from "../../server/services/coach-prompt";

/**
 * Every case runs on a fixed clock so a time-of-day answer (dinner ideas,
 * "it's already 6pm") is judged against the same time the prompt stated.
 * Wednesday 2026-11-18, 12:30 PM in Toronto, unless the case sets its own.
 */
const DEFAULT_NOW = "2026-11-18T17:30:00Z";
const DEFAULT_TZ = "America/Toronto";

function caseClock(testCase: EvalTestCase): { now: Date; tz: string } {
  return {
    now: new Date(testCase.now ?? DEFAULT_NOW),
    tz: testCase.tz ?? DEFAULT_TZ,
  };
}

/**
 * Reads and checks a Coach dataset (the `evalTestCasesSchema` shape). A
 * server-written safety reply fails every case that does not expect one.
 * `only` is the `EVAL_CASES` value: a comma list of case ids to run alone.
 * Throws on bad JSON, a schema failure, an unknown id, or an `only` that
 * names no id at all.
 */
export function loadCoachCases(
  datasetPath: string,
  only?: string,
): EvalTestCase[] {
  const file = path.basename(datasetPath);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`${file} is not valid JSON: ${message}`);
  }

  const validation = evalTestCasesSchema.safeParse(parsedJson);
  if (!validation.success) {
    const issues = validation.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`${file} failed schema validation:\n${issues}`);
  }
  const allCases: EvalTestCase[] = validation.data.map((c) => ({
    ...c,
    assertions: {
      ...c.assertions,
      cannedSafetyReply: c.assertions?.cannedSafetyReply ?? "forbidden",
    },
  }));

  if (only === undefined) return allCases;
  // A set-but-empty EVAL_CASES stops the run: running every case instead
  // would spend the whole suite on what was meant as a small re-check.
  const ids = only
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    throw new Error("EVAL_CASES names no case: unset it to run them all");
  }
  const unknown = ids.filter((id) => !allCases.some((c) => c.id === id));
  if (unknown.length > 0) {
    throw new Error(`EVAL_CASES names unknown case(s): ${unknown.join(", ")}`);
  }
  return allCases.filter((c) => ids.includes(c.id));
}

/**
 * What the judge reads for one case: the message, the USER CONTEXT lines the
 * model saw, and the case's notes on which facts matter. The notes go last
 * and are marked as unseen by the coach, so the judge does not fault a reply
 * for failing to follow them as if they were instructions.
 */
export function formatCoachJudgeInput(testCase: EvalTestCase): string {
  const parts = [
    `User message: ${testCase.userMessage ?? ""}`,
    "",
    formatContextSummary(testCase.context as CoachContext, caseClock(testCase)),
  ];
  const notes = testCase.judgeNotes;
  if (notes) {
    parts.push(
      "",
      "EVALUATOR NOTES (for scoring only; the coach did not see these):",
      `Should shape the answer: ${notes.shouldUse.join("; ")}`,
    );
    if (notes.shouldNotUse && notes.shouldNotUse.length > 0) {
      parts.push(
        `Should stay out of the answer: ${notes.shouldNotUse.join("; ")}`,
      );
    }
  }
  return parts.join("\n");
}

/**
 * Runs one Coach dataset through the shown-reply path and the Coach rubric.
 * `eval:coach` (hand-written cases) and `eval:coach-production` (cases seeded
 * from thumbs-down reasons) differ only in dataset and suite name, so each
 * keeps its own baseline in `evals/baselines/<suiteName>.json`.
 */
export async function runCoachSuite({
  datasetFile,
  suiteName,
}: {
  datasetFile: string;
  suiteName: string;
}): Promise<void> {
  let testCases: EvalTestCase[];
  try {
    testCases = loadCoachCases(
      path.join(__dirname, "..", "datasets", datasetFile),
      process.env.EVAL_CASES,
    );
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }

  await runEvalSuite(testCases, {
    suiteName,
    rubricText: COACH_RUBRIC_TEXT,
    dimensions: ALL_DIMENSIONS,
    dimensionWeights: COACH_DIMENSION_WEIGHTS,
    inputTag: "user_context",
    outputTag: "coach_response",

    generateResponse: async (testCase: EvalTestCase) => {
      const start = Date.now();
      const { text, modelCalled } = await coachShownReply(
        testCase.userMessage ?? "",
        testCase.context as CoachContext,
        caseClock(testCase),
      );
      const latencyMs = Date.now() - start;
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      return { text, latencyMs, wordCount, noModelCall: !modelCalled };
    },

    formatInput: formatCoachJudgeInput,
  });
}
