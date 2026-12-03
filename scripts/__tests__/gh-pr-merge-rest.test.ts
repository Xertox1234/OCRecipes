import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/gh-pr-merge-rest.sh is the merge route for a Claude Code cloud session, where
// `gh pr merge` (GraphQL) is refused. It must run merge-review-guard on the canonical
// `gh pr merge <n>` shape and merge over REST only when that guard does not deny.

const SCRIPT = join(__dirname, "..", "gh-pr-merge-rest.sh");
const SHA = "d7aea6d702af7e70552b9dd842c5509ffaabc002";
const OTHER_SHA = "0000000000000000000000000000000000000000";

const FAKE_GH = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$GH_LOG"
for a in "$@"; do
  if [ "$a" = "PUT" ]; then
    if [ -n "\${FAKE_MERGE_FAIL:-}" ]; then
      echo '{"message":"Head branch was modified. Review and try the merge again."}'
      exit 1
    fi
    printf '{"sha":"feedfacefeedfacefeedfacefeedfacefeedface","merged":%s,"message":"m"}\\n' "\${FAKE_MERGED:-true}"
    exit 0
  fi
done
if [ -n "\${FAKE_READ_FAIL:-}" ]; then echo "gh: HTTP 404" >&2; exit 1; fi
printf '{"number":7,"head":{"sha":"%s"}}\\n' "$FAKE_HEAD"
`;

const FAKE_GUARD = `#!/usr/bin/env bash
cat > "$GUARD_STDIN_LOG"
printf '%s' "\${SKIP_MERGE_REVIEW:-unset}" > "$GUARD_ENV_LOG"
case "\${FAKE_GUARD:-allow}" in
  # Pretty-printed over several lines, as the real guard's deny() prints it (jq -n).
  deny) printf '%s\\n' '{' '  "hookSpecificOutput": {' '    "hookEventName": "PreToolUse",' '    "permissionDecision": "deny",' '    "permissionDecisionReason": "Blocked: no review record for PR #7"' '  }' '}' ;;
  exempt) printf '%s\\n' '{"systemMessage":"x","hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"PR #7 needs no review record"}}' ;;
  crash) exit 1 ;;
  garbage) echo "this is not json" ;;
  ask) printf '%s\\n' '{"hookSpecificOutput":{"permissionDecision":"ask"}}' ;;
  twice) printf '%s\\n' '{"hookSpecificOutput":{"additionalContext":"a"}}' '{"hookSpecificOutput":{"permissionDecision":"deny"}}' ;;
esac
exit 0
`;

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0))
    rmSync(d, { recursive: true, force: true });
});

function setup(opts: { withGuard?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "gh-pr-merge-rest-"));
  tmpDirs.push(root);
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  mkdirSync(join(root, "bin"));
  copyFileSync(SCRIPT, join(root, "scripts", "gh-pr-merge-rest.sh"));
  if (opts.withGuard !== false) {
    writeFileSync(
      join(root, ".claude", "hooks", "merge-review-guard.sh"),
      FAKE_GUARD,
    );
  }
  writeFileSync(join(root, "bin", "gh"), FAKE_GH);
  chmodSync(join(root, "bin", "gh"), 0o755);
  return root;
}

function run(
  root: string,
  args: string[],
  env: Record<string, string> = {},
): { status: number | null; stdout: string; stderr: string; gh: string[] } {
  const ghLog = join(root, "gh.log");
  const r = spawnSync(
    "bash",
    [join(root, "scripts", "gh-pr-merge-rest.sh"), ...args],
    {
      encoding: "utf8",
      // Run from elsewhere: the script must anchor to its own checkout, not to cwd.
      cwd: tmpdir(),
      env: {
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        GH_LOG: ghLog,
        GUARD_STDIN_LOG: join(root, "guard-stdin.log"),
        GUARD_ENV_LOG: join(root, "guard-env.log"),
        FAKE_HEAD: SHA,
        ALLOW_OUTWARD_CLI: "1",
        ...env,
      },
    },
  );
  const gh = existsSync(ghLog)
    ? readFileSync(ghLog, "utf8").split("\n").filter(Boolean)
    : [];
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, gh };
}

const merged = (gh: string[]) => gh.some((l) => /\bPUT\b/.test(l));

describe("gh-pr-merge-rest.sh", () => {
  it("merges over REST, pinned to the given head, when the guard allows", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA]);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const put = r.gh.find((l) => /\bPUT\b/.test(l));
    expect(put).toContain("repos/{owner}/{repo}/pulls/7/merge");
    expect(put).toContain("merge_method=squash");
    expect(put).toContain(`sha=${SHA}`);
    expect(r.stdout).toContain("feedfac");
  });

  it("hands the guard the canonical `gh pr merge <n>` Bash payload", () => {
    const root = setup();
    run(root, ["7", "--sha", SHA]);
    const payload = JSON.parse(
      readFileSync(join(root, "guard-stdin.log"), "utf8"),
    );
    expect(payload.tool_name).toBe("Bash");
    expect(payload.tool_input.command).toBe(
      `gh pr merge 7 --squash --match-head-commit ${SHA}`,
    );
  });

  it("merges when the guard answers with context but no decision (exempt PR)", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_GUARD: "exempt" });
    expect(r.status).toBe(0);
    expect(merged(r.gh)).toBe(true);
  });

  it("refuses when the guard denies, and shows the guard's reason", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_GUARD: "deny" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("no review record for PR #7");
    expect(merged(r.gh)).toBe(false);
  });

  it.each(["crash", "garbage", "ask", "twice"])(
    "fails closed when the guard's answer is not a clean allow (%s)",
    (mode) => {
      const root = setup();
      const r = run(root, ["7", "--sha", SHA], { FAKE_GUARD: mode });
      expect(r.status).not.toBe(0);
      expect(merged(r.gh)).toBe(false);
    },
  );

  it("refuses when the guard file is missing", () => {
    const root = setup({ withGuard: false });
    const r = run(root, ["7", "--sha", SHA]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("merge-review-guard.sh is missing");
    expect(merged(r.gh)).toBe(false);
  });

  it("never passes SKIP_MERGE_REVIEW through to the guard", () => {
    const root = setup();
    run(root, ["7", "--sha", SHA], { SKIP_MERGE_REVIEW: "1" });
    expect(readFileSync(join(root, "guard-env.log"), "utf8")).toBe("unset");
  });

  it("refuses without ALLOW_OUTWARD_CLI=1, before any gh call", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { ALLOW_OUTWARD_CLI: "" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("ALLOW_OUTWARD_CLI=1");
    expect(r.gh).toEqual([]);
  });

  it("refuses when the PR's head is not the given sha, before asking the guard", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_HEAD: OTHER_SHA });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(OTHER_SHA);
    expect(existsSync(join(root, "guard-stdin.log"))).toBe(false);
    expect(merged(r.gh)).toBe(false);
  });

  it("refuses when the PR cannot be read", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_READ_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(merged(r.gh)).toBe(false);
  });

  it.each([
    [["7"]],
    [["7", "--sha"]],
    [["7", "--sha", "d7aea6d"]],
    [["7", "--sha", SHA.toUpperCase()]],
    [["7", "--sha", SHA, "--admin"]],
    [["7x", "--sha", SHA]],
    [["", "--sha", SHA]],
    [["7/merge", "--sha", SHA]],
    [["--sha", SHA, "7"]],
  ])("rejects malformed arguments %j with no gh call", (args) => {
    const root = setup();
    const r = run(root, args);
    expect(r.status).not.toBe(0);
    expect(r.gh).toEqual([]);
  });

  it("exits non-zero when GitHub refuses the merge", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_MERGE_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("Head branch was modified");
  });

  it("exits non-zero when the response does not say merged", () => {
    const root = setup();
    const r = run(root, ["7", "--sha", SHA], { FAKE_MERGED: "false" });
    expect(r.status).not.toBe(0);
  });
});
