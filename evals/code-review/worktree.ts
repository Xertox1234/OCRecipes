// One detached git worktree per case, at the PR's merge head, with the
// candidate prompts and rules copied over it (spec: "candidate tree overlay").
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const DRIVE = "/Volumes/U34Bolt";
export const RUNS_ROOT = `${DRIVE}/OCRecipes/tmp/cr-eval`;

export const OVERLAY_PATHS = [
  ".claude/agents",
  "docs/rules",
  "docs/solutions",
  "docs/AI_WORKFLOW.md",
  "CLAUDE.md",
];

/** `df -P /Volumes/U34Bolt` output must name the drive as the mount point. */
export function assertDriveMounted(dfOutput: string): void {
  const row = dfOutput.trim().split("\n")[1] ?? "";
  if (row.trim().split(/\s+/)[5] !== DRIVE) {
    throw new Error("U34Bolt is not mounted");
  }
}

function filesUnder(root: string, rel: string): string[] {
  const abs = path.join(root, rel);
  if (!existsSync(abs)) return [];
  if (!statSync(abs).isDirectory()) return [rel];
  return readdirSync(abs)
    .sort()
    .flatMap((name) => filesUnder(root, path.join(rel, name)));
}

/** sha256 of every file under OVERLAY_PATHS, keyed by repo-relative path. */
export function overlayHashes(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of OVERLAY_PATHS.flatMap((p) => filesUnder(root, p))) {
    out[rel] = createHash("sha256")
      .update(readFileSync(path.join(root, rel)))
      .digest("hex");
  }
  return out;
}

async function declare(repo: string, args: string[]): Promise<void> {
  if (!process.env.CLAUDE_CODE_SESSION_ID) return;
  await run("bash", [path.join(repo, "scripts/declare-worktree.sh"), ...args], {
    cwd: repo,
  });
}

export async function createCaseWorktree(
  repo: string,
  dir: string,
  head: string,
): Promise<void> {
  await run("git", ["-C", repo, "worktree", "add", "--detach", dir, head]);
  try {
    for (const rel of OVERLAY_PATHS) {
      const src = path.join(repo, rel);
      const dest = path.join(dir, rel);
      // Replace, not merge: a rule file the candidate deleted must be gone.
      rmSync(dest, { recursive: true, force: true });
      if (existsSync(src)) cpSync(src, dest, { recursive: true });
    }
    // The script compares against git's resolved top level (/var → /private/var).
    await declare(repo, [realpathSync(dir)]);
  } catch (e) {
    // Never leave a half-built worktree behind.
    await run("git", ["-C", repo, "worktree", "remove", "--force", dir]).catch(
      () => undefined,
    );
    throw e;
  }
}

export async function removeCaseWorktree(
  repo: string,
  dir: string,
): Promise<void> {
  const real = existsSync(dir) ? realpathSync(dir) : dir;
  await run("git", ["-C", repo, "worktree", "remove", "--force", dir]);
  await declare(repo, ["--remove", real]);
}

/** Removes every worktree under runDir, prunes git's list, returns the count. */
export async function cleanupRun(
  repo: string,
  runDir: string,
): Promise<number> {
  const { stdout } = await run("git", [
    "-C",
    repo,
    "worktree",
    "list",
    "--porcelain",
  ]);
  // git prints resolved paths.
  const prefix =
    (existsSync(runDir) ? realpathSync(runDir) : path.resolve(runDir)) +
    path.sep;
  const dirs = stdout
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length))
    .filter((d) => d.startsWith(prefix));
  for (const d of dirs) await removeCaseWorktree(repo, d);
  await run("git", ["-C", repo, "worktree", "prune"]);
  return dirs.length;
}
