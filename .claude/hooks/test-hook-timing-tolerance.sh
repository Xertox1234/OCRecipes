#!/usr/bin/env bash
# Tests for scripts/lib/hook-timing-tolerance.sh: which failed hook-test runs the LOCAL fast
# preflight may pass anyway. Owner ruling 2026-12-12: a run whose only failures are the known
# laptop-slow timing rows (outward-CLI ND5*, cmd-detect pr_slow_*) does not block the push or
# the PR stamp. CI runs the same suites without the tolerance.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../../scripts/lib/hook-timing-tolerance.sh
. "$HERE/../../scripts/lib/hook-timing-tolerance.sh"
PASS=0; FAIL=0

check() {  # check <label> <want: yes|no> <log text>
  local got=no
  if printf '%s\n' "$3" | hook_failures_all_tolerated; then got=yes; fi
  if [ "$got" = "$2" ]; then echo "PASS: $1"; PASS=$((PASS+1))
  else echo "FAIL: $1 (got $got, want $2)"; FAIL=$((FAIL+1)); fi
}

check "only the pr_slow_glued timing row failed" yes \
"PASS: a
FAIL: PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_glued; got '')
Results: 877 passed, 1 failed"
check "ND5b and ND5f timing rows failed" yes \
"FAIL: ND5b a 250 KB outward command: too-large deny within 9 s
FAIL: ND5f a 55 KB bash -c body ending in an OTA update: the deny in under 8 s
Results: 10 passed, 2 failed"
check "a timing row and an ordinary row failed" no \
"FAIL: PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_words; got '')
FAIL: GD: a placeholder after an assignment
Results: 1 passed, 2 failed"
check "an ND5 row that is not a timing row" no \
"FAIL: ND5 deny() cannot build its JSON: the static ended-before-a-decision deny, rc 0"
check "the assertion-total pin failed" no \
"FAIL: PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_glued; got '')
FAIL: assertion total is 870, expected 871"
check "a run that failed with no FAIL line (a crash)" no \
"PASS: a
bash: line 3: syntax error"
check "a timing-shaped label from another prefix" no \
"FAIL: XY something within 4 s"
check "a PR row that is not one of the slow rows" no \
"FAIL: PR: _cmd_after_first cuts after the first needle (got '')"
check "a slow PR row with a wrong answer, not a timeout" no \
"FAIL: PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_glued; got '7')
Results: 10 passed, 1 failed"
# Security review of #2309: a suite that printed a tolerated row and then died (an unbound
# variable under set -u) was tolerated, and every row after it never ran.
check "a timing row, then the suite died (no Results line)" no \
"PASS: a
FAIL: ND5b a 250 KB outward command: too-large deny within 9 s"
check "the Results line counts more failures than the FAIL lines shown" no \
"FAIL: ND5b a 250 KB outward command: too-large deny within 9 s
Results: 10 passed, 2 failed"
# printf drops the trailing newline here: the last FAIL line must still be read. The Results
# line comes before it and matches the one FAIL seen above it, so only reading the unterminated
# last line refuses this (security confirmation review of #2309: without the Results line the
# row passed with the newline handling removed).
_tol_got=no
if printf 'FAIL: ND5b x within 9 s\nResults: 1 passed, 1 failed\nFAIL: GD: real failure' | hook_failures_all_tolerated; then _tol_got=yes; fi
if [ "$_tol_got" = no ]; then echo "PASS: a last FAIL line with no newline is still read"; PASS=$((PASS+1))
else echo "FAIL: a last FAIL line with no newline is still read (got tolerated)"; FAIL=$((FAIL+1)); fi

echo
echo "Results: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] && [ "$PASS" -eq 12 ] || exit 1
