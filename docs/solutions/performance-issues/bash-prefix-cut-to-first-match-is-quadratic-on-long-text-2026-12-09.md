---
title: "Bash's ${x#*\"$y\"} cut to the first match is quadratic when the match lies far into the text — cut with ${x%%\"$y\"*} and a substring instead"
track: bug
category: performance-issues
module: shared
severity: medium
tags: [harness, hooks, bash, performance, quadratic]
symptoms: ['A hook that cuts a command with ${var#*"$needle"} takes seconds on a long command and fails open at the 10 s hook timeout', 'Hook time grows with the square of the text before the needle (48 KB took 9.1 s in merge-review-guard)', 'A bash -x profile with EPOCHREALTIME timestamps shows one parameter-expansion line eating the run']
applies_to: [".claude/hooks/**/*.sh"]
created: 2026-12-09
---

# Bash's `${x#*"$y"}` cut to the first match is quadratic on long text

## Problem

`merge-review-guard.sh` took about 9.1 s on about 48 KB of plain words before `gh pr merge`, close to the 10 s hook timeout where a hook fails open. The cost was three cuts in `cmd_gh_pr_ref` (`.claude/hooks/lib/cmd-detect.sh`) of the form `${text#*"$needle"}` ("everything after the first match").

## Symptoms

- The time grew with the square of the length of the text before the match.
- When the match came early, or there was no match at all, the hook stayed fast, so the short test rows never showed it.

## Root Cause

Bash matches `#*PATTERN` by trying each prefix length in turn, and for each prefix it runs the glob match `*PATTERN` over the whole prefix. When the first match sits at offset n, that is about n prefixes, each scanned in O(n): quadratic. `${x%%PATTERN*}` ("the longest suffix that starts with PATTERN") anchors the pattern at each start position and stops at the first that matches, which is linear in practice.

## Solution

`_cmd_after_first` cuts in linear time:

```bash
_cmd_after_first() {
  local _p=${1%%"$2"*}
  if [ "${#_p}" -eq "${#1}" ]; then _CMD_AFTER=$1; else _CMD_AFTER=${1:${#_p}+${#2}}; fi
}
```

- With no match, `%%` returns the whole text, and the helper returns the text unchanged, which is what `#*` does.
- Quote the needle (`"$2"`) so glob characters in it (`*`, `?`, `[`) match literally. Rows pin `a*b?c` and `a[b]c`.
- Result: 48 KB takes 0.7 s, and 187 KB takes 1.2 s.

## Prevention

- In a hook, treat any `${var#*"..."}` or `${var##*...}` on unbounded command text as a cost bug. Find them with `grep -nE '\$\{[A-Za-z_0-9]+#\*' .claude/hooks`. A first narrow search missed the literal `"gh${1#*gh}"`.
- Pin the cost with timing rows: a long input with the match placed last, run under `timeout`, that must still return the right answer. Revert each call site in turn and check that a row fails. A site whose revert no row catches is unpinned.
- To profile a hook as root, put `BASH_XTRACEFD=7`, a single-quoted `PS4='+${EPOCHREALTIME} '` and `set -x` in a wrapper file that sources the hook. Bash as root ignores a `PS4` taken from the environment.

## Related Files

- `.claude/hooks/lib/cmd-detect.sh` — `_cmd_after_first` and its three call sites in `cmd_gh_pr_ref`
- `.claude/hooks/test-cmd-detect.sh` — the `PR` timing rows and the helper's direct rows

## See Also

- [accumulated-string-marker-scan-quadratic](accumulated-string-marker-scan-quadratic-2026-09-24.md) — the same quadratic shape in a streaming parser
