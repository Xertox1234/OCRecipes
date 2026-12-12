#!/usr/bin/env bash
# hook_failures_all_tolerated < LOG -- exit 0 when a failed hook-test run's FAIL lines are ALL
# known laptop-slow timing rows, so the LOCAL fast preflight may pass it (owner ruling
# 2026-12-12; extends the 2026-11-30 ND5 ruling). Exit 1 otherwise, and when there is no FAIL
# line at all: a crash or a truncated run is never tolerated.
#
# Tolerated rows (timing limits the laptop misses under any locale; CI meets them):
#   - test-guard-outward-cli.sh ND5b..ND5z rows whose label ends in "within N s" or
#     "in under N s"
#   - test-cmd-detect.sh "PR: cmd_gh_pr_ref answers 5 within 4 s (pr_slow_*...)"
# A wrong answer on one of these rows also prints as its FAIL line, so CI, which runs the
# same suites with no tolerance, stays the check of record.
hook_failures_all_tolerated() {
  local line any=0
  while IFS= read -r line; do
    case "$line" in
      FAIL:*) ;;
      *) continue ;;
    esac
    any=1
    if [[ $line =~ ^FAIL:\ ND5[b-z]\ .*(within|in\ under)\ [0-9]+\ s ]]; then continue; fi
    # Only a timeout (`got ''`), not a wrong answer.
    if [[ $line =~ ^FAIL:\ PR:\ cmd_gh_pr_ref\ answers\ 5\ within\ 4\ s\ \(pr_slow_[a-z]+\;\ got\ \'\'\) ]]; then continue; fi
    return 1
  done
  [ "$any" -eq 1 ]
}
