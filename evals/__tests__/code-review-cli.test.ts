import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { main, type CliDeps } from "../runner-code-review";
import type { ClaudeResult } from "../code-review/exec";

const ROOT = "/repo";
const A = "a".repeat(40);
const B = "b".repeat(40);
const CASES = path.join(ROOT, ".claude/code-review/eval/cases.yaml");
const STATE = path.join(ROOT, ".claude/code-review/eval/harness.yaml");
const RESULTS = path.join(ROOT, "evals/results/code-review");

const CASES_YAML = `
cases:
  - name: pr-1
    base: ${A}
    head: ${B}
    expected_findings:
      - file: a.ts
        line: 3
        severity: important
        summary: the bug
        failure_scenario: it breaks
`;
const FROZEN = `reviewers:\n  pr-1: [code-reviewer]\n`;

const env = (o: unknown) =>
  JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: typeof o === "string" ? o : JSON.stringify(o),
    structured_output: typeof o === "string" ? undefined : o,
  });

const REVIEW_OK: ClaudeResult = {
  ok: true,
  stdout: env("REVIEWED-SHA: bbbbbbb\n[WARNING] a.ts:3 — the bug"),
};
const JUDGE_OK: ClaudeResult = {
  ok: true,
  stdout: env({
    matches: [{ expected_index: 0, severity: "WARNING" }],
    extras: [],
  }),
};

type Fake = {
  deps: CliDeps;
  files: Map<string, string>;
  out: string[];
  calls: { kind: "review" | "judge" | "other"; args: string[] }[];
};

function fake(opts: {
  state?: string;
  review?: () => ClaudeResult;
  judge?: () => ClaudeResult;
  /** Reply to `claude code-review eval find` (what intake calls). */
  find?: () => ClaudeResult;
  df?: string;
  missingHead?: boolean;
  confirm?: boolean;
  onInterrupt?: (cb: () => Promise<void>) => void;
  cleanupRun?: (dir: string) => Promise<number>;
}): Fake {
  const files = new Map<string, string>([[CASES, CASES_YAML]]);
  if (opts.state !== undefined) files.set(STATE, opts.state);
  const out: string[] = [];
  const calls: Fake["calls"] = [];
  let clock = Date.parse("2026-12-20T10:00:00Z");
  const deps: CliDeps = {
    root: ROOT,
    readFile: (p) => files.get(p) ?? null,
    writeFile: (p, s) => void files.set(p, s),
    mkdirp: () => undefined,
    listDir: (dir) => [
      ...new Set(
        [...files.keys()]
          .filter((k) => k.startsWith(dir + "/"))
          .map((k) => k.slice(dir.length + 1).split("/")[0]),
      ),
    ],
    git: async (args) => {
      if (args[0] === "cat-file") {
        if (opts.missingHead) throw new Error("missing");
        return "";
      }
      if (args.includes("--name-only")) return "a.ts\n";
      if (args.includes("--numstat")) return "4\t1\ta.ts\n";
      if (args[0] === "rev-parse") return "c".repeat(40) + "\n";
      return "+ diff text";
    },
    runClaude: async (args) => {
      if (args.includes("--agent")) {
        calls.push({ kind: "review", args });
        return (opts.review ?? (() => REVIEW_OK))();
      }
      if (args.includes("--json-schema")) {
        calls.push({ kind: "judge", args });
        return (opts.judge ?? (() => JUDGE_OK))();
      }
      calls.push({ kind: "other", args });
      return (opts.find ?? (() => ({ ok: false, error: "unexpected" })))();
    },
    createWorktree: async () => undefined,
    removeWorktree: async () => undefined,
    cleanupRun: opts.cleanupRun ?? (async () => 0),
    df: async () =>
      opts.df ??
      "Filesystem 512-blocks Used Available Capacity Mounted on\n/dev/disk5s1 1 1 1 1% /Volumes/U34Bolt\n",
    loadTemplate: async () => ({
      template: "review <WORKTREE> <base> <those files> <domain>",
      filled: ["<WORKTREE>", "<base>", "<those files>", "<domain>"],
    }),
    overlayHashes: () => ({ "CLAUDE.md": "h1" }),
    now: () => new Date((clock += 60_000)),
    out: (s) => void out.push(s),
    confirm: async () => opts.confirm ?? false,
    onInterrupt: opts.onInterrupt ?? (() => undefined),
    env: { NODE_ENV: "test" },
  };
  return { deps, files, out, calls };
}

const text = (f: Fake) => f.out.join("\n");
const runJsons = (f: Fake) =>
  [...f.files.keys()].filter(
    (k) => k.startsWith(RESULTS) && k.endsWith("run.json"),
  );

describe("code-review eval CLI", () => {
  it("run without --yes prints the size and spends nothing", async () => {
    const f = fake({ state: FROZEN });
    expect(await main(["run", "--reps", "2"], f.deps)).toBe(0);
    expect(text(f)).toMatch(/reviews: 2/);
    expect(text(f)).toMatch(/judge calls: 2/);
    expect(f.calls).toHaveLength(0);
  });

  it("run --yes reviews and judges each rep, and writes run.json", async () => {
    const f = fake({ state: FROZEN });
    expect(await main(["run", "--reps", "2", "--yes"], f.deps)).toBe(0);
    expect(f.calls.filter((c) => c.kind === "review")).toHaveLength(2);
    expect(f.calls.filter((c) => c.kind === "judge")).toHaveLength(2);
    const [file] = runJsons(f);
    const run = JSON.parse(f.files.get(file) ?? "{}");
    expect(run.results.map((r: { status: string }) => r.status)).toEqual([
      "ok",
      "ok",
    ]);
  });

  it("a reviewer failure makes that rep an error and the report partial", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "timed out" } : REVIEW_OK),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const run = JSON.parse(f.files.get(runJsons(f)[0]) ?? "{}");
    expect(run.results.map((r: { status: string }) => r.status).sort()).toEqual(
      ["error", "ok"],
    );
    f.out.length = 0;
    await main(["report"], f.deps);
    expect(text(f)).toMatch(/partial/);
  });

  it("report lists each tuning finding the run missed, with its per-rep hits", async () => {
    const MISS: ClaudeResult = {
      ok: true,
      stdout: env({
        matches: [{ expected_index: 0, severity: "SUGGESTION" }],
        extras: [],
      }),
    };
    const f = fake({ state: FROZEN, judge: () => MISS });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    f.out.length = 0;
    await main(["report"], f.deps);
    expect(text(f)).toMatch(/Missed tuning findings \(1\):/);
    expect(text(f)).toMatch(
      /pr-1#0 {2}a\.ts:3 — the bug \(raised 0 of 2 reps, as a suggestion 2\)/,
    );
  });

  it("report never lists a held-out test case's findings", async () => {
    const f = fake({
      state: `${FROZEN}split:\n  pr-1: test\n`,
      judge: () => ({
        ok: true,
        stdout: env({ matches: [], extras: [] }),
      }),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    f.out.length = 0;
    await main(["report"], f.deps);
    expect(text(f)).toMatch(/Held-out test: 0 of 1/);
    expect(text(f)).not.toMatch(/Missed tuning/);
    expect(text(f)).not.toMatch(/the bug/);
  });

  it("report says nothing about misses when every tuning finding was caught", async () => {
    const f = fake({ state: FROZEN });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    f.out.length = 0;
    await main(["report"], f.deps);
    expect(text(f)).toMatch(/Tuning: 1 of 1/);
    expect(text(f)).not.toMatch(/Missed tuning/);
  });

  it("run --continue <id> reruns only that run's errored reps, into the same run", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "timed out" } : REVIEW_OK),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const [file] = runJsons(f);
    const id = path.basename(path.dirname(file));
    f.calls.length = 0;
    f.out.length = 0;

    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(0);
    expect(f.calls.filter((c) => c.kind === "review")).toHaveLength(1);
    expect(f.calls.filter((c) => c.kind === "judge")).toHaveLength(1);
    expect(runJsons(f)).toEqual([file]);
    const run = JSON.parse(f.files.get(file) ?? "{}");
    expect(
      run.results
        .map((r: { rep: number; status: string }) => `${r.rep}:${r.status}`)
        .sort(),
    ).toEqual(["0:ok", "1:ok"]);
    f.out.length = 0;
    await main(["report", id], f.deps);
    expect(text(f)).not.toMatch(/partial/);
  });

  it("run --continue refuses when the reviewer files changed since the run", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "timed out" } : REVIEW_OK),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const id = path.basename(path.dirname(runJsons(f)[0]));
    f.calls.length = 0;
    f.deps.overlayHashes = () => ({ "CLAUDE.md": "h2" });
    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/changed since run/);
    expect(f.calls).toHaveLength(0);
  });

  it("run --continue refuses when a case or its reviewers changed since the run", async () => {
    const partial = async () => {
      let n = 0;
      const f = fake({
        state: FROZEN,
        review: () =>
          n++ === 0 ? { ok: false, error: "timed out" } : REVIEW_OK,
      });
      await main(["run", "--reps", "2", "--yes"], f.deps);
      f.calls.length = 0;
      return { f, id: path.basename(path.dirname(runJsons(f)[0])) };
    };

    const moved = await partial();
    moved.f.files.set(
      CASES,
      CASES_YAML.replace(`head: ${B}`, `head: ${"d".repeat(40)}`),
    );
    expect(
      await main(["run", "--continue", moved.id, "--yes"], moved.f.deps),
    ).toBe(1);
    expect(text(moved.f)).toMatch(/pr-1 changed since run/);
    expect(moved.f.calls).toHaveLength(0);

    const refrozen = await partial();
    refrozen.f.files.set(
      STATE,
      `reviewers:\n  pr-1: [code-reviewer, mobile-reviewer]\n`,
    );
    expect(
      await main(["run", "--continue", refrozen.id, "--yes"], refrozen.f.deps),
    ).toBe(1);
    expect(text(refrozen.f)).toMatch(/pr-1 changed since run/);
    expect(refrozen.f.calls).toHaveLength(0);
  });

  it("run --continue refuses --reps or --sample", async () => {
    const f = fake({ state: FROZEN });
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const id = path.basename(path.dirname(runJsons(f)[0]));
    f.calls.length = 0;
    expect(
      await main(["run", "--continue", id, "--reps", "3", "--yes"], f.deps),
    ).toBe(1);
    expect(text(f)).toMatch(/--continue keeps the run's/);
    expect(f.calls).toHaveLength(0);
  });

  it("run --continue on a complete run retries nothing", async () => {
    const f = fake({ state: FROZEN });
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const id = path.basename(path.dirname(runJsons(f)[0]));
    f.calls.length = 0;
    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(0);
    expect(text(f)).toMatch(/nothing to retry/);
    expect(f.calls).toHaveLength(0);
  });

  it("retries a malformed judge reply once, then records an error", async () => {
    let n = 0;
    const once = fake({
      state: FROZEN,
      judge: () => (n++ === 0 ? { ok: true, stdout: "not json" } : JUDGE_OK),
    });
    await main(["run", "--reps", "1", "--yes"], once.deps);
    expect(once.calls.filter((c) => c.kind === "judge")).toHaveLength(2);
    expect(
      JSON.parse(once.files.get(runJsons(once)[0]) ?? "{}").results[0].status,
    ).toBe("ok");

    const always = fake({
      state: FROZEN,
      judge: () => ({ ok: true, stdout: "not json" }),
    });
    await main(["run", "--reps", "1", "--yes"], always.deps);
    expect(
      JSON.parse(always.files.get(runJsons(always)[0]) ?? "{}").results[0]
        .status,
    ).toBe("error");
  });

  it("refuses to run before reviewers are frozen", async () => {
    const f = fake({});
    expect(await main(["run", "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/run assign first/);
    expect(f.calls).toHaveLength(0);
  });

  it("refuses to run when the drive is not mounted", async () => {
    const f = fake({
      state: FROZEN,
      df: "Filesystem 512-blocks Used Available Capacity Mounted on\n/dev/x 1 1 1 1% /\n",
    });
    expect(await main(["run", "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/U34Bolt is not mounted/);
    expect(f.calls).toHaveLength(0);
  });

  it("refuses to run when a head commit is missing locally", async () => {
    const f = fake({ state: FROZEN, missingHead: true });
    expect(await main(["run", "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/pr-1.*not a local commit/);
    expect(f.calls).toHaveLength(0);
  });

  it("refuses a run larger than --max-reviews", async () => {
    const f = fake({ state: FROZEN });
    expect(
      await main(["run", "--reps", "3", "--max-reviews", "2", "--yes"], f.deps),
    ).toBe(1);
    expect(f.calls).toHaveLength(0);
  });

  describe("a reviewer that replies again after its review", () => {
    // A background command that ends after the review starts another turn: the
    // envelope's `result` is that turn's note, and the review moves to
    // `earlier_results` (seen in claude 2.1.356).
    const replies = (last: string, earlier: unknown): ClaudeResult => ({
      ok: true,
      stdout: JSON.stringify({
        ...JSON.parse(env(last)),
        earlier_results: earlier,
      }),
    });
    const review = (body: string) => `REVIEWED-SHA: bbbbbbb\n${body}`;
    const savedReply = (f: Fake) =>
      [...f.files].find(([k]) => k.endsWith("pr-1.r0.code-reviewer.txt"))?.[1];

    it("scores the review, not the note after it", async () => {
      const f = fake({
        state: FROZEN,
        review: () =>
          replies("The probe finished.", ["Starting.", review("the bug")]),
      });
      expect(await main(["run", "--reps", "1", "--yes"], f.deps)).toBe(0);
      expect(savedReply(f)).toBe(review("the bug"));
      const judge = f.calls.find((c) => c.kind === "judge");
      expect(judge?.args.at(-1)).toContain("the bug");
      expect(judge?.args.at(-1)).not.toContain("The probe finished.");
    });

    it.each(["", " \n"])(
      "keeps the review when the later reply is empty (%j)",
      async (last) => {
        const f = fake({
          state: FROZEN,
          review: () => replies(last, [review("the bug")]),
        });
        expect(await main(["run", "--reps", "1", "--yes"], f.deps)).toBe(0);
        expect(savedReply(f)).toBe(review("the bug"));
      },
    );

    it("still says so when no reply has any text", async () => {
      const f = fake({ state: FROZEN, review: () => replies("", []) });
      expect(await main(["run", "--reps", "1", "--yes"], f.deps)).toBe(1);
      expect(text(f)).toMatch(/reviewer returned no text/);
    });

    it("takes the latest review when there are several", async () => {
      const revised = fake({
        state: FROZEN,
        review: () => replies(review("final"), [review("first")]),
      });
      await main(["run", "--reps", "1", "--yes"], revised.deps);
      expect(savedReply(revised)).toBe(review("final"));

      const noted = fake({
        state: FROZEN,
        review: () => replies("note", [review("first"), review("second")]),
      });
      await main(["run", "--reps", "1", "--yes"], noted.deps);
      expect(savedReply(noted)).toBe(review("second"));
    });

    it.each([
      ["no reply is a review", ["Starting."]],
      ["earlier_results is not a list of texts", { 0: review("x") }],
      ["an entry is not text", [null, 3]],
    ])("is an error when %s", async (_name, earlier) => {
      const f = fake({
        state: FROZEN,
        review: () => replies("The probe finished.", earlier),
      });
      expect(await main(["run", "--reps", "1", "--yes"], f.deps)).toBe(1);
      expect(text(f)).toMatch(/did not review: The probe finished\./);
      expect(f.calls.filter((c) => c.kind === "judge")).toHaveLength(0);
    });
  });

  it("a reviewer STOP reply or a reply without REVIEWED-SHA is an error, not a miss", async () => {
    for (const reply of [
      "empty diff — wrong diff mode or wrong tree",
      "wrong working tree",
      "[WARNING] a.ts:3 — the bug",
    ]) {
      const f = fake({
        state: FROZEN,
        review: () => ({ ok: true, stdout: env(reply) }),
      });
      await main(["run", "--reps", "1", "--yes"], f.deps);
      const rec = JSON.parse(f.files.get(runJsons(f)[0]) ?? "{}");
      expect(
        rec.results.map((r: { status: string }) => r.status),
        reply,
      ).toEqual(["error"]);
      expect(f.calls.filter((c) => c.kind === "judge")).toHaveLength(0);
    }
  });

  it("starts no claude call after an interrupt", async () => {
    let interrupt: (() => Promise<void>) | undefined;
    const f = fake({
      state: FROZEN,
      onInterrupt: (cb) => void (interrupt = cb),
      review: () => {
        void interrupt?.();
        return REVIEW_OK;
      },
    });
    await main(["run", "--reps", "3", "--yes"], f.deps);
    expect(f.calls.filter((c) => c.kind === "judge")).toHaveLength(0);
  });

  it("refuses a run id that is not a timestamp id, before touching anything", async () => {
    const seen: string[] = [];
    const f = fake({
      state: FROZEN,
      cleanupRun: async (d) => (seen.push(d), 0),
    });
    for (const cmd of [
      ["cleanup", "../../Users"],
      ["report", "../x"],
      ["label", "real", "pr-1.0.0", "--run", "../x"],
    ]) {
      expect(await main(cmd, f.deps), cmd.join(" ")).toBe(1);
    }
    expect(seen).toEqual([]);
  });

  it("compare of a partial run prints the refusal and no verdict", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "boom" } : REVIEW_OK),
    });
    await main(["run", "--reps", "1", "--yes"], f.deps);
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const [a, b] = runJsons(f).map((p) => path.basename(path.dirname(p)));
    f.out.length = 0;
    expect(await main(["compare", a, b], f.deps)).toBe(1);
    expect(text(f)).toMatch(/partial/);
    expect(text(f)).not.toMatch(/Verdict/);
  });

  it("label real adds one label and leaves the rest of the state", async () => {
    const f = fake({
      state: FROZEN,
      judge: () => ({
        ok: true,
        stdout: env({
          matches: [],
          extras: [
            {
              file: "b.ts",
              line: 9,
              severity: "WARNING",
              summary: "missing await",
              same_as_label: null,
            },
          ],
        }),
      }),
    });
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const before = f.files.get(STATE);
    expect(await main(["label", "real", "pr-1.0.0"], f.deps)).toBe(0);
    const { loadHarnessState } = await import("../code-review/cases");
    const s0 = loadHarnessState(before ?? null);
    const s1 = loadHarnessState(f.files.get(STATE) ?? null);
    expect(s1.labels).toEqual([
      {
        id: expect.stringMatching(/^2026-12-20T[\d-]+Z:pr-1\.0\.0$/),
        case: "pr-1",
        file: "b.ts",
        line: 9,
        summary: "missing await",
        verdict: "real",
      },
    ]);
    expect({ ...s1, labels: [] }).toEqual({ ...s0, labels: [] });
  });

  it("label --run takes the extra from the named run, not the latest", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      judge: () => ({
        ok: true,
        stdout: env({
          matches: [],
          extras: [
            {
              file: "b.ts",
              line: 9,
              severity: "WARNING",
              summary: n++ === 0 ? "OLD finding" : "NEW finding",
              same_as_label: null,
            },
          ],
        }),
      }),
    });
    await main(["run", "--reps", "1", "--yes"], f.deps);
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const [first] = runJsons(f)
      .map((p) => path.basename(path.dirname(p)))
      .sort();
    expect(
      await main(["label", "real", "pr-1.0.0", "--run", first], f.deps),
    ).toBe(0);
    const { loadHarnessState } = await import("../code-review/cases");
    expect(loadHarnessState(f.files.get(STATE) ?? null).labels[0].summary).toBe(
      "OLD finding",
    );
  });

  const EXTRA = (summary: string): ClaudeResult => ({
    ok: true,
    stdout: env({
      matches: [],
      extras: [
        {
          file: "b.ts",
          line: 9,
          severity: "WARNING",
          summary,
          same_as_label: null,
        },
      ],
    }),
  });
  const HEALTHY = CASES_YAML.replace(
    /expected_findings:[\s\S]*$/,
    "expected_findings: []\n",
  );
  const ids = (f: Fake) =>
    runJsons(f)
      .map((p) => path.basename(path.dirname(p)))
      .sort();

  it("labels from two runs never replace each other or mark the other's extras", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      judge: () => EXTRA(n++ === 0 ? "OLD finding" : "NEW finding"),
    });
    f.files.set(CASES, HEALTHY);
    await main(["run", "--reps", "1", "--yes"], f.deps);
    await main(["run", "--reps", "1", "--yes"], f.deps);
    const [a, b] = ids(f);
    await main(["label", "real", "pr-1.0.0", "--run", a], f.deps);
    f.out.length = 0;
    await main(["report", b], f.deps);
    expect(text(f)).toMatch(/NEW finding$/m);
    f.out.length = 0;
    await main(["report", a], f.deps);
    expect(text(f)).toMatch(/OLD finding \(labelled\)$/m);
    await main(["label", "not_worth_raising", "pr-1.0.0", "--run", b], f.deps);
    const { loadHarnessState } = await import("../code-review/cases");
    expect(
      loadHarnessState(f.files.get(STATE) ?? null).labels.map((l) => [
        l.summary,
        l.verdict,
      ]),
    ).toEqual([
      ["OLD finding", "real"],
      ["NEW finding", "not_worth_raising"],
    ]);
  });

  it("compare refuses runs judged with different labels, and accepts equal ones", async () => {
    const f = fake({ state: FROZEN, judge: () => EXTRA("x") });
    f.files.set(CASES, HEALTHY);
    await main(["run", "--yes"], f.deps);
    await main(["run", "--yes"], f.deps);
    const [a, b] = ids(f);
    expect(await main(["compare", a, b], f.deps)).toBe(0);
    await main(["label", "real", "pr-1.0.0", "--run", b], f.deps);
    await main(["run", "--yes"], f.deps);
    const c = ids(f)[2];
    f.out.length = 0;
    expect(await main(["compare", b, c], f.deps)).toBe(1);
    expect(text(f)).toMatch(/different labels/);
    expect(text(f)).not.toMatch(/Verdict/);
  });

  it("compare refuses when a case or its reviewers changed", async () => {
    for (const change of [
      (f: Fake) =>
        f.files.set(CASES, CASES_YAML.replace("line: 3", "line: 900")),
      (f: Fake) =>
        f.files.set(
          STATE,
          "reviewers:\n  pr-1: [code-reviewer, mobile-reviewer]\n",
        ),
    ]) {
      const f = fake({ state: FROZEN });
      await main(["run", "--yes"], f.deps);
      change(f);
      await main(["run", "--yes"], f.deps);
      const [a, b] = ids(f);
      f.out.length = 0;
      expect(await main(["compare", a, b], f.deps)).toBe(1);
      expect(text(f)).toMatch(/pr-1 changed/);
      expect(text(f)).not.toMatch(/Verdict/);
    }
  });

  it("run --continue refuses when labels changed since the run", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "boom" } : REVIEW_OK),
      judge: () => EXTRA("x"),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const [id] = ids(f);
    await main(["label", "real", "pr-1.1.0"], f.deps);
    f.calls.length = 0;
    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/labels changed since run/);
    expect(f.calls).toHaveLength(0);
  });

  it("records the models a run used, and compare says when they differ", async () => {
    let model = "claude-a";
    const withModel = (r: ClaudeResult): ClaudeResult =>
      r.ok
        ? {
            ok: true,
            stdout: JSON.stringify({
              ...JSON.parse(r.stdout),
              modelUsage: { [model]: {} },
            }),
          }
        : r;
    const f = fake({
      state: FROZEN,
      review: () => withModel(REVIEW_OK),
      judge: () => withModel(JUDGE_OK),
    });
    await main(["run", "--yes"], f.deps);
    model = "claude-b";
    await main(["run", "--yes"], f.deps);
    const [a, b] = ids(f);
    f.out.length = 0;
    await main(["compare", a, b], f.deps);
    expect(text(f)).toMatch(/Models differ: claude-a → claude-b/);
  });

  const editRun = (
    f: Fake,
    id: string,
    edit: (r: Record<string, unknown>) => void,
  ) => {
    const file = path.join(RESULTS, id, "run.json");
    const run = JSON.parse(f.files.get(file) ?? "{}");
    edit(run);
    f.files.set(file, JSON.stringify(run));
  };

  it("compare refuses runs scored by judges with different instructions", async () => {
    const f = fake({ state: FROZEN });
    await main(["run", "--yes"], f.deps);
    await main(["run", "--yes"], f.deps);
    const [a, b] = ids(f);
    f.out.length = 0;
    expect(await main(["compare", a, b], f.deps)).toBe(0);
    expect(text(f)).toMatch(/Verdict/);
    expect(text(f)).not.toMatch(/judge/i);

    editRun(f, a, (r) => (r.judgeKey = "older"));
    f.out.length = 0;
    expect(await main(["compare", a, b], f.deps)).toBe(1);
    expect(text(f)).toMatch(/Not compared: the judge's instructions changed/);
    expect(text(f)).not.toMatch(/Verdict|Tuning/);
  });

  it("compare still reads runs from before the judge was recorded, and says so", async () => {
    const f = fake({ state: FROZEN });
    await main(["run", "--yes"], f.deps);
    await main(["run", "--yes"], f.deps);
    const [a, b] = ids(f);
    for (const gone of [[a], [a, b]]) {
      for (const id of gone) editRun(f, id, (r) => delete r.judgeKey);
      f.out.length = 0;
      expect(await main(["compare", a, b], f.deps)).toBe(0);
      expect(text(f)).toContain(
        `Judge instructions not recorded for ${gone.join(", ")}`,
      );
      expect(text(f)).toMatch(/Verdict/);
    }
  });

  it("run --continue refuses when the judge's instructions changed since the run", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "boom" } : REVIEW_OK),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const [id] = ids(f);
    editRun(f, id, (r) => (r.judgeKey = "older"));
    f.calls.length = 0;
    f.out.length = 0;
    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(1);
    expect(text(f)).toMatch(/judge's instructions changed since run/);
    expect(f.calls).toHaveLength(0);
  });

  it("run --continue never stamps today's judge on a run that recorded none", async () => {
    let n = 0;
    const f = fake({
      state: FROZEN,
      review: () => (n++ === 0 ? { ok: false, error: "boom" } : REVIEW_OK),
    });
    await main(["run", "--reps", "2", "--yes"], f.deps);
    const [id] = ids(f);
    editRun(f, id, (r) => delete r.judgeKey);
    expect(await main(["run", "--continue", id, "--yes"], f.deps)).toBe(0);
    const run = JSON.parse(f.files.get(runJsons(f)[0]) ?? "{}");
    expect(run.results).toHaveLength(2);
    expect(run).not.toHaveProperty("judgeKey");
  });

  describe("run --sample", () => {
    const bug = (n: number) =>
      CASES_YAML.slice(CASES_YAML.indexOf("  - name")).replace(
        "pr-1",
        `pr-${n}`,
      );
    const healthy = (n: number) =>
      bug(n).replace(/expected_findings:[\s\S]*$/, "expected_findings: []\n");
    const BUGS = [1, 2, 3, 4];
    const CLEAN = [11, 12, 13, 14];
    const ALL = [...BUGS.map(bug), ...CLEAN.map(healthy)];
    const STATE_ALL =
      "reviewers:\n" +
      [...BUGS, ...CLEAN].map((n) => `  pr-${n}: [code-reviewer]\n`).join("");
    const sampled = async (argv: string[], blocks = ALL) => {
      const f = fake({
        state: STATE_ALL,
        judge: () => ({ ok: true, stdout: env({ matches: [], extras: [] }) }),
      });
      f.files.set(CASES, `cases:\n${blocks.join("")}`);
      const code = await main(["run", "--reps", "1", ...argv], f.deps);
      const [file] = runJsons(f);
      return { f, code, run: JSON.parse(f.files.get(file) ?? "null") };
    };
    const split = (names: string[]) => {
      const bugs = names.filter((n) => BUGS.some((b) => n === `pr-${b}`));
      return [bugs.length, names.length - bugs.length];
    };

    it("takes half bug and half healthy cases, the odd one a bug", async () => {
      for (const [n, want] of [
        [1, [1, 0]],
        [4, [2, 2]],
        [5, [3, 2]],
      ] as const) {
        const { code, run, f } = await sampled(["--sample", `${n}`, "--yes"]);
        expect(code).toBe(0);
        expect(split(run.cases), `sample ${n}`).toEqual(want);
        expect(run.sample).toBe(n);
        expect(text(f)).toContain(`cases: ${n} (sample of 8)`);
        expect(f.calls.filter((c) => c.kind === "review")).toHaveLength(n);
        expect(run.results.map((r: { case: string }) => r.case).sort()).toEqual(
          [...run.cases].sort(),
        );
      }
    });

    it("picks the same cases whatever their order in the file", async () => {
      const a = await sampled(["--sample", "4", "--yes"]);
      const b = await sampled(["--sample", "4", "--yes"], [...ALL].reverse());
      expect([...b.run.cases].sort()).toEqual([...a.run.cases].sort());
    });

    it("runs every case without the flag, and records no sample", async () => {
      const { run } = await sampled(["--yes"]);
      expect(run.cases).toHaveLength(8);
      expect(run.sample).toBeNull();
    });

    it("refuses a size that is not a positive whole number", async () => {
      for (const bad of ["0", "-2", "1.5", "six"]) {
        const { f, code, run } = await sampled(["--sample", bad, "--yes"]);
        expect(code, bad).toBe(1);
        expect(text(f)).toMatch(/--sample needs a positive whole number/);
        expect(run).toBeNull();
        expect(f.calls).toHaveLength(0);
      }
    });

    it("is never compared with a run of other cases", async () => {
      const { f } = await sampled(["--sample", "4", "--yes"]);
      await main(["run", "--reps", "1", "--yes"], f.deps);
      const [a, b] = ids(f);
      f.out.length = 0;
      expect(await main(["compare", a, b], f.deps)).toBe(1);
      expect(text(f)).toMatch(/different cases/);
    });
  });

  describe("intake", () => {
    const FIND = readFileSync(
      path.join(__dirname, "fixtures/code-review-find.json"),
      "utf8",
    );
    const STATE_WITH_LABEL = `${FROZEN}split:
  pr-1: tuning
labels:
  - id: 2026-12-20T10-00-00-000Z:pr-1.0.0
    case: pr-1
    file: b.ts
    line: 9
    summary: missing await
    verdict: real
`;

    it("lists app and tooling fixes apart, and saves nothing without --yes", async () => {
      const f = fake({
        state: FROZEN,
        find: () => ({ ok: true, stdout: FIND }),
      });
      expect(await main(["intake"], f.deps)).toBe(0);
      expect(f.calls.map((c) => c.args)).toEqual([
        ["code-review", "eval", "find", "--limit", "60"],
      ]);
      const [app, tooling] = text(f).split("Tooling fixes (3):");
      expect(app).toMatch(/^App fixes \(4\):/);
      expect(app).toMatch(/ {2}#2266 \d{4}-\d{2}-\d{2} \S/);
      expect(app).toMatch(/ {6}suspect #\d+ \(\w+\) \S/);
      expect(tooling).toMatch(/#2412 /);
      expect(f.files.get(STATE)).toBe(FROZEN);
    });

    it("--yes saves the time from before the search and keeps the rest", async () => {
      const { loadHarnessState } = await import("../code-review/cases");
      let searchedAt = "";
      const f: Fake = fake({
        state: STATE_WITH_LABEL,
        find: () => {
          searchedAt = f.deps.now().toISOString();
          return { ok: true, stdout: FIND };
        },
      });
      expect(await main(["intake", "--yes"], f.deps)).toBe(0);
      const before = loadHarnessState(STATE_WITH_LABEL);
      const after = loadHarnessState(f.files.get(STATE) ?? null);
      expect(Date.parse(after.lastIntake ?? "")).toBeLessThan(
        Date.parse(searchedAt),
      );
      expect(before.labels).toHaveLength(1);
      expect({ ...after, lastIntake: null }).toEqual(before);

      // Everything in the fixture landed before that, so nothing is new now.
      f.out.length = 0;
      expect(await main(["intake"], f.deps)).toBe(0);
      expect(text(f)).toBe("App fixes (0):\nTooling fixes (0):");
    });

    it("leaves the last intake alone when the search fails or is unreadable", async () => {
      for (const [reply, message] of [
        [{ ok: false, error: "timed out" }, /eval find failed: timed out/],
        [{ ok: true, stdout: "not json" }, /JSON/],
        [{ ok: true, stdout: '{"nope":1}' }, /candidates/],
      ] as [ClaudeResult, RegExp][]) {
        const f = fake({ state: FROZEN, find: () => reply });
        expect(await main(["intake", "--yes"], f.deps)).toBe(1);
        expect(text(f)).toMatch(message);
        expect(f.files.get(STATE)).toBe(FROZEN);
      }
    });
  });

  it("cleanup needs a run id or --all", async () => {
    const seen: string[] = [];
    const f = fake({ cleanupRun: async (d) => (seen.push(d), 0) });
    expect(await main(["cleanup"], f.deps)).toBe(1);
    expect(seen).toEqual([]);
    expect(await main(["cleanup", "--all"], f.deps)).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("assign freezes reviewers and trained-on marks only with --yes", async () => {
    const f = fake({});
    await main(["assign"], f.deps);
    expect(f.files.has(STATE)).toBe(false);
    expect(text(f)).toMatch(/pr-1.*code-reviewer/);
    await main(
      ["assign", "--yes", "--trained-on", "pr-1=.claude/agents/x.md"],
      f.deps,
    );
    const { loadHarnessState } = await import("../code-review/cases");
    const s = loadHarnessState(f.files.get(STATE) ?? null);
    expect(s.reviewers["pr-1"]?.[0]).toBe("code-reviewer");
    expect(s.trainedOn["pr-1"]).toEqual([".claude/agents/x.md"]);
  });
});
