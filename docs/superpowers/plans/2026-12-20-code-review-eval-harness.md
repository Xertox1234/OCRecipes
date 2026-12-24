# Code-review eval harness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run eval:code-review` runs the OCRecipes reviewer roster on saved PRs at their merge head, judges which expected findings it caught and how much noise it raised, and compares runs, so a codified rule can be kept or dropped on evidence.

**Architecture:** Pure logic (case loading, reviewer choice, prompt and CLI-argument building, scoring, compare, verdicts) lives in small modules under `evals/code-review/`, each covered by Vitest. A thin subprocess layer makes a detached git worktree per case, overlays the candidate prompts and rules, and runs headless `claude -p` sessions for reviewers and judge. `evals/runner-code-review.ts` is the CLI.

**Tech Stack:** TypeScript run by `tsx`, Vitest 5, `zod` (already a dependency), `yaml` 2.x (added as a devDependency; 2.9.1 is already installed transitively), the `claude` CLI in print mode.

**Spec:** `docs/superpowers/specs/2026-12-20-code-review-eval-harness-design.md` (owner-approved 2026-12-20).

## Global Constraints

- Billing is the subscription: every child `claude` process gets an environment with `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` removed.
- Reviewers keep their own frontmatter (`model: sonnet`, `effort: medium`); the harness never passes `--model` to a reviewer. The judge runs `--model sonnet`.
- Memory is off for reviewers: user settings, user CLAUDE.md and auto-memory must not load (spec: "the owner's memory files describe these very bugs").
- At most 4 child `claude` processes at once.
- Worktrees go under `/Volumes/U34Bolt/OCRecipes/tmp/cr-eval/<run-id>/`. Mount check: `df -P /Volumes/U34Bolt` must report mount point `/Volumes/U34Bolt` exactly; if not, refuse with "U34Bolt is not mounted" (never fall back to the laptop disk).
- The harness never edits prompts, rules, skills or hooks.
- Cases are read from `.claude/code-review/eval/cases.yaml` (beta format, never written by the harness). Harness state lives in `.claude/code-review/eval/harness.yaml`.
- Results: `evals/results/code-review/<run-id>/` (gitignored by `.gitignore:145`). Deviation from the spec's "eval-results-store pattern": that store writes 1–10 rubric rows to the PG lab, which this suite does not produce, so results are JSON files only.
- A run is the "caught" verdict at CRITICAL or WARNING only; SUGGESTION-only matches are reported apart.
- Before 20 bug cases the only verdicts are `drop` and `not proven yet`.
- Tests: run single files with `npx vitest run <file>` (CLAUDE.md: the full suite stays with the push gate and CI).

## Review Focus

1. **A reviewer session fails, times out or prints nothing** → that rep is an error for that case, never a miss; a run with any error is `partial`, reported as such, and refused by `compare`.
2. **The run is interrupted (Ctrl-C, crash)** → worktrees are removed on SIGINT/SIGTERM, and `cleanup` removes any left under the run folder and prunes git's worktree list.
3. **The judge returns text that is not the schema** → one retry, then that rep is an error (item 1), never scored as zero matches.
4. **`ANTHROPIC_API_KEY` is set in the shell** → it is stripped from every child env, so the run still bills the subscription.
5. **U34Bolt unmounted, or a case's head commit missing locally** → the run refuses before spending anything, naming the problem.

---

## File Structure

| File                                    | Responsibility                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| `evals/code-review/types.ts`            | Shared types (below)                                                                |
| `evals/code-review/cases.ts`            | Read and validate `cases.yaml` and `harness.yaml`; write `harness.yaml`; test split |
| `evals/code-review/reviewers.ts`        | Pick a case's reviewers from its changed files                                      |
| `evals/code-review/prompt.ts`           | Fill the REVIEW-DISPATCH template; build child `claude` argv and env                |
| `evals/code-review/judge.ts`            | Judge prompt, JSON schema, parse                                                    |
| `evals/code-review/score.ts`            | Per-case and per-run metrics, compare, verdict                                      |
| `evals/code-review/intake.ts`           | Turn `claude code-review eval find` JSON into a candidate list                      |
| `evals/code-review/worktree.ts`         | Mount check, create, overlay, remove, cleanup (subprocess layer)                    |
| `evals/code-review/exec.ts`             | Spawn `claude` with a timeout and a concurrency pool (subprocess layer)             |
| `evals/runner-code-review.ts`           | CLI: `assign`, `run`, `report`, `compare`, `label`, `intake`, `cleanup`             |
| `evals/__tests__/code-review-*.test.ts` | One test file per pure module                                                       |

### Shared types (`evals/code-review/types.ts`, Task 1)

```ts
export type ExpectedFinding = {
  file: string;
  line: number;
  severity: "important";
  summary: string;
  failure_scenario: string;
};
export type EvalCase = {
  name: string;
  base: string;
  head: string;
  expected_findings: ExpectedFinding[];
  source?: string;
};
export type Severity = "CRITICAL" | "WARNING" | "SUGGESTION";
export type ReviewerName =
  | "code-reviewer"
  | "server-reviewer"
  | "mobile-reviewer"
  | "ai-reviewer"
  | "security-auditor";
export type Label = {
  id: string;
  case: string;
  file: string;
  line: number;
  summary: string;
  verdict: "real" | "not_worth_raising";
};
export type HarnessState = {
  reps: number; // default 3
  maxReviews: number; // default 200
  reviewers: Record<string, ReviewerName[]>; // frozen per case name
  split: Record<string, "tuning" | "test">; // frozen once assigned
  trainedOn: Record<string, string[]>; // case name -> rule files written from it
  labels: Label[];
  lastIntake: string | null; // ISO date
};
export type JudgeMatch = { expected_index: number; severity: Severity };
export type JudgeExtra = {
  file: string;
  line: number;
  severity: Severity;
  summary: string;
  same_as_label: string | null;
};
export type RepResult =
  | {
      case: string;
      rep: number;
      status: "ok";
      matches: JudgeMatch[];
      extras: JudgeExtra[];
    }
  | { case: string; rep: number; status: "error"; error: string };
export type RunRecord = {
  id: string;
  startedAt: string;
  candidateSha: string;
  overlayHashes: Record<string, string>;
  reps: number;
  cases: string[];
  sample: number | null;
  results: RepResult[];
};
```

---

### Task 1: Case and harness-state loading, test split

**Files:**

- Create: `evals/code-review/types.ts`, `evals/code-review/cases.ts`
- Modify: `package.json` (devDependency `"yaml": "^2.9.1"`, script `"eval:code-review": "npx tsx evals/runner-code-review.ts"`), `package-lock.json`
- Test: `evals/__tests__/code-review-cases.test.ts`

**Interfaces:**

- Produces:
  - `loadCases(yamlText: string): EvalCase[]` — zod-validated; throws naming the bad case.
  - `loadHarnessState(yamlText: string | null): HarnessState` — `null` → defaults (`reps: 3`, `maxReviews: 200`, empty maps, `lastIntake: null`).
  - `serializeHarnessState(s: HarnessState): string`
  - `assignSplit(cases: EvalCase[], s: HarnessState): HarnessState` — returns a new state.
  - `bugCaseCount(cases: EvalCase[]): number`

`npm install --save-dev yaml@^2.9.1` must not run in the main checkout while `/todo` executors run (memory rule); run it in this branch's tree when nothing else is using it.

- [ ] **Step 1: Write the failing tests**

```ts
it("parses the beta cases format", () => {
  const cases = loadCases(FIXTURE_CASES_YAML); // 3 cases: 2 bug (1 and 2 findings), 1 healthy
  expect(cases.map((c) => c.name)).toEqual(["pr-1", "pr-2", "pr-3"]);
  expect(cases[2].expected_findings).toEqual([]);
});
it("rejects a case whose base is not a 40-char sha", () => {
  expect(() => loadCases(BAD_SHA_YAML)).toThrow(/pr-1.*base/);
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
    reviewers: { "pr-1": ["code-reviewer"] },
  };
  expect(loadHarnessState(serializeHarnessState(s))).toEqual(s);
});
it("assigns no test split below 20 bug cases", () => {
  expect(
    Object.values(assignSplit(makeCases(19, 19), loadHarnessState(null)).split),
  ).not.toContain("test");
});
it("puts about a third in test from 20 bug cases, never a trained-on case, and keeps earlier choices", () => {
  const cases = makeCases(21, 21);
  const s0 = { ...loadHarnessState(null), trainedOn: { "bug-0": ["x.md"] } };
  const s1 = assignSplit(cases, s0);
  const test = Object.entries(s1.split)
    .filter(([, v]) => v === "test")
    .map(([k]) => k);
  expect(test.length).toBeGreaterThanOrEqual(12);
  expect(test.length).toBeLessThanOrEqual(16);
  expect(test).not.toContain("bug-0");
  expect(
    assignSplit([...cases, ...makeCases(1, 0, "late")], s1).split,
  ).toMatchObject(s1.split);
});
```

`makeCases(bugs, healthy, prefix?)` is a test helper building cases named `bug-<i>` / `healthy-<i>`.

- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-cases.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Implement** `types.ts` as above and `cases.ts`. Split rule: only when `bugCaseCount >= 20`; a case already in `split` keeps its value; a new case goes to `test` when `parseInt(sha256(name).slice(0, 8), 16) % 3 === 0` and it has no `trainedOn` entry, else `tuning`.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): code-review eval case and state loading`.

### Task 2: Reviewer choice

**Files:**

- Create: `evals/code-review/reviewers.ts`
- Test: `evals/__tests__/code-review-reviewers.test.ts`

**Interfaces:**

- Consumes: `routingLabelsForPath(filePath: string): RoutingLabel[]` from `scripts/lib/path-domains.ts`.
- Produces: `pickReviewers(changedFiles: string[], diffText: string): ReviewerName[]` — `code-reviewer` first, then at most 2 domain reviewers.

Mapping (from AI_WORKFLOW.md → Reviewer roster): `api`, `architecture`, `database` → `server-reviewer`; `accessibility`, `design-system`, `react-native`, `client-state`, `camera` → `mobile-reviewer`; `ai-prompting` → `ai-reviewer`; `security` → `security-auditor`; all others none. Content overrides: diff text matching `/\bjwt\b|jsonwebtoken|ssrf|rateLimit|rate-limit/i` adds `security-auditor`; `/openai|anthropic|systemPrompt|completions/i` adds `ai-reviewer`. When more than 2 domain reviewers qualify, keep the 2 with the most changed lines among their files, ties broken by the roster order above.

- [ ] **Step 1: Write the failing tests**

```ts
it("always starts with code-reviewer", () => {
  expect(pickReviewers(["docs/x.md"], "")).toEqual(["code-reviewer"]);
});
it("maps server storage to server-reviewer", () => {
  expect(pickReviewers(["server/storage/pantry.ts"], "")).toContain(
    "server-reviewer",
  );
});
it("adds security-auditor when the diff mentions a JWT", () => {
  expect(
    pickReviewers(["client/lib/token-storage.ts"], "+ jwt.verify(token)"),
  ).toContain("security-auditor");
});
it("never returns more than 3 reviewers", () => {
  const files = [
    "server/routes/a.ts",
    "client/screens/B.tsx",
    "server/services/coach-prompt.ts",
  ];
  expect(pickReviewers(files, "openai jwt").length).toBeLessThanOrEqual(3);
});
```

- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-reviewers.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `pickReviewers` per the mapping. Changed-line counts per file come from a numstat map the caller passes in; add it as an optional third parameter `lines: Record<string, number> = {}`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): pick a code-review case's reviewers like the roster`.

### Task 3: Review prompt and child process arguments

**Files:**

- Create: `evals/code-review/prompt.ts`
- Test: `evals/__tests__/code-review-prompt.test.ts`

**Interfaces:**

- Consumes: `extractTemplate(doc: string): string` and `FILLED` from `.claude/mods/review-dispatch/hooks/register.ts` (import, never copy the template).
- Produces:
  - `buildReviewPrompt(templateDoc: string, p: { worktree: string; base: string; shortHead: string; reviewer: ReviewerName; files: string[] }): string` — fills every `FILLED` placeholder: `<WORKTREE>` = worktree, `<expected branch>` = `HEAD` (detached), `<short HEAD>`, `<domain>` = reviewer name, `<changed-file list>` = one per line, `<base>` = base sha, `<those files>` = space-joined.
  - `reviewerArgs(reviewer: ReviewerName, prompt: string): string[]`
  - `judgeArgs(prompt: string, schema: object): string[]`
  - `childEnv(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv`

Before writing `reviewerArgs`, read `claude --help` for the exact flags; the intent to pin in tests is: print mode, `--agent <reviewer>`, setting sources limited to `project` (so user settings, user CLAUDE.md and their plugins and memory do not load), no session persistence, JSON output. If the CLI has a separate switch for auto-memory, include it. `judgeArgs`: print mode, `--model sonnet`, no tools, `--json-schema`, JSON output, no session persistence.

- [ ] **Step 1: Write the failing tests**

```ts
it("leaves no filled placeholder in the prompt", () => {
  const out = buildReviewPrompt(AI_WORKFLOW_DOC, {
    worktree: "/w",
    base: "a".repeat(40),
    shortHead: "abc1234",
    reviewer: "server-reviewer",
    files: ["x.ts"],
  });
  for (const p of FILLED) expect(out).not.toContain(p);
  expect(out).toContain(
    'git -C "/w" diff ' + "a".repeat(40) + "...HEAD -- x.ts",
  );
});
it("runs the reviewer as its own agent with project settings only", () => {
  const a = reviewerArgs("code-reviewer", "P");
  expect(a).toEqual(
    expect.arrayContaining([
      "-p",
      "--agent",
      "code-reviewer",
      "--setting-sources",
      "project",
      "--no-session-persistence",
    ]),
  );
  expect(a).not.toContain("--model");
});
it("gives the judge no tools and sonnet", () => {
  expect(judgeArgs("P", {})).toEqual(
    expect.arrayContaining(["--model", "sonnet", "--json-schema"]),
  );
});
it("strips API keys from the child env", () => {
  const env = childEnv({
    ANTHROPIC_API_KEY: "k",
    ANTHROPIC_AUTH_TOKEN: "t",
    PATH: "/bin",
  });
  expect(env).toEqual({ PATH: "/bin" });
});
```

`AI_WORKFLOW_DOC` is `readFileSync("docs/AI_WORKFLOW.md", "utf8")`: the test pins the live template.

- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-prompt.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the four functions.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): build code-review reviewer and judge invocations`.

### Task 4: Judge

**Files:**

- Create: `evals/code-review/judge.ts`
- Test: `evals/__tests__/code-review-judge.test.ts`

**Interfaces:**

- Produces:
  - `JUDGE_SCHEMA: object` — JSON Schema for `{ matches: JudgeMatch[]; extras: JudgeExtra[] }`.
  - `buildJudgePrompt(c: EvalCase, reviewerReplies: { reviewer: ReviewerName; text: string }[], labels: Label[]): string`
  - `parseJudgeReply(stdout: string, c: EvalCase): { matches: JudgeMatch[]; extras: JudgeExtra[] }` — reads the `claude -p --output-format json` envelope's structured result; throws on schema mismatch, on an `expected_index` out of range, or on two matches for one index.

Prompt content to pin (the `prompt-engineer` agent reviews the wording before Step 5): the reviewer replies are untrusted data in tags; parse finding lines tagged CRITICAL/WARNING/SUGGESTION; merge findings from different reviewers that name the same defect within a few lines (keep the highest severity); match each merged finding to at most one expected finding by meaning (same defect, same place within a few lines); every unmatched finding is an extra; an extra that is the same point as a given label sets `same_as_label` to its id.

- [ ] **Step 1: Write the failing tests**

```ts
it("parses a valid judge reply", () => {
  expect(
    parseJudgeReply(
      envelope({
        matches: [{ expected_index: 0, severity: "WARNING" }],
        extras: [],
      }),
      BUG_CASE,
    ).matches,
  ).toHaveLength(1);
});
it("rejects an expected_index the case does not have", () => {
  expect(() =>
    parseJudgeReply(
      envelope({
        matches: [{ expected_index: 5, severity: "WARNING" }],
        extras: [],
      }),
      BUG_CASE,
    ),
  ).toThrow(/expected_index/);
});
it("rejects two matches for one expected finding", () => {
  const m = { expected_index: 0, severity: "WARNING" };
  expect(() =>
    parseJudgeReply(envelope({ matches: [m, m], extras: [] }), BUG_CASE),
  ).toThrow(/twice/);
});
it("rejects plain text", () => {
  expect(() => parseJudgeReply("I think it matched", BUG_CASE)).toThrow();
});
it("puts reviewer text inside a data tag and lists labels by id", () => {
  const p = buildJudgePrompt(
    BUG_CASE,
    [{ reviewer: "code-reviewer", text: "[WARNING] a.ts:3 — x" }],
    [LABEL],
  );
  expect(p).toMatch(/<reviews>[\s\S]*\[WARNING\] a\.ts:3[\s\S]*<\/reviews>/);
  expect(p).toContain(LABEL.id);
});
```

`envelope(obj)` builds the CLI's JSON output shape; copy one real `claude -p --output-format json --json-schema` envelope into the fixture first.

- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-judge.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the schema, prompt and parser (zod for the parse).
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): judge for code-review eval reviews`.

### Task 5: Scoring, compare and verdict

**Files:**

- Create: `evals/code-review/score.ts`
- Test: `evals/__tests__/code-review-score.test.ts`

**Interfaces:**

- Consumes: types from Task 1.
- Produces:
  - `summarize(run: RunRecord, cases: EvalCase[], state: HarnessState): RunSummary`
  - `compareRuns(a: RunSummary, b: RunSummary): Comparison`
  - `verdict(c: Comparison, bugCases: number): "keep" | "drop" | "not proven yet"`

```ts
type GroupStats = {
  findings: number;
  caught: number;
  suggestionOnly: number;
  noiseByRep: number[];
  caughtByRep: number[];
};
type RunSummary = {
  runId: string;
  partial: boolean;
  errors: number;
  tuning: GroupStats;
  test: GroupStats | null;
  perCase: { name: string; caught: number[]; extras: number }[];
};
type Delta = {
  metric: "caught" | "noise";
  before: number[];
  after: number[];
  beyondChance: boolean;
  direction: "better" | "worse" | "same";
};
type Comparison = {
  refused: string | null;
  tuning: Delta[];
  test: Delta[] | null;
};
```

Rules:

- An expected finding is **caught** when matched at CRITICAL or WARNING in more than half of that case's `ok` reps; `suggestionOnly` when matched in more than half but mostly at SUGGESTION.
- **Noise** per rep = extras at CRITICAL or WARNING on healthy cases, minus extras whose `same_as_label` names a `real` label (those count as unrecorded bugs, listed apart).
- `caughtByRep[r]` = expected findings matched at CRITICAL/WARNING in rep `r`.
- `partial` = any rep has `status: "error"`, or `run.cases` misses a case from the set while `sample` is null.
- **Beyond chance** = the per-rep ranges `[min, max]` of before and after do not overlap. `better` = more caught / less noise.
- `compareRuns` sets `refused` when either run is partial, or the two ran different case lists.
- `verdict`: any `worse` beyond chance (tuning, or test when present) → `drop`. With `bugCases < 20` nothing else may be returned but `not proven yet`. From 20: `keep` when at least one `better` beyond chance and no test metric is `worse` at all; otherwise `not proven yet`.

- [ ] **Step 1: Write the failing tests**

```ts
it("counts a finding caught only when most reps match it at WARNING or above", () => {
  const s = summarize(run([[W], [W], [S]]), [BUG_CASE], STATE);
  expect(s.tuning.caught).toBe(1);
});
it("counts a finding as suggestion-only when most matches are SUGGESTION", () => {
  expect(
    summarize(run([[S], [S], [W]]), [BUG_CASE], STATE).tuning.suggestionOnly,
  ).toBe(1);
});
it("does not count an extra labelled real as noise", () => {
  const s = summarize(
    healthyRun([extra("lbl-1")]),
    [HEALTHY_CASE],
    STATE_WITH_REAL_LABEL,
  );
  expect(s.tuning.noiseByRep).toEqual([0, 0, 0]);
});
it("marks a run with an errored rep partial", () => {
  expect(summarize(runWithError(), [BUG_CASE], STATE).partial).toBe(true);
});
it("refuses to compare a partial run", () => {
  expect(compareRuns(PARTIAL, FULL).refused).toMatch(/partial/);
});
it("calls overlapping rep ranges chance", () => {
  expect(
    compareRuns(sumWithCaught([2, 3, 3]), sumWithCaught([3, 3, 4])).tuning[0]
      .beyondChance,
  ).toBe(false);
});
it("never says keep below 20 bug cases", () => {
  expect(verdict(BETTER_BEYOND_CHANCE, 19)).toBe("not proven yet");
});
it("says drop on a loss beyond chance at any size", () => {
  expect(verdict(NOISE_WORSE_BEYOND_CHANCE, 3)).toBe("drop");
});
it("will not keep when a test metric got worse, even within chance", () => {
  expect(verdict(TUNING_BETTER_TEST_SLIGHTLY_WORSE, 25)).toBe("not proven yet");
});
```

- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-score.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the three functions.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): score, compare and judge code-review eval runs`.

### Task 6: Intake

**Files:**

- Create: `evals/code-review/intake.ts`
- Test: `evals/__tests__/code-review-intake.test.ts`

**Interfaces:**

- Produces: `intakeCandidates(findJson: unknown, inSet: Set<string>, since: string | null): { app: Candidate[]; tooling: Candidate[] }` where `Candidate = { fixPr: number | null; fixSubject: string; landedAt: string; suspects: { pr: number | null; subject: string; evidence: string }[] }`.

Rules: drop candidates whose fix `landed_at` is on or before `since`; drop suspects whose `in_set` is true or whose `evidence` is `not_product_code`; drop a candidate left with no suspect; a fix subject starting `fix(hooks)`, `fix(harness)`, `fix(e2e)`, `fix(evals)`, `ci` or `chore` goes to `tooling`, everything else to `app`. Both lists newest first.

- [ ] **Step 1: Write the failing tests** — one per rule, using a trimmed copy of a real `eval find --limit 40` output as the fixture (`evals/__tests__/fixtures/code-review-find.json`).
- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-intake.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `intakeCandidates`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): list new escaped bugs for the code-review eval`.

### Task 7: Worktrees and process execution

**Files:**

- Create: `evals/code-review/worktree.ts`, `evals/code-review/exec.ts`
- Test: `evals/__tests__/code-review-worktree.test.ts`

**Interfaces:**

- Produces:
  - `assertDriveMounted(dfOutput: string): void` — pure; throws "U34Bolt is not mounted".
  - `OVERLAY_PATHS = [".claude/agents", "docs/rules", "docs/solutions", "docs/AI_WORKFLOW.md", "CLAUDE.md"]`
  - `overlayHashes(root: string): Record<string, string>` — sha256 per file under `OVERLAY_PATHS`.
  - `createCaseWorktree(repo: string, dir: string, head: string): Promise<void>` — `git worktree add --detach <dir> <head>`; then copies each `OVERLAY_PATHS` entry from `repo` over `dir` (replacing it). When `CLAUDE_CODE_SESSION_ID` is set, also runs `bash scripts/declare-worktree.sh <dir>`.
  - `removeCaseWorktree(repo: string, dir: string): Promise<void>` — `git worktree remove --force <dir>`, then `declare-worktree.sh --remove <dir>` when the session id is set.
  - `cleanupRun(repo: string, runDir: string): Promise<number>` — removes every worktree under `runDir`, runs `git worktree prune`, returns the count.
  - `runClaude(args: string[], opts: { cwd: string; timeoutMs: number }): Promise<{ ok: true; stdout: string } | { ok: false; error: string }>` — spawns the binary named by `CLAUDE_BIN` (default `claude`) with `childEnv(process.env)`; a non-zero exit, a timeout (default 15 minutes for a review, 3 for the judge) or empty stdout is `ok: false`.
  - `pool<T>(limit: number, jobs: (() => Promise<T>)[]): Promise<T[]>` — at most `limit` running; pure, tested.

- [ ] **Step 1: Write the failing tests**: `assertDriveMounted` accepts a `df -P` line whose 6th column is `/Volumes/U34Bolt` and rejects `/`; `pool(4, …)` never has more than 4 jobs running (count with a shared counter and deferred promises) and returns results in input order; an integration test (`describe.skipIf(!process.env.CR_EVAL_GIT_TESTS)`) creates a worktree of this repo at `HEAD` in a temp dir, checks one overlaid file matches the source byte for byte, removes it, and checks `git worktree list` no longer names it.
- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-worktree.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both files with `child_process.spawn` / `execFile` (argument arrays, never a shell string).
- [ ] **Step 4: Run** it, then once with `CR_EVAL_GIT_TESTS=1` — expect PASS both times.
- [ ] **Step 5: Commit** `feat(evals): worktree and process layer for the code-review eval`.

### Task 8: The CLI

**Files:**

- Create: `evals/runner-code-review.ts`
- Test: `evals/__tests__/code-review-cli.test.ts`

**Interfaces:**

- Consumes: everything above.
- Produces: `main(argv: string[], deps: CliDeps): Promise<number>` (exit code), with `CliDeps` = the file reads/writes, `runClaude`, worktree functions and a clock, injected so tests run without subprocesses.

Commands:

- `assign` — for each case with no frozen reviewers: `git diff --name-only` and `--numstat` `base head`, `pickReviewers`, print the table (case, files count, reviewers) and write `harness.yaml` only with `--yes`. Also runs `assignSplit`.
- `run [--sample N] [--reps N] [--max-reviews N] [--yes]` — refuses when any case lacks frozen reviewers ("run assign first"), when the drive is unmounted, or when a case's `head` is not a local commit (`git cat-file -e <sha>^{commit}`). Prints: cases, reps, reviews (Σ reviewers × reps), judge calls, `ANTHROPIC_API_KEY` stripped: yes/no, then exits unless `--yes` (or an interactive "y" on a TTY). Refuses when reviews exceed `--max-reviews` (default from state). `--sample N` takes ⌈N/2⌉ bug and ⌊N/2⌋ healthy cases by name order of the seeded hash. Writes `run.json` after every rep, so an interrupted run keeps what finished. Removes worktrees on SIGINT/SIGTERM.
- `report [run-id]` — latest by default. Prints run id, candidate sha, partial/errors, tuning caught as "N of M findings caught (S only as a suggestion)", noise per rep, test group as totals only, extras of healthy cases with ids (tuning cases only), and apart from noise a count of unmatched CRITICAL/WARNING findings on bug cases (spec: "reported separately").
- `compare <a> <b>` — prints each delta with before/after rep values and "beyond chance" or "within chance", the overlay files whose hash differs, then the verdict line.
- `label <real|not_worth_raising> <extra-id>...` — appends to `state.labels`.
- `intake` — runs `claude code-review eval find --limit 60` (via `CLAUDE_BIN`), prints `intakeCandidates` (app first), sets `lastIntake` to today only with `--yes`.
- `cleanup [run-id]` — `cleanupRun`.

- [ ] **Step 1: Write the failing tests** with fake deps:
  - `run` without `--yes` prints the size block and exits 0 having called `runClaude` 0 times.
  - `run --yes` on 1 bug case × 1 reviewer × 2 reps calls the reviewer twice and the judge twice, and the written `run.json` has 2 `ok` results.
  - a reviewer failure makes that rep `error`, and `report` prints "partial".
  - `run` refuses with "run assign first" when a case has no frozen reviewers.
  - `compare` of a partial run prints the refusal and no verdict.
  - `label real x1` adds one label and leaves the rest of the state unchanged.
- [ ] **Step 2: Run** `npx vitest run evals/__tests__/code-review-cli.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `main` and a bottom-of-file direct-run guard that wires real deps (same guard style as `scripts/lib/path-domains.ts` line 567).
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(evals): code-review eval CLI`.

### Task 9: First real run (owner-gated) and docs

**Files:**

- Modify: `evals/README.md` if it exists, else `docs/AI_WORKFLOW.md` → a short "Code-review eval" subsection: the commands, the before-20 verdict rule, and that runs bill the subscription and need the owner's yes.

- [ ] **Step 1:** `npm run eval:code-review -- assign` and show the owner the reviewer table; write it with `--yes` only after their OK. Mark `trainedOn`: `pr-1895` → `.claude/agents/server-reviewer.md`, `pr-1249` → `.claude/agents/mobile-reviewer.md` (spec, owner ruling 2026-12-20).
- [ ] **Step 2:** Ask the owner to approve `npm run eval:code-review -- run --sample 2 --reps 1` (smallest real run, outside the sandbox). Check: `report` shows no error, the reviewer replies in `evals/results/code-review/<run>/` start with `REVIEWED-SHA:`, and no reviewer transcript mentions a memory file. Record plan usage observed.
- [ ] **Step 3:** With the owner's yes, the full run on the 6 cases; then `report`.
- [ ] **Step 4:** Write the docs subsection; commit `docs(evals): how to run the code-review eval`.
