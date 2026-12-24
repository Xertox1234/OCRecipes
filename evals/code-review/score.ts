// Turns a run's judged reps into scores, compares two runs, and gives the
// verdict on a rule change (spec: before 20 bug cases only drop / not proven yet).
import { TEST_SPLIT_MIN_BUG_CASES } from "./cases";
import type {
  EvalCase,
  HarnessState,
  JudgeExtra,
  RepResult,
  RunRecord,
  Severity,
} from "./types";

export type GroupStats = {
  findings: number;
  caught: number;
  suggestionOnly: number;
  noiseByRep: number[];
  caughtByRep: number[];
  /** Unmatched CRITICAL/WARNING findings on bug cases: reported apart, not noise. */
  bugCaseExtras: number;
};
export type RunSummary = {
  runId: string;
  partial: boolean;
  errors: number;
  /** Planned case × rep pairs with no record: the run stopped early. */
  missing: number;
  tuning: GroupStats;
  test: GroupStats | null;
  perCase: { name: string; caught: number[]; extras: number }[];
};
export type Delta = {
  metric: "caught" | "noise";
  before: number[];
  after: number[];
  beyondChance: boolean;
  direction: "better" | "worse" | "same";
};
export type Comparison = {
  refused: string | null;
  tuning: Delta[];
  test: Delta[] | null;
};

const raised = (s: Severity) => s === "CRITICAL" || s === "WARNING";

function emptyGroup(reps: number): GroupStats {
  return {
    findings: 0,
    caught: 0,
    suggestionOnly: 0,
    noiseByRep: Array<number>(reps).fill(0),
    caughtByRep: Array<number>(reps).fill(0),
    bugCaseExtras: 0,
  };
}

export function summarize(
  run: RunRecord,
  cases: EvalCase[],
  state: HarnessState,
): RunSummary {
  const realLabels = new Set(
    state.labels.filter((l) => l.verdict === "real").map((l) => l.id),
  );
  const isNoise = (e: JudgeExtra) =>
    raised(e.severity) &&
    !(e.same_as_label !== null && realLabels.has(e.same_as_label));

  const inRun = new Set(run.cases);
  const tuning = emptyGroup(run.reps);
  let test: GroupStats | null = null;
  const perCase: RunSummary["perCase"] = [];

  for (const c of cases) {
    if (!inRun.has(c.name)) continue;
    let g = tuning;
    if (state.split[c.name] === "test") {
      test ??= emptyGroup(run.reps);
      g = test;
    }
    const reps = run.results.filter(
      (r): r is Extract<RepResult, { status: "ok" }> =>
        r.case === c.name && r.status === "ok",
    );
    const caughtPerRep = Array<number>(run.reps).fill(0);
    let extras = 0;
    const isBug = c.expected_findings.length > 0;

    for (const r of reps) {
      for (const m of r.matches) {
        if (raised(m.severity)) caughtPerRep[r.rep] += 1;
      }
      const noisy = r.extras.filter(isNoise).length;
      extras += noisy;
      if (isBug) g.bugCaseExtras += noisy;
      else g.noiseByRep[r.rep] += noisy;
    }

    g.findings += c.expected_findings.length;
    c.expected_findings.forEach((_, i) => {
      const hits = reps.flatMap((r) =>
        r.matches.filter((m) => m.expected_index === i),
      );
      const strong = hits.filter((m) => raised(m.severity)).length;
      if (strong > reps.length / 2) g.caught += 1;
      else if (hits.length > reps.length / 2) g.suggestionOnly += 1;
    });
    caughtPerRep.forEach((n, rep) => (g.caughtByRep[rep] += n));
    perCase.push({ name: c.name, caught: caughtPerRep, extras });
  }

  const errors = run.results.filter((r) => r.status === "error").length;
  const skipped = run.sample === null && cases.some((c) => !inRun.has(c.name));
  const recorded = new Set(run.results.map((r) => `${r.case}\u0000${r.rep}`));
  let missing = 0;
  for (const name of run.cases) {
    for (let rep = 0; rep < run.reps; rep++) {
      if (!recorded.has(`${name}\u0000${rep}`)) missing += 1;
    }
  }
  return {
    runId: run.id,
    partial: errors > 0 || missing > 0 || skipped,
    errors,
    missing,
    tuning,
    test,
    perCase,
  };
}

export type MissedFinding = {
  case: string;
  index: number;
  file: string;
  line: number;
  summary: string;
  raisedReps: number;
  suggestionReps: number;
  reps: number;
};

/**
 * The tuning findings `summarize` did not count as caught, for reading why the
 * reviewers miss. Held-out test cases are never listed: their findings must
 * stay unseen by whoever tunes the reviewers.
 */
export function missedTuning(
  run: RunRecord,
  cases: EvalCase[],
  state: HarnessState,
): MissedFinding[] {
  const inRun = new Set(run.cases);
  const out: MissedFinding[] = [];
  for (const c of cases) {
    if (!inRun.has(c.name) || state.split[c.name] === "test") continue;
    const reps = run.results.filter(
      (r): r is Extract<RepResult, { status: "ok" }> =>
        r.case === c.name && r.status === "ok",
    );
    c.expected_findings.forEach((f, i) => {
      const hits = reps.map((r) =>
        r.matches.filter((m) => m.expected_index === i),
      );
      // Same test as summarize's `caught`, so the list and the count agree.
      const strong = hits.flat().filter((m) => raised(m.severity)).length;
      if (strong > reps.length / 2) return;
      const raisedReps = hits.filter((h) =>
        h.some((m) => raised(m.severity)),
      ).length;
      out.push({
        case: c.name,
        index: i,
        file: f.file,
        line: f.line,
        summary: f.summary,
        raisedReps,
        suggestionReps: hits.filter(
          (h) => h.length > 0 && !h.some((m) => raised(m.severity)),
        ).length,
        reps: reps.length,
      });
    });
  }
  return out;
}

/** Fewer reps than this show no spread, so no difference can be called real. */
const MIN_REPS = 3;

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

function delta(
  metric: Delta["metric"],
  before: number[],
  after: number[],
): Delta {
  const beyondChance =
    before.length >= MIN_REPS &&
    after.length >= MIN_REPS &&
    (Math.max(...before) < Math.min(...after) ||
      Math.max(...after) < Math.min(...before));
  const diff = mean(after) - mean(before);
  const up = metric === "caught" ? diff > 0 : diff < 0;
  const direction = diff === 0 ? "same" : up ? "better" : "worse";
  return { metric, before, after, beyondChance, direction };
}

function groupDeltas(a: GroupStats, b: GroupStats): Delta[] {
  return [
    delta("caught", a.caughtByRep, b.caughtByRep),
    delta("noise", a.noiseByRep, b.noiseByRep),
  ];
}

export function compareRuns(a: RunSummary, b: RunSummary): Comparison {
  const names = (s: RunSummary) =>
    s.perCase
      .map((p) => p.name)
      .sort()
      .join(",");
  let refused: string | null = null;
  if (a.partial || b.partial) {
    refused = `cannot compare a partial run (${[a, b]
      .filter((s) => s.partial)
      .map((s) => s.runId)
      .join(", ")})`;
  } else if (names(a) !== names(b)) {
    refused = "the two runs reviewed different cases";
  }
  return {
    refused,
    tuning: groupDeltas(a.tuning, b.tuning),
    test: a.test && b.test ? groupDeltas(a.test, b.test) : null,
  };
}

/** `bugCases` is how many the two runs covered, not how many are saved. */
export function verdict(
  c: Comparison,
  bugCases: number,
): "keep" | "drop" | "not proven yet" {
  if (c.refused) return "not proven yet";
  const all = [...c.tuning, ...(c.test ?? [])];
  if (all.some((d) => d.direction === "worse" && d.beyondChance)) return "drop";
  if (bugCases < TEST_SPLIT_MIN_BUG_CASES) return "not proven yet";
  const gain = all.some((d) => d.direction === "better" && d.beyondChance);
  // Without held-out results there is no independent check, so never keep.
  const testHeld =
    c.test !== null && !c.test.some((d) => d.direction === "worse");
  return gain && testHeld ? "keep" : "not proven yet";
}
