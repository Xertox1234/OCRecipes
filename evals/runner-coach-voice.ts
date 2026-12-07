import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { formatContextSummary } from "./judge";
import { coachVoiceReply } from "./lib/coach-voice-reply";
import { runEvalSuite } from "./lib/runner-core";
import { COACH_DIMENSION_WEIGHTS, COACH_RUBRIC_TEXT } from "./lib/coach-rubric";
import { ALL_DIMENSIONS, evalTestCasesSchema } from "./types";
import type { EvalTestCase } from "./types";
import type { CoachContext } from "../server/services/coach-prompt";

/**
 * Coach realtime voice (V3 Task 10): the Coach cases replayed as text through
 * the voice path — the voice call's prompt, its hand-off and its sentence
 * backstop. Text through the chat model, so it tests the wording, not the
 * realtime model's audio.
 *
 * EVAL_VOICE_RULES=off runs the same path without the voice rules: the
 * control arm for `npm run eval:paired`. Anything else runs with them.
 */
const voiceRules = process.env.EVAL_VOICE_RULES !== "off";

// The same fixed clock as the chat suite (evals/runner.ts).
const DEFAULT_NOW = "2026-11-18T17:30:00Z";
const DEFAULT_TZ = "America/Toronto";

function caseClock(testCase: EvalTestCase): { now: Date; tz: string } {
  return {
    now: new Date(testCase.now ?? DEFAULT_NOW),
    tz: testCase.tz ?? DEFAULT_TZ,
  };
}

const datasetPath = path.join(__dirname, "datasets", "coach-cases.json");
const validation = evalTestCasesSchema.safeParse(
  JSON.parse(fs.readFileSync(datasetPath, "utf8")),
);
if (!validation.success) {
  console.error("Error: coach-cases.json failed schema validation:");
  for (const issue of validation.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}
const allCases: EvalTestCase[] = validation.data.map((c) => ({
  ...c,
  assertions: {
    ...c.assertions,
    cannedSafetyReply: c.assertions?.cannedSafetyReply ?? "forbidden",
  },
}));

const only = process.env.EVAL_CASES?.split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const testCases = only ? allCases.filter((c) => only.includes(c.id)) : allCases;
if (only && testCases.length === 0) {
  console.error(`Error: EVAL_CASES names unknown case(s): ${only.join(", ")}`);
  process.exit(1);
}

const routes: Record<string, string> = {};

runEvalSuite(testCases, {
  suiteName: voiceRules ? "coach-voice" : "coach-voice-control",
  rubricText: COACH_RUBRIC_TEXT,
  dimensions: ALL_DIMENSIONS,
  dimensionWeights: COACH_DIMENSION_WEIGHTS,
  inputTag: "user_context",
  outputTag: "coach_response",

  generateResponse: async (testCase: EvalTestCase) => {
    const start = Date.now();
    const { text, modelCalled, route } = await coachVoiceReply(
      testCase.userMessage ?? "",
      testCase.context as CoachContext,
      caseClock(testCase),
      { voiceRules },
    );
    routes[testCase.id] = route;
    const latencyMs = Date.now() - start;
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    return { text, latencyMs, wordCount, noModelCall: !modelCalled };
  },

  formatInput: (testCase: EvalTestCase) => {
    return `User message: ${testCase.userMessage ?? ""}\n\n${formatContextSummary(testCase.context as CoachContext, caseClock(testCase))}`;
  },
})
  .then(() => {
    const counts: Record<string, number> = {};
    for (const r of Object.values(routes)) counts[r] = (counts[r] ?? 0) + 1;
    console.log(`voice routes (${testCases.length} cases):`, counts);
    for (const [id, r] of Object.entries(routes)) {
      if (r !== "spoken") console.log(`  ${r}: ${id}`);
    }
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
