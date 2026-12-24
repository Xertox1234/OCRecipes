// Runs child `claude` sessions (argument arrays, never a shell string) with a
// timeout, and caps how many run at once.
import { spawn, type ChildProcess } from "node:child_process";
import { childEnv } from "./prompt";

export const REVIEW_TIMEOUT_MS = 15 * 60_000;
export const JUDGE_TIMEOUT_MS = 3 * 60_000;

/** Live children, so an interrupt can stop them. */
export const liveChildren = new Set<ChildProcess>();

/** Signals a child and everything it started (each child leads its own group). */
export function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The whole group is already gone.
  }
}

export type ClaudeResult =
  | { ok: true; stdout: string }
  | { ok: false; error: string };

export function runClaude(
  args: string[],
  opts: { cwd: string; timeoutMs: number; bin?: string },
): Promise<ClaudeResult> {
  const bin = opts.bin ?? process.env.CLAUDE_BIN ?? "claude";
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      env: childEnv(process.env),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // its own process group, so killTree reaches descendants
    });
    liveChildren.add(child);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child, "SIGTERM");
      killTimer = setTimeout(() => {
        killTree(child, "SIGKILL");
        // "close" waits for every holder of the pipes; do not wait past here.
        done({ ok: false, error: `timed out after ${opts.timeoutMs} ms` });
      }, 5_000);
    }, opts.timeoutMs);
    const done = (r: ClaudeResult) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      liveChildren.delete(child);
      resolve(r);
    };
    child.on("error", (e) => done({ ok: false, error: e.message }));
    child.on("close", (code) => {
      const tail = stderr.trim().split("\n").slice(-3).join(" | ");
      if (timedOut) {
        done({ ok: false, error: `timed out after ${opts.timeoutMs} ms` });
      } else if (code !== 0) {
        done({ ok: false, error: `exit ${code}${tail ? `: ${tail}` : ""}` });
      } else if (stdout.trim() === "") {
        done({ ok: false, error: "no output" });
      } else {
        done({ ok: true, stdout });
      }
    });
  });
}

/** Runs jobs with at most `limit` in flight; results keep input order. */
export async function pool<T>(
  limit: number,
  jobs: (() => Promise<T>)[],
): Promise<T[]> {
  const results = new Array<T>(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      results[i] = await jobs[i]();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, jobs.length) }, worker),
  );
  return results;
}
