// Code-review eval: runs the reviewer roster on saved PRs at their merge head,
// judges what it caught and how much noise it raised, and compares runs.
// Spec: docs/superpowers/specs/2026-12-20-code-review-eval-harness-design.md
//
//   npm run eval:code-review -- assign [--yes] [--trained-on <case>=<file>]...
//   npm run eval:code-review -- run [--sample N] [--reps N] [--max-reviews N] [--yes]
//   npm run eval:code-review -- run --continue <run id> [--yes]   (retry its errored reps)
//     Reruns only the run's errored or never-run reps into the same run. It
//     refuses if a reviewer file (docs/AI_WORKFLOW.md included: worktrees get
//     a copy), a case, the labels or the judge's instructions changed since the
//     run, and needs the owner's yes.
//   npm run eval:code-review -- report [run-id]
//   npm run eval:code-review -- compare <run-a> <run-b>
//     Refuses if the cases, frozen reviewers, labels or the judge's
//     instructions differ. Runs from before the judge was recorded only get a note.
//   npm run eval:code-review -- label <real|not_worth_raising> <extra-id>...
//   npm run eval:code-review -- intake [--yes]
//   npm run eval:code-review -- cleanup <run-id> | --all   (--all also removes a live run's worktrees)
//
// Runs bill the Max subscription (API keys are stripped) and need the owner's OK.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { promisify } from "node:util";
import {
  assignSplit,
  bugCaseCount,
  loadCases,
  loadHarnessState,
  serializeHarnessState,
} from "./code-review/cases";
import {
  JUDGE_TIMEOUT_MS,
  REVIEW_TIMEOUT_MS,
  killTree,
  liveChildren,
  pool,
  runClaude as realRunClaude,
  type ClaudeResult,
} from "./code-review/exec";
import { intakeCandidates } from "./code-review/intake";
import {
  JUDGE_SCHEMA,
  buildJudgePrompt,
  judgeKeyOf,
  parseJudgeReply,
} from "./code-review/judge";
import {
  buildReviewPrompt,
  judgeArgs,
  loadDispatchTemplate,
  reviewerArgs,
  type DispatchTemplate,
} from "./code-review/prompt";
import { pickReviewers } from "./code-review/reviewers";
import {
  compareRuns,
  missedTuning,
  summarize,
  verdict,
  type GroupStats,
} from "./code-review/score";
import type {
  EvalCase,
  HarnessState,
  RepResult,
  ReviewerName,
  RunRecord,
} from "./code-review/types";
import {
  RUNS_ROOT,
  assertDriveMounted,
  cleanupRun as realCleanupRun,
  createCaseWorktree,
  overlayHashes as realOverlayHashes,
  removeCaseWorktree,
} from "./code-review/worktree";

/** At most this many child `claude` processes at once (spec). */
const MAX_CHILDREN = 4;

export type CliDeps = {
  root: string;
  readFile: (p: string) => string | null;
  writeFile: (p: string, s: string) => void;
  mkdirp: (p: string) => void;
  listDir: (p: string) => string[];
  /** `git -C <root> ...args`; throws on a non-zero exit. */
  git: (args: string[]) => Promise<string>;
  runClaude: (
    args: string[],
    opts: { cwd: string; timeoutMs: number },
  ) => Promise<ClaudeResult>;
  createWorktree: (dir: string, head: string) => Promise<void>;
  removeWorktree: (dir: string) => Promise<void>;
  cleanupRun: (runDir: string) => Promise<number>;
  /** `df -P /Volumes/U34Bolt` output ("" when df fails). */
  df: () => Promise<string>;
  loadTemplate: () => Promise<DispatchTemplate>;
  overlayHashes: () => Record<string, string>;
  now: () => Date;
  out: (s: string) => void;
  /** Asks y/N on a terminal; false when there is none. */
  confirm: (question: string) => Promise<boolean>;
  /** Registers cleanup for SIGINT/SIGTERM. */
  onInterrupt: (cb: () => Promise<void>) => void;
  env: NodeJS.ProcessEnv;
};

class Refusal extends Error {}

const paths = (root: string) => ({
  cases: path.join(root, ".claude/code-review/eval/cases.yaml"),
  state: path.join(root, ".claude/code-review/eval/harness.yaml"),
  results: path.join(root, "evals/results/code-review"),
});

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function intFlag(argv: string[], name: string): number | undefined {
  const v = flag(argv, name);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) {
    throw new Refusal(`${name} needs a positive whole number`);
  }
  return n;
}
function positionals(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      if (!["--yes"].includes(argv[i])) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}

function load(deps: CliDeps): { cases: EvalCase[]; state: HarnessState } {
  const p = paths(deps.root);
  const text = deps.readFile(p.cases);
  if (text === null) throw new Refusal(`no cases file at ${p.cases}`);
  return {
    cases: loadCases(text),
    state: loadHarnessState(deps.readFile(p.state)),
  };
}
function saveState(deps: CliDeps, s: HarnessState): void {
  deps.writeFile(paths(deps.root).state, serializeHarnessState(s));
}

const hashOf = (s: string) => createHash("sha256").update(s).digest("hex");

/** What a rep reviews and is judged against: a continued run may retry a
 * rep only if this is unchanged since the run began. */
const caseKey = (c: EvalCase, reviewers: readonly string[] | undefined) =>
  hashOf(
    JSON.stringify([c.base, c.head, c.expected_findings, reviewers ?? []]),
  );
const caseKeysOf = (cases: EvalCase[], state: HarnessState) =>
  Object.fromEntries(
    cases.map((c) => [c.name, caseKey(c, state.reviewers[c.name])]),
  );

/** The labels a judge was given: they decide which extras count as noise. */
const labelsKeyOf = (state: HarnessState) =>
  hashOf(
    JSON.stringify(
      state.labels
        .map((l) => [l.id, l.file, l.line, l.summary, l.verdict].join("\u0000"))
        .sort(),
    ),
  );

/** ⌈N/2⌉ bug and ⌊N/2⌋ healthy cases, in a fixed hash order. */
function sampleCases(cases: EvalCase[], n: number): EvalCase[] {
  const byHash = (a: EvalCase, b: EvalCase) =>
    hashOf(a.name).localeCompare(hashOf(b.name));
  const bugs = cases.filter((c) => c.expected_findings.length).sort(byHash);
  const healthy = cases.filter((c) => !c.expected_findings.length).sort(byHash);
  const picked = new Set([
    ...bugs.slice(0, Math.ceil(n / 2)),
    ...healthy.slice(0, Math.floor(n / 2)),
  ]);
  return cases.filter((c) => picked.has(c));
}

// ---------------------------------------------------------------- assign

async function assign(argv: string[], deps: CliDeps): Promise<number> {
  const { cases, state } = load(deps);
  const reviewers = { ...state.reviewers };
  deps.out("case\tfiles\treviewers");
  for (const c of cases) {
    const files = (await deps.git(["diff", "--name-only", c.base, c.head]))
      .split("\n")
      .filter(Boolean);
    if (!reviewers[c.name]) {
      const lines: Record<string, number> = {};
      for (const row of (
        await deps.git(["diff", "--numstat", c.base, c.head])
      ).split("\n")) {
        const [add, del, file] = row.split("\t");
        if (file) lines[file] = (Number(add) || 0) + (Number(del) || 0);
      }
      const diffText = await deps.git(["diff", c.base, c.head]);
      reviewers[c.name] = pickReviewers(files, diffText, lines);
    }
    deps.out(`${c.name}\t${files.length}\t${reviewers[c.name].join(", ")}`);
  }

  const trainedOn = { ...state.trainedOn };
  argv.forEach((a, i) => {
    if (a !== "--trained-on") return;
    const [name, file] = (argv[i + 1] ?? "").split("=");
    if (!name || !file || !cases.some((c) => c.name === name)) {
      throw new Refusal(`--trained-on needs <case>=<file> for a saved case`);
    }
    trainedOn[name] = [...new Set([...(trainedOn[name] ?? []), file])];
  });

  const next = assignSplit(cases, { ...state, reviewers, trainedOn });
  const held = Object.values(next.split).filter((v) => v === "test").length;
  deps.out(
    `bug cases: ${bugCaseCount(cases)}; held-out test cases: ${held}` +
      (bugCaseCount(cases) < 20 ? " (none until 20 bug cases)" : ""),
  );
  if (argv.includes("--yes")) {
    saveState(deps, next);
    deps.out("saved harness.yaml");
  } else {
    deps.out("not saved: rerun with --yes to freeze these reviewers");
  }
  return 0;
}

// ---------------------------------------------------------------- run

function reviewText(r: ClaudeResult): { text: string } | { error: string } {
  if (!r.ok) return { error: r.error };
  try {
    const e = JSON.parse(r.stdout) as {
      is_error?: boolean;
      result?: unknown;
      earlier_results?: unknown;
    };
    if (e.is_error) return { error: `reviewer error: ${String(e.result)}` };
    // The dispatch template opens every real review with this line; a reply
    // without it is a STOP ("wrong working tree", "empty diff ...") or a
    // broken session, and scoring it would count a miss that never ran.
    // A background command that ends after the review starts one more turn, so
    // `result` is then a short note (or empty) and the review is in `earlier_results`.
    const earlier = Array.isArray(e.earlier_results) ? e.earlier_results : [];
    const review = [...earlier, e.result].findLast(
      (t): t is string =>
        typeof t === "string" && /^REVIEWED-SHA: [0-9a-f]{7,40}\s*$/m.test(t),
    );
    if (review === undefined) {
      if (typeof e.result !== "string" || !e.result.trim()) {
        return { error: "reviewer returned no text" };
      }
      return {
        error: `reviewer did not review: ${e.result.trim().slice(0, 120)}`,
      };
    }
    return { text: review };
  } catch {
    return { error: "reviewer output is not a JSON envelope" };
  }
}

/** Model ids the reply's envelope says the session used. */
function modelsIn(r: ClaudeResult): string[] {
  if (!r.ok) return [];
  try {
    const e = JSON.parse(r.stdout) as { modelUsage?: unknown } | null;
    return e?.modelUsage && typeof e.modelUsage === "object"
      ? Object.keys(e.modelUsage)
      : [];
  } catch {
    return [];
  }
}

async function runCmd(argv: string[], deps: CliDeps): Promise<number> {
  const { cases: all, state } = load(deps);
  const unfrozen = all.filter((c) => !state.reviewers[c.name]);
  if (unfrozen.length) {
    throw new Refusal(
      `no frozen reviewers for ${unfrozen.map((c) => c.name).join(", ")}: run assign first`,
    );
  }
  const continueAt = argv.indexOf("--continue");
  const prior =
    continueAt === -1 ? null : readRun(deps, argv[continueAt + 1] ?? "");
  if (prior && (argv.includes("--reps") || argv.includes("--sample"))) {
    throw new Refusal(
      "--continue keeps the run's own reps and sample: drop --reps and --sample",
    );
  }
  const sample = prior ? prior.sample : (intFlag(argv, "--sample") ?? null);
  const reps = prior ? prior.reps : (intFlag(argv, "--reps") ?? state.reps);
  const maxReviews = intFlag(argv, "--max-reviews") ?? state.maxReviews;
  let cases: EvalCase[];
  if (prior) {
    // A continued run must review with what the run began with, or its
    // results would mix two reviewer setups under one id.
    const now = deps.overlayHashes();
    const changed = [
      ...new Set([...Object.keys(prior.overlayHashes), ...Object.keys(now)]),
    ].filter((k) => prior.overlayHashes[k] !== now[k]);
    if (changed.length) {
      throw new Refusal(
        `${changed.join(", ")} changed since run ${prior.id}: start a new run`,
      );
    }
    cases = prior.cases.map((name) => {
      const c = all.find((x) => x.name === name);
      if (!c)
        throw new Refusal(`${name} from run ${prior.id} is not a saved case`);
      return c;
    });
    const then = await setupOf(deps, prior);
    const nowKeys = caseKeysOf(cases, state);
    const moved = cases.filter(
      (c) => then.caseKeys[c.name] !== nowKeys[c.name],
    );
    if (moved.length) {
      throw new Refusal(
        `${moved.map((c) => c.name).join(", ")} changed since run ${prior.id} (case or frozen reviewers): start a new run`,
      );
    }
    if (then.labelsKey !== labelsKeyOf(state)) {
      throw new Refusal(
        `the labels changed since run ${prior.id}: start a new run`,
      );
    }
    if (prior.judgeKey && prior.judgeKey !== judgeKeyOf()) {
      throw new Refusal(
        `the judge's instructions changed since run ${prior.id}: start a new run`,
      );
    }
  } else {
    cases = sample === null ? all : sampleCases(all, sample);
  }

  // The (case, rep) pairs to review: every one for a new run; for a
  // continued run, those without an ok result (errored or never ran).
  const okKeys = new Set(
    (prior?.results ?? [])
      .filter((r) => r.status === "ok")
      .map((r) => `${r.case}#${r.rep}`),
  );
  const todo = cases
    .map((c) => ({
      c,
      reps: Array.from({ length: reps }, (_, i) => i).filter(
        (i) => !okKeys.has(`${c.name}#${i}`),
      ),
    }))
    .filter((t) => t.reps.length);
  if (prior && !todo.length) {
    deps.out(`run ${prior.id}: nothing to retry`);
    return 0;
  }

  assertDriveMounted(await deps.df());
  for (const { c } of todo) {
    try {
      await deps.git(["cat-file", "-e", `${c.head}^{commit}`]);
    } catch {
      throw new Refusal(`${c.name}: head ${c.head} is not a local commit`);
    }
  }

  const reviews = todo.reduce(
    (n, t) => n + state.reviewers[t.c.name].length * t.reps.length,
    0,
  );
  const judgeCalls = todo.reduce((n, t) => n + t.reps.length, 0);
  deps.out(
    [
      prior
        ? `continuing run ${prior.id}: ${judgeCalls} reps to retry`
        : `cases: ${cases.length}${sample === null ? "" : ` (sample of ${all.length})`}`,
      `reps: ${reps}`,
      `reviews: ${reviews}`,
      `judge calls: ${judgeCalls}`,
      `ANTHROPIC_API_KEY stripped: ${deps.env.ANTHROPIC_API_KEY ? "yes" : "no (not set)"}`,
      "billing: Max subscription",
    ].join("\n"),
  );
  if (reviews > maxReviews) {
    throw new Refusal(
      `${reviews} reviews is over the limit of ${maxReviews} (--max-reviews)`,
    );
  }
  if (!argv.includes("--yes") && !(await deps.confirm("Start this run?"))) {
    deps.out("not started");
    return 0;
  }

  const started = deps.now();
  const id = prior?.id ?? started.toISOString().replace(/[:.]/g, "-");
  const runDir = path.join(RUNS_ROOT, id);
  const resultsDir = path.join(paths(deps.root).results, id);
  deps.mkdirp(runDir);
  deps.mkdirp(resultsDir);
  const record: RunRecord = prior
    ? {
        ...prior,
        // The retried reps' errors go; their new results take their place.
        results: prior.results.filter((r) => r.status === "ok"),
      }
    : {
        id,
        startedAt: started.toISOString(),
        candidateSha: (await deps.git(["rev-parse", "HEAD"])).trim(),
        overlayHashes: deps.overlayHashes(),
        reps,
        cases: cases.map((c) => c.name),
        sample,
        results: [],
        caseKeys: caseKeysOf(cases, state),
        labelsKey: labelsKeyOf(state),
        judgeKey: judgeKeyOf(),
      };
  const models = new Set(record.models ?? []);
  const save = () =>
    deps.writeFile(
      path.join(resultsDir, "run.json"),
      JSON.stringify(record, null, 2) + "\n",
    );
  save();

  const made: string[] = [];
  const removeAll = async () => {
    for (const d of made.splice(0))
      await deps.removeWorktree(d).catch(() => undefined);
  };
  const stop = { aborted: false };
  deps.onInterrupt(async () => {
    stop.aborted = true; // before any await: no unit may start a child after this
    await removeAll();
  });

  try {
    const template = await deps.loadTemplate();
    const prepared: {
      c: EvalCase;
      reps: number[];
      dir: string;
      files: string[];
      shortHead: string;
    }[] = [];
    for (const { c, reps: caseReps } of todo) {
      const dir = path.join(runDir, c.name);
      await deps.createWorktree(dir, c.head);
      made.push(dir);
      prepared.push({
        c,
        reps: caseReps,
        dir,
        files: (await deps.git(["diff", "--name-only", c.base, c.head]))
          .split("\n")
          .filter(Boolean),
        shortHead: (await deps.git(["rev-parse", "--short", c.head])).trim(),
      });
    }

    const units = prepared.flatMap((p) =>
      p.reps.map((rep) => async () => {
        const result = await runUnit(
          deps,
          template,
          state,
          p,
          rep,
          resultsDir,
          stop,
          models,
        );
        record.models = [...models].sort();
        record.results.push(result);
        save();
        deps.out(
          `${p.c.name} rep ${rep}: ${result.status === "ok" ? "ok" : `error — ${result.error}`}`,
        );
      }),
    );
    await pool(MAX_CHILDREN, units);
  } finally {
    await removeAll();
  }

  const errors = record.results.filter((r) => r.status === "error").length;
  deps.out(
    `run ${id} finished: ${record.results.length - errors} ok, ${errors} errors. ` +
      `npm run eval:code-review -- report ${id}`,
  );
  return errors ? 1 : 0;
}

type RunSetup = { caseKeys: Record<string, string>; labelsKey: string };

/** What a run reviewed and was judged with. Runs from before these keys were
 * recorded fall back to the files committed at the run's candidate. */
async function setupOf(deps: CliDeps, run: RunRecord): Promise<RunSetup> {
  if (run.caseKeys && run.labelsKey) {
    return { caseKeys: run.caseKeys, labelsKey: run.labelsKey };
  }
  const p = paths(deps.root);
  const at = (file: string) =>
    deps.git(["show", `${run.candidateSha}:${path.relative(deps.root, file)}`]);
  try {
    const state = loadHarnessState(await at(p.state));
    return {
      caseKeys: run.caseKeys ?? caseKeysOf(loadCases(await at(p.cases)), state),
      labelsKey: run.labelsKey ?? labelsKeyOf(state),
    };
  } catch {
    throw new Refusal(
      `run ${run.id} predates setup checks and its candidate ${run.candidateSha.slice(0, 9)} has no readable cases: start a new run`,
    );
  }
}

async function runUnit(
  deps: CliDeps,
  template: DispatchTemplate,
  state: HarnessState,
  p: { c: EvalCase; dir: string; files: string[]; shortHead: string },
  rep: number,
  resultsDir: string,
  stop: { aborted: boolean },
  models: Set<string>,
): Promise<RepResult> {
  const fail = (error: string): RepResult => ({
    case: p.c.name,
    rep,
    status: "error",
    error,
  });
  const replies: { reviewer: ReviewerName; text: string }[] = [];
  for (const reviewer of state.reviewers[p.c.name]) {
    if (stop.aborted) return fail("interrupted");
    const prompt = buildReviewPrompt(template, {
      worktree: p.dir,
      base: p.c.base,
      shortHead: p.shortHead,
      reviewer,
      files: p.files,
    });
    const reply = await deps.runClaude(reviewerArgs(reviewer, prompt), {
      cwd: p.dir,
      timeoutMs: REVIEW_TIMEOUT_MS,
    });
    const got = reviewText(reply);
    if ("error" in got) return fail(`${reviewer}: ${got.error}`);
    for (const m of modelsIn(reply)) models.add(m);
    deps.writeFile(
      path.join(resultsDir, `${p.c.name}.r${rep}.${reviewer}.txt`),
      got.text,
    );
    replies.push({ reviewer, text: got.text });
  }

  const prompt = buildJudgePrompt(p.c, replies, state.labels);
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (stop.aborted) return fail("interrupted");
    const r = await deps.runClaude(judgeArgs(prompt, JUDGE_SCHEMA), {
      cwd: deps.root,
      timeoutMs: JUDGE_TIMEOUT_MS,
    });
    if (!r.ok) {
      lastError = r.error;
      continue;
    }
    try {
      const { matches, extras } = parseJudgeReply(r.stdout, p.c, state.labels);
      for (const m of modelsIn(r)) models.add(m);
      return { case: p.c.name, rep, status: "ok", matches, extras };
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  return fail(`judge: ${lastError}`);
}

// ---------------------------------------------------------------- report

/** Run ids are ISO timestamps with ":" and "." made "-"; nothing else may reach a path. */
const RUN_ID = /^\d{4}-\d{2}-\d{2}T[\d-]+Z$/;
function checkRunId(id: string): string {
  if (!RUN_ID.test(id)) throw new Refusal(`not a run id: ${id}`);
  return id;
}

function runIds(deps: CliDeps): string[] {
  return deps
    .listDir(paths(deps.root).results)
    .filter((d) =>
      deps.readFile(path.join(paths(deps.root).results, d, "run.json")),
    )
    .sort();
}
function readRun(deps: CliDeps, id: string | undefined): RunRecord {
  const ids = runIds(deps);
  const pick = id === undefined ? ids.at(-1) : checkRunId(id);
  if (!pick) throw new Refusal("no runs yet");
  const text = deps.readFile(
    path.join(paths(deps.root).results, pick, "run.json"),
  );
  if (text === null) throw new Refusal(`no run ${pick}`);
  return JSON.parse(text) as RunRecord;
}

/** An extra's label id. Every run reuses `case.rep.index`, so the run is in it. */
const labelId = (run: RunRecord, extraId: string) => `${run.id}:${extraId}`;

const caughtLine = (g: GroupStats) =>
  `${g.caught} of ${g.findings} findings caught (${g.suggestionOnly} only as a suggestion)`;

function report(argv: string[], deps: CliDeps): number {
  const { cases, state } = load(deps);
  const run = readRun(deps, positionals(argv)[0]);
  const s = summarize(run, cases, state);
  deps.out(`Run ${run.id} (candidate ${run.candidateSha.slice(0, 9)})`);
  deps.out(
    s.partial
      ? `Status: partial — ${s.errors} errored reps, ${s.missing} never ran; not comparable`
      : "Status: complete",
  );
  deps.out(`Tuning: ${caughtLine(s.tuning)}`);
  deps.out(`  caught per rep: ${s.tuning.caughtByRep.join(", ")}`);
  deps.out(
    `  noise per rep (healthy cases): ${s.tuning.noiseByRep.join(", ")}`,
  );
  deps.out(
    `  unmatched CRITICAL/WARNING findings on bug cases (apart from noise): ${s.tuning.bugCaseExtras}`,
  );
  if (s.test) {
    deps.out(
      `Held-out test: ${caughtLine(s.test)}; noise per rep ${s.test.noiseByRep.join(", ")}`,
    );
  }
  for (const r of run.results) {
    if (r.status === "error")
      deps.out(`error: ${r.case} rep ${r.rep}: ${r.error}`);
  }
  const missed = missedTuning(run, cases, state);
  if (missed.length) {
    deps.out(`Missed tuning findings (${missed.length}):`);
    for (const m of missed) {
      deps.out(
        `  ${m.case}#${m.index}  ${m.file}:${m.line} — ${m.summary.trim()} ` +
          `(raised ${m.raisedReps} of ${m.reps} reps, as a suggestion ${m.suggestionReps})`,
      );
    }
  }
  const healthy = new Set(
    cases
      .filter(
        (c) => !c.expected_findings.length && state.split[c.name] !== "test",
      )
      .map((c) => c.name),
  );
  const labelled = new Set(state.labels.map((l) => l.id));
  const lines: string[] = [];
  for (const r of run.results) {
    if (r.status !== "ok" || !healthy.has(r.case)) continue;
    r.extras.forEach((e, i) => {
      const id = `${r.case}.${r.rep}.${i}`;
      const tag = labelled.has(labelId(run, id))
        ? " (labelled)"
        : e.same_as_label
          ? ` (= ${e.same_as_label})`
          : "";
      lines.push(
        `  ${id}  [${e.severity}] ${e.file}:${e.line} — ${e.summary}${tag}`,
      );
    });
  }
  if (lines.length) {
    deps.out(
      `Extras on healthy cases (label with: label <real|not_worth_raising> <id>... --run ${run.id}):`,
    );
    for (const l of lines) deps.out(l);
  }
  return 0;
}

// ---------------------------------------------------------------- compare

async function compare(argv: string[], deps: CliDeps): Promise<number> {
  const [a, b] = positionals(argv);
  if (!a || !b) throw new Refusal("compare needs two run ids");
  const { cases, state } = load(deps);
  const ra = readRun(deps, a);
  const rb = readRun(deps, b);
  const c = compareRuns(
    summarize(ra, cases, state),
    summarize(rb, cases, state),
  );
  if (c.refused) {
    deps.out(`Not compared: ${c.refused}`);
    return 1;
  }
  // The rule under test must be the only thing that moved between the runs.
  const [sa, sb] = [await setupOf(deps, ra), await setupOf(deps, rb)];
  const nowKeys = caseKeysOf(cases, state);
  const moved = ra.cases.filter(
    (n) => sa.caseKeys[n] !== sb.caseKeys[n] || sb.caseKeys[n] !== nowKeys[n],
  );
  if (moved.length) {
    deps.out(
      `Not compared: ${moved.join(", ")} changed (case or frozen reviewers)`,
    );
    return 1;
  }
  if (sa.labelsKey !== sb.labelsKey) {
    deps.out(
      "Not compared: the runs were judged with different labels, which changes what counts as noise. Run a new baseline with today's labels.",
    );
    return 1;
  }
  if (ra.judgeKey && rb.judgeKey && ra.judgeKey !== rb.judgeKey) {
    deps.out(
      "Not compared: the judge's instructions changed between the runs, which changes what counts as caught or noise. Run a new baseline with today's judge.",
    );
    return 1;
  }
  const show = (group: string, ds: typeof c.tuning) => {
    for (const d of ds) {
      deps.out(
        `${group} ${d.metric}: ${d.before.join(", ")} → ${d.after.join(", ")} — ${d.direction}, ${d.beyondChance ? "beyond chance" : "within chance"}`,
      );
    }
  };
  show("Tuning", c.tuning);
  if (c.test) show("Test", c.test);
  const keys = new Set([
    ...Object.keys(ra.overlayHashes),
    ...Object.keys(rb.overlayHashes),
  ]);
  const changed = [...keys]
    .filter((k) => ra.overlayHashes[k] !== rb.overlayHashes[k])
    .sort();
  deps.out(
    changed.length
      ? `Changed prompt/rule files:\n${changed.map((k) => `  ${k}`).join("\n")}`
      : "Changed prompt/rule files: none",
  );
  const used = (r: RunRecord) => r.models?.join(", ") || "not recorded";
  if (used(ra) !== used(rb)) {
    deps.out(
      `Models differ: ${used(ra)} → ${used(rb)}. The verdict may show the model change, not the rule.`,
    );
  }
  const noJudge = [ra, rb].filter((r) => !r.judgeKey).map((r) => r.id);
  if (noJudge.length) {
    deps.out(
      `Judge instructions not recorded for ${noJudge.join(", ")}: a change to them between the runs would not show here.`,
    );
  }
  const covered = cases.filter((x) => ra.cases.includes(x.name));
  deps.out(`Verdict: ${verdict(c, bugCaseCount(covered))}`);
  return 0;
}

// ---------------------------------------------------------------- label

function label(argv: string[], deps: CliDeps): number {
  const [kind, ...ids] = positionals(argv);
  if ((kind !== "real" && kind !== "not_worth_raising") || !ids.length) {
    throw new Refusal("usage: label <real|not_worth_raising> <extra-id>...");
  }
  const { state } = load(deps);
  const run = readRun(deps, flag(argv, "--run"));
  const labels = [...state.labels];
  for (const id of ids) {
    const [caseName, rep, idx] = id.split(".");
    const r = run.results.find(
      (x) => x.case === caseName && x.rep === Number(rep) && x.status === "ok",
    );
    const e = r?.status === "ok" ? r.extras[Number(idx)] : undefined;
    if (!e) throw new Refusal(`no extra ${id} in run ${run.id}`);
    const entry = {
      id: labelId(run, id),
      case: caseName,
      file: e.file,
      line: e.line,
      summary: e.summary,
      verdict: kind,
    } as const;
    const at = labels.findIndex((l) => l.id === entry.id);
    if (at >= 0) labels[at] = entry;
    else labels.push(entry);
  }
  saveState(deps, { ...state, labels });
  deps.out(`labelled ${ids.length} as ${kind}`);
  return 0;
}

// ---------------------------------------------------------------- intake

async function intake(argv: string[], deps: CliDeps): Promise<number> {
  const { cases, state } = load(deps);
  const lookedAt = deps.now().toISOString(); // before the search, so none slip by
  const r = await deps.runClaude(
    ["code-review", "eval", "find", "--limit", "60"],
    { cwd: deps.root, timeoutMs: 5 * 60_000 },
  );
  if (!r.ok) throw new Refusal(`eval find failed: ${r.error}`);
  const { app, tooling } = intakeCandidates(
    JSON.parse(r.stdout),
    new Set(cases.map((c) => c.name)),
    state.lastIntake,
  );
  const show = (title: string, list: typeof app) => {
    deps.out(`${title} (${list.length}):`);
    for (const c of list) {
      deps.out(
        `  #${c.fixPr ?? "?"} ${c.landedAt.slice(0, 10)} ${c.fixSubject}`,
      );
      for (const s of c.suspects) {
        deps.out(`      suspect #${s.pr ?? "?"} (${s.evidence}) ${s.subject}`);
      }
    }
  };
  show("App fixes", app);
  show("Tooling fixes", tooling);
  if (argv.includes("--yes")) {
    saveState(deps, {
      ...state,
      lastIntake: lookedAt,
    });
    deps.out("lastIntake updated");
  }
  return 0;
}

// ---------------------------------------------------------------- main

export async function main(argv: string[], deps: CliDeps): Promise<number> {
  try {
    switch (argv[0]) {
      case "assign":
        return await assign(argv, deps);
      case "run":
        return await runCmd(argv, deps);
      case "report":
        return report(argv, deps);
      case "compare":
        return await compare(argv, deps);
      case "label":
        return label(argv, deps);
      case "intake":
        return await intake(argv, deps);
      case "cleanup": {
        const id = positionals(argv)[0];
        if (!id && !argv.includes("--all")) {
          throw new Refusal(
            "cleanup needs a run id, or --all (which also removes a live run's worktrees)",
          );
        }
        const n = await deps.cleanupRun(
          id ? path.join(RUNS_ROOT, checkRunId(id)) : RUNS_ROOT,
        );
        deps.out(`removed ${n} worktrees`);
        return 0;
      }
      default:
        deps.out(
          "usage: eval:code-review <assign|run|report|compare|label|intake|cleanup> …",
        );
        return 2;
    }
  } catch (e) {
    deps.out((e as Error).message);
    return 1;
  }
}

function realDeps(): CliDeps {
  const root = path.resolve(__dirname, "..");
  const exec = promisify(execFile);
  return {
    root,
    readFile: (p) => (existsSync(p) ? readFileSync(p, "utf8") : null),
    writeFile: (p, s) => writeFileSync(p, s),
    mkdirp: (p) => void mkdirSync(p, { recursive: true }),
    listDir: (p) => (existsSync(p) ? readdirSync(p) : []),
    git: async (args) =>
      (
        await exec("git", ["-C", root, ...args], {
          maxBuffer: 64 * 1024 * 1024,
        })
      ).stdout,
    runClaude: realRunClaude,
    createWorktree: (dir, head) => createCaseWorktree(root, dir, head),
    removeWorktree: (dir) => removeCaseWorktree(root, dir),
    cleanupRun: (runDir) => realCleanupRun(root, runDir),
    df: async () => {
      try {
        return (await exec("df", ["-P", "/Volumes/U34Bolt"])).stdout;
      } catch {
        return "";
      }
    },
    loadTemplate: () => loadDispatchTemplate(root),
    overlayHashes: () => realOverlayHashes(root),
    now: () => new Date(),
    out: (s) => console.log(s),
    confirm: async (q) => {
      if (!process.stdin.isTTY) return false;
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      const a = await rl.question(`${q} [y/N] `);
      rl.close();
      return a.trim().toLowerCase() === "y";
    },
    onInterrupt: (cb) => {
      const stop = async () => {
        for (const c of liveChildren) killTree(c, "SIGTERM");
        await cb();
        // A unit that was between calls when the signal came is caught by the
        // abort flag; this catches one that started a child during cb().
        for (const c of liveChildren) killTree(c, "SIGTERM");
        process.exit(130);
      };
      process.once("SIGINT", () => void stop());
      process.once("SIGTERM", () => void stop());
    },
    env: process.env,
  };
}

// Direct-invocation guard (same idiom as scripts/lib/path-domains.ts).
if (process.argv[1]?.endsWith("runner-code-review.ts")) {
  void main(process.argv.slice(2), realDeps()).then((code) => {
    process.exitCode = code;
  });
}
