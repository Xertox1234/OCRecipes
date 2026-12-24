import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  assertDriveMounted,
  createCaseWorktree,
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
