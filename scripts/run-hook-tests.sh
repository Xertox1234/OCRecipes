#!/usr/bin/env bash
# Single source for the hook self-test suite. Called by BOTH scripts/preflight.sh (full mode)
# and .github/workflows/ci.yml ("Lint · Types · Patterns" → "Hook self-tests") so the two
# runners can never drift on membership or mechanism. Add or rename hooks here, not in either
# caller.
#
# Owns the full mechanism:
#   - the `.claude/hooks/test-*.sh` glob loop, so newly-added hook tests run automatically;
#   - the five-variable `env -u` git-env strip, so a test's `git -C <tmp>` can't be hijacked
#     onto the real repo by an inherited absolute GIT_DIR (VS Code terminal / worktree) — see
#     docs/solutions/logic-errors/inherited-git-dir-overrides-git-c-in-hook-self-tests-2026-06-26.md;
#   - per-test fail-fast (`|| exit 1`, load-bearing — this runs under preflight's no-`-e` shell);
#   - a `▶ <test>` marker per test for step-log readability;
#   - a zero-count fail-closed guard, so an unmatched glob fails RED instead of passing green —
#     see docs/solutions/logic-errors/glob-runner-loop-fails-open-count-and-fail-on-zero-2026-07-03.md.
#
# Caller-agnostic: no dependence on preflight's run() helper. Plain `set -uo pipefail` +
# explicit `exit 1` so it behaves identically under preflight (no -e) and GitHub's
# `bash -eo pipefail`. `ran=$((ran+1))` — NOT `((ran++))`, which returns non-zero at 0 and
# would kill the step under -e.
#
# HOOK_TESTS_TOLERATE_TIMING=1 (set ONLY by scripts/preflight.sh --fast, never by CI): a test
# whose only failures are known laptop-slow timing rows (scripts/lib/hook-timing-tolerance.sh)
# counts as passed, with a warning naming them. Owner ruling 2026-12-12.
set -uo pipefail
# shellcheck source=lib/hook-timing-tolerance.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/hook-timing-tolerance.sh"

ran=0
tolerated=0
log=$(mktemp "${TMPDIR:-/tmp}/hook-test.XXXXXX") || exit 1
trap 'rm -f "$log"' EXIT
for t in .claude/hooks/test-*.sh; do
  [ -f "$t" ] || continue
  echo "▶ $t"
  if [ "${HOOK_TESTS_TOLERATE_TIMING:-}" = 1 ]; then
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY -u GIT_COMMON_DIR bash "$t" 2>&1 | tee "$log"
    if [ "${PIPESTATUS[0]}" -ne 0 ]; then
      if hook_failures_all_tolerated < "$log"; then
        echo "⚠ $t: only known laptop-slow timing rows failed — tolerated locally; CI runs them strictly:"
        grep '^FAIL:' "$log" | sed 's/^/    /'
        tolerated=$((tolerated+1))
      else
        exit 1
      fi
    fi
  else
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY -u GIT_COMMON_DIR bash "$t" || exit 1
  fi
  ran=$((ran+1))
done

if [ "$ran" -eq 0 ]; then
  echo "::error::.claude/hooks/test-*.sh matched no files — hook self-test suite did not run"
  exit 1
fi

if [ "$tolerated" -gt 0 ]; then
  echo "✓ $ran hook self-tests passed ($tolerated with only known laptop-slow timing rows failing, tolerated)"
else
  echo "✓ $ran hook self-tests passed"
fi
