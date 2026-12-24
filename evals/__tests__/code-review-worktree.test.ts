import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  assertDriveMounted,
  createCaseWorktree,
  overlayHashes,
  removeCaseWorktree,
} from "../code-review/worktree";
import { pool, runClaude } from "../code-review/exec";

const ROOT = path.resolve(__dirname, "../..");

describe("assertDriveMounted", () => {
  const header = "Filesystem 512-blocks Used Available Capacity Mounted on\n";
  it("accepts df output whose mount point is the drive", () => {
    expect(() =>
      assertDriveMounted(
        header + "/dev/disk5s1 100 10 90 10% /Volumes/U34Bolt\n",
      ),
    ).not.toThrow();
  });
  it("rejects the laptop disk", () => {
    expect(() =>
      assertDriveMounted(header + "/dev/disk3s1 100 10 90 10% /\n"),
    ).toThrow("U34Bolt is not mounted");
  });
  it("rejects empty output", () => {
    expect(() => assertDriveMounted("")).toThrow("U34Bolt is not mounted");
  });
});

describe("pool", () => {
  it("never runs more than the limit and keeps input order", async () => {
    let running = 0;
    let peak = 0;
    const jobs = Array.from({ length: 10 }, (_, i) => async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5 + ((i * 7) % 11)));
      running -= 1;
      return i;
    });
    const out = await pool(4, jobs);
    expect(out).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(peak).toBe(4);
  });
});

describe("runClaude", () => {
  const sh = (script: string, timeoutMs = 5000) =>
    runClaude(["-c", script], { cwd: ROOT, timeoutMs, bin: "/bin/sh" });

  it("returns stdout on success", async () => {
    expect(await sh("printf hi")).toEqual({ ok: true, stdout: "hi" });
  });
  it("treats a non-zero exit as a failure", async () => {
    expect((await sh("printf hi; exit 3")).ok).toBe(false);
  });
  it("treats empty output as a failure", async () => {
    expect(await sh("true")).toMatchObject({ ok: false, error: /no output/ });
  });
  it("kills a child that outlives its timeout", async () => {
    expect(await sh("sleep 5", 100)).toMatchObject({
      ok: false,
      error: /timed out/,
    });
  });
  it("ends at the timeout even when a grandchild holds the pipe", async () => {
    const t = Date.now();
    expect(await sh("sleep 5 & wait", 100)).toMatchObject({
      ok: false,
      error: /timed out/,
    });
    expect(Date.now() - t).toBeLessThan(3000);
  });
  it("never passes an API key to the child", async () => {
    process.env.ANTHROPIC_API_KEY = "should-not-leak";
    try {
      expect(await sh('printf %s "${ANTHROPIC_API_KEY-unset}"')).toEqual({
        ok: true,
        stdout: "unset",
      });
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });
});

describe("overlay copy (throwaway repo)", () => {
  let parent = "";
  let repo = "";
  let dir = "";
  let head = "";
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  const put = (rel: string, body: string) => {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    writeFileSync(path.join(repo, rel), body);
  };
  const inCase = (rel: string) => readFileSync(path.join(dir, rel), "utf8");

  beforeEach(() => {
    // A git hook (pre-push) exports GIT_DIR and friends, which beat `git -C`.
    for (const k of Object.keys(process.env)) {
      if (k.startsWith("GIT_")) vi.stubEnv(k, undefined);
    }
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    vi.stubEnv("GIT_CONFIG_SYSTEM", "/dev/null");
    vi.stubEnv("CLAUDE_CODE_SESSION_ID", undefined);
    parent = realpathSync(mkdtempSync(path.join(tmpdir(), "cr-overlay-")));
    repo = path.join(parent, "repo");
    dir = path.join(parent, "case");
    mkdirSync(repo);
    git("init", "-q");

    // The old PR's head: no .claude/agents or docs/solutions yet.
    put("CLAUDE.md", "old");
    put("docs/AI_WORKFLOW.md", "old");
    put("docs/rules/kept.md", "old");
    put("docs/rules/dropped.md", "old");
    put("client/app.ts", "old");
    git("add", "-A");
    git(
      ...["-c", "user.name=t", "-c", "user.email=t@example.invalid"],
      ...["commit", "-q", "--no-verify", "-m", "head"],
    );
    head = git("rev-parse", "HEAD");

    // The candidate: uncommitted edits in the working tree.
    rmSync(path.join(repo, "docs/rules/dropped.md"));
    rmSync(path.join(repo, "docs/AI_WORKFLOW.md"));
    put("CLAUDE.md", "new");
    put("docs/rules/kept.md", "new");
    put("docs/solutions/deep/added.md", "new");
    put(".claude/agents/code-reviewer.md", "new");
    put("client/app.ts", "new");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(parent, { recursive: true, force: true });
  });

  it("gives the case the candidate's rules, additions and deletions included", async () => {
    await createCaseWorktree(repo, dir, head);
    expect(inCase("CLAUDE.md")).toBe("new");
    expect(inCase("docs/rules/kept.md")).toBe("new");
    expect(inCase("docs/solutions/deep/added.md")).toBe("new");
    expect(inCase(".claude/agents/code-reviewer.md")).toBe("new");
    expect(existsSync(path.join(dir, "docs/rules/dropped.md"))).toBe(false);
    expect(existsSync(path.join(dir, "docs/AI_WORKFLOW.md"))).toBe(false);
    // What the run records is what the reviewers were given.
    expect(Object.keys(overlayHashes(dir))).toHaveLength(4);
    expect(overlayHashes(dir)).toEqual(overlayHashes(repo));
  });

  it("leaves the code under review as the PR had it, and the candidate untouched", async () => {
    await createCaseWorktree(repo, dir, head);
    expect(inCase("client/app.ts")).toBe("old");
    expect(readFileSync(path.join(repo, "client/app.ts"), "utf8")).toBe("new");
    await removeCaseWorktree(repo, dir);
    expect(existsSync(dir)).toBe(false);
    expect(git("worktree", "list")).not.toContain(dir);
  });

  it("removes the half-built case when a later step fails", async () => {
    // With a session id it runs scripts/declare-worktree.sh, absent here.
    vi.stubEnv("CLAUDE_CODE_SESSION_ID", "test");
    await expect(createCaseWorktree(repo, dir, head)).rejects.toThrow(
      /declare-worktree/,
    );
    expect(existsSync(dir)).toBe(false);
    expect(git("worktree", "list")).not.toContain(dir);
  });
});

describe.skipIf(!process.env.CR_EVAL_GIT_TESTS)("case worktree (git)", () => {
  it("overlays the candidate files and removes cleanly", async () => {
    const parent = mkdtempSync(path.join(tmpdir(), "cr-eval-"));
    const dir = path.join(parent, "case");
    try {
      const head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim();
      await createCaseWorktree(ROOT, dir, head);
      expect(readFileSync(path.join(dir, "CLAUDE.md"))).toEqual(
        readFileSync(path.join(ROOT, "CLAUDE.md")),
      );
      await removeCaseWorktree(ROOT, dir);
      const list = execFileSync("git", ["-C", ROOT, "worktree", "list"], {
        encoding: "utf8",
      });
      expect(list).not.toContain(dir);
    } finally {
      rmSync(parent, { recursive: true, force: true });
      execFileSync("git", ["-C", ROOT, "worktree", "prune"]);
    }
  });
});
