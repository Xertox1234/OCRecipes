#!/usr/bin/env bash
# hook_failures_all_tolerated < LOG -- exit 0 when a failed hook-test run's FAIL lines are ALL
# known laptop-slow timing rows AND the suite ran to its end, so the LOCAL fast preflight may
# pass it (owner ruling 2026-12-12; extends the 2026-11-30 ND5 ruling). Exit 1 otherwise.
#
# Ran to its end: the suite's own last line `Results: N passed, M failed` is present and M is
# the number of FAIL lines seen. A run with no FAIL line, one that printed a tolerated row and
# then died (no Results line: an unbound variable under set -u stops every later row), or one
# whose count disagrees is never tolerated (security review of #2309). A last line with no
# trailing newline is still read.
#
# Tolerated rows (timing limits the laptop misses under any locale; CI meets them):
#   - test-guard-outward-cli.sh ND5b..ND5z rows whose label ends in "within N s" or
#     "in under N s"
#   - test-cmd-detect.sh "PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_*; got '')" -- a
#     timeout only, not a wrong answer
# An ND5 row's label is the same whether it timed out or answered wrong, so a wrong verdict on
# one passes the local gate too. CI, which runs the same suites with no tolerance, stays the
# check of record.
hook_failures_all_tolerated() {
  local line fails=0 results=""
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      FAIL:*) ;;
      Results:*) results=$line; continue ;;
      *) continue ;;
    esac
    fails=$((fails + 1))
    if [[ $line =~ ^FAIL:\ ND5[b-z]\ .*(within|in\ under)\ [0-9]+\ s ]]; then continue; fi
    # Only a timeout (`got ''`), not a wrong answer.
    if [[ $line =~ ^FAIL:\ PR:\ cmd_gh_pr_ref\ answers\ 5\ within\ 4\ s\ \(pr_slow_[a-z]+\;\ got\ \'\'\) ]]; then continue; fi
    return 1
  done
  [ "$fails" -gt 0 ] || return 1
  [[ $results =~ ^Results:\ [0-9]+\ passed,\ ([0-9]+)\ failed$ ]] || return 1
  [ "${BASH_REMATCH[1]}" -eq "$fails" ]
}
