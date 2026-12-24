import { describe, it, expect } from "vitest";
import {
  compareRuns,
  summarize,
  verdict,
  type Comparison,
  type RunSummary,
} from "../code-review/score";
import { loadHarnessState } from "../code-review/cases";
import type {
  EvalCase,
  HarnessState,
  JudgeExtra,
  JudgeMatch,
  RepResult,
  RunRecord,
  Severity,
} from "../code-review/types";

const SHA = "a".repeat(40);
const finding = {
  file: "a.ts",
  line: 3,
  severity: "important" as const,
  summary: "s",
  failure_scenario: "f",
};
const BUG_CASE: EvalCase = {
  name: "bug",
  base: SHA,
  head: SHA,
  expected_findings: [finding],
};
const HEALTHY_CASE: EvalCase = {
  name: "healthy",
  base: SHA,
  head: SHA,
  expected_findings: [],
};
const STATE: HarnessState = loadHarnessState(null);
const STATE_WITH_REAL_LABEL: HarnessState = {
  ...STATE,
  labels: [
    {
      id: "lbl-1",
      case: "healthy",
      file: "b.ts",
      line: 1,
      summary: "real bug",
      verdict: "real",
    },
  ],
};

const W: Severity = "WARNING";
const S: Severity = "SUGGESTION";

function record(results: RepResult[], cases: string[]): RunRecord {
  return {
    id: "r1",
    startedAt: "2026-12-20T00:00:00Z",
    candidateSha: SHA,
    overlayHashes: {},
    reps: 3,
    cases,
    sample: null,
    results,
  };
}

/** One bug case; each rep lists the severities its single finding was matched at. */
function run(reps: Severity[][]): RunRecord {
  return record(
    reps.map((sevs, rep) => ({
      case: "bug",
      rep,
      status: "ok" as const,
      matches: sevs.map(
        (severity): JudgeMatch => ({ expected_index: 0, severity }),
      ),
      extras: [],
    })),
    ["bug"],
  );
}

function extra(label: string | null, severity: Severity = W): JudgeExtra {
  return {
    file: "b.ts",
    line: 1,
    severity,
    summary: "x",
    same_as_label: label,
  };
}

function healthyRun(extras: JudgeExtra[]): RunRecord {
  return record(
    [0, 1, 2].map((rep) => ({
      case: "healthy",
      rep,
      status: "ok" as const,
      matches: [],
      extras,
    })),
    ["healthy"],
  );
}

function runWithError(): RunRecord {
  const r = run([[W], [W], [W]]);
  r.results[2] = { case: "bug", rep: 2, status: "error", error: "timeout" };
  return r;
}

function sumWith(
  caughtByRep: number[],
  noiseByRep: number[] = [0, 0, 0],
  extra: Partial<RunSummary> = {},
): RunSummary {
  return {
    runId: "x",
    partial: false,
    errors: 0,
    missing: 0,
    tuning: {
      findings: 5,
      caught: 0,
      suggestionOnly: 0,
      noiseByRep,
      caughtByRep,
      bugCaseExtras: 0,
    },
    test: null,
    perCase: [{ name: "bug", caught: caughtByRep, extras: 0 }],
    ...extra,
  };
}
const sumWithCaught = (c: number[]) => sumWith(c);

const PARTIAL = { ...sumWithCaught([1, 1, 1]), partial: true };
const FULL = sumWithCaught([1, 1, 1]);

function delta(
  metric: "caught" | "noise",
  direction: "better" | "worse" | "same",
  beyondChance: boolean,
) {
  return { metric, before: [0], after: [0], beyondChance, direction };
}
const BETTER_BEYOND_CHANCE: Comparison = {
  refused: null,
  tuning: [delta("caught", "better", true), delta("noise", "same", false)],
  test: null,
};
const BETTER_WITH_TEST_UNCHANGED: Comparison = {
  ...BETTER_BEYOND_CHANCE,
  test: [delta("caught", "same", false), delta("noise", "same", false)],
};
const NOISE_WORSE_BEYOND_CHANCE: Comparison = {
  refused: null,
  tuning: [delta("caught", "same", false), delta("noise", "worse", true)],
  test: null,
};
const TUNING_BETTER_TEST_SLIGHTLY_WORSE: Comparison = {
  refused: null,
  tuning: [delta("caught", "better", true), delta("noise", "same", false)],
  test: [delta("caught", "worse", false), delta("noise", "same", false)],
};

describe("summarize", () => {
  it("counts a finding caught only when most reps match it at WARNING or above", () => {
    const s = summarize(run([[W], [W], [S]]), [BUG_CASE], STATE);
    expect(s.tuning.caught).toBe(1);
    expect(s.tuning.caughtByRep).toEqual([1, 1, 0]);
    expect(summarize(run([[W], [], []]), [BUG_CASE], STATE).tuning.caught).toBe(
      0,
    );
  });

  it("counts a finding as suggestion-only when most matches are SUGGESTION", () => {
    const s = summarize(run([[S], [S], [W]]), [BUG_CASE], STATE);
    expect(s.tuning.suggestionOnly).toBe(1);
    expect(s.tuning.caught).toBe(0);
  });

  it("counts CRITICAL/WARNING extras on healthy cases as noise, not suggestions", () => {
    const s = summarize(
      healthyRun([extra(null), extra(null, S)]),
      [HEALTHY_CASE],
      STATE,
    );
    expect(s.tuning.noiseByRep).toEqual([1, 1, 1]);
  });

  it("does not count an extra labelled real as noise", () => {
    const s = summarize(
      healthyRun([extra("lbl-1")]),
      [HEALTHY_CASE],
      STATE_WITH_REAL_LABEL,
    );
    expect(s.tuning.noiseByRep).toEqual([0, 0, 0]);
  });

  it("counts unmatched findings on bug cases apart from noise", () => {
    const r = run([[W], [W], [W]]);
    for (const res of r.results)
      if (res.status === "ok") res.extras = [extra(null)];
    const s = summarize(r, [BUG_CASE], STATE);
    expect(s.tuning.noiseByRep).toEqual([0, 0, 0]);
    expect(s.tuning.bugCaseExtras).toBe(3);
  });

  it("marks a run with an errored rep partial", () => {
    const s = summarize(runWithError(), [BUG_CASE], STATE);
    expect(s.partial).toBe(true);
    expect(s.errors).toBe(1);
  });

  it("marks a run cut short (reps with no record) partial", () => {
    const cut = run([[W]]); // reps: 3, one result
    const s = summarize(cut, [BUG_CASE], STATE);
    expect(s.partial).toBe(true);
    expect(s.missing).toBe(2);
    expect(summarize(run([[W], [W], [W]]), [BUG_CASE], STATE).missing).toBe(0);
  });

  it("marks a full run that skipped a case partial", () => {
    expect(
      summarize(run([[W], [W], [W]]), [BUG_CASE, HEALTHY_CASE], STATE).partial,
    ).toBe(true);
  });

  it("reports test cases in their own group", () => {
    const st = { ...STATE, split: { bug: "test" as const } };
    const s = summarize(run([[W], [W], [W]]), [BUG_CASE], st);
    expect(s.test?.caught).toBe(1);
    expect(s.tuning.findings).toBe(0);
  });
});

describe("compareRuns", () => {
  it("refuses to compare a partial run", () => {
    expect(compareRuns(PARTIAL, FULL).refused).toMatch(/partial/);
  });

  it("refuses to compare runs over different cases", () => {
    const other = {
      ...FULL,
      perCase: [{ name: "other", caught: [1, 1, 1], extras: 0 }],
    };
    expect(compareRuns(FULL, other).refused).toMatch(/cases/);
  });

  it("calls overlapping rep ranges chance", () => {
    expect(
      compareRuns(sumWithCaught([2, 3, 3]), sumWithCaught([3, 3, 4])).tuning[0]
        .beyondChance,
    ).toBe(false);
  });

  it("never calls a difference beyond chance on fewer than 3 reps", () => {
    for (const [a, b] of [
      [[39], [42]],
      [
        [1, 1],
        [4, 4],
      ],
    ]) {
      const c = compareRuns(sumWith([0], a), sumWith([0], b));
      expect(c.tuning[1].beyondChance).toBe(false);
    }
  });

  it("calls separated ranges beyond chance, and less noise better", () => {
    const c = compareRuns(
      sumWith([1, 1, 2], [5, 6, 6]),
      sumWith([3, 4, 4], [1, 2, 2]),
    );
    expect(c.tuning[0]).toMatchObject({
      metric: "caught",
      beyondChance: true,
      direction: "better",
    });
    expect(c.tuning[1]).toMatchObject({
      metric: "noise",
      beyondChance: true,
      direction: "better",
    });
  });
});

describe("verdict", () => {
  it("never says keep below 20 bug cases", () => {
    expect(verdict(BETTER_WITH_TEST_UNCHANGED, 19)).toBe("not proven yet");
  });

  it("says keep from 20 bug cases on a gain beyond chance", () => {
    expect(verdict(BETTER_WITH_TEST_UNCHANGED, 20)).toBe("keep");
  });

  it("never says keep without held-out results", () => {
    expect(verdict(BETTER_BEYOND_CHANCE, 20)).toBe("not proven yet");
  });

  it("says drop on a loss beyond chance at any size", () => {
    expect(verdict(NOISE_WORSE_BEYOND_CHANCE, 3)).toBe("drop");
  });

  it("will not keep when a test metric got worse, even within chance", () => {
    expect(verdict(TUNING_BETTER_TEST_SLIGHTLY_WORSE, 25)).toBe(
      "not proven yet",
    );
  });

  it("gives no verdict but not proven yet on a refused comparison", () => {
    expect(
      verdict({ ...NOISE_WORSE_BEYOND_CHANCE, refused: "partial" }, 25),
    ).toBe("not proven yet");
  });
});
