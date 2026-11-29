---
title: "Mutation-on-diff (advisory) fails on files whose tests need a database or a pinned timezone"
status: done
priority: low
created: 2026-11-24
updated: 2026-11-29
assignee:
labels: [deferred, testing]
github_issue:
---

# Mutation-on-diff (advisory) fails on files whose tests need a database or a pinned timezone

## Summary

The advisory `Mutation-on-diff` job fails with "There were failed tests in the initial test
run" for two kinds of changed file, so those PRs get a red advisory check and no mutation
score. The cause is the job's environment, not the PRs.

## Background

Seen twice on 2026-11-24, both on coach chat audit PRs. Deferred because the job is advisory
and both PRs were otherwise green.

- PR #2015 (run 45379270629): the new
  `server/services/__tests__/write-card-save-pool.concurrent.test.ts` needs Postgres. The job
  sets `DATABASE_URL` to `localhost:5432/ocrecipes_test` but nothing listens there:
  `connect ECONNREFUSED ::1:5432`.
- PR #2019 (run 45403659779): mutating `server/services/coach-context-builder.ts` runs
  `server/services/__tests__/coach-context-builder.test.ts`, whose test "pins the process
  timezone this file claims (guards the mechanism)" fails under Stryker:
  `expected -0 to be 120`. The timezone pin the file relies on does not reach Stryker's test
  runner processes.

## Acceptance Criteria

- [x] The job either has a Postgres service, or skips (not fails) tests that need one.
- [x] The timezone pin used by `coach-context-builder.test.ts` holds inside Stryker's
      runner, or that test is excluded from the mutation run. (Done in #2044, 2026-11-25:
      the Stryker vitest runner now uses the `forks` pool. Shown locally; not yet seen in CI.)
- [ ] A PR touching each of the two files above gets a mutation score instead of a
      "failed tests in the initial test run" error.

## Implementation Notes

- Workflow: `.github/workflows/mutation-on-diff.yml` (job "Mutation-on-diff (advisory)",
  `DATABASE_URL` at line 83; no `services:` block was found for it).
- Check how the unit-test jobs in the main CI workflow provide Postgres and the `TZ` value,
  and how the timezone test pins its zone (env `TZ` vs a vitest setup file), before choosing
  a fix.
- The job is advisory: do not make it required as part of this.

## Updates

- 2026-11-29: Criterion 1 was already met by #2040 (2026-11-25), which took the "skip" branch.
  `scripts/ci/mutation-on-diff.mjs` sets aside a module whose co-located test imports
  `test/db-test-utils`, and lists it under "Needs a database, not run". Reproduced locally:
  `--select-only` on PR #2015's three modules (`server/services/write-cards/{grocery,pantry,plan}.ts`)
  puts all three under that heading with `run=false`. Before #2040 these were the three
  ECONNREFUSED dry runs in run 45379270629. Gap scan: of 372 co-located tests in the eligible
  dirs, 0 import `server/db` directly without `db-test-utils` or a `vi.mock` of db. A control
  check confirmed the scan flags `write-card-save-pool.concurrent.test.ts`. A test that reaches
  the database only through a transitive import is not covered by this scan.
- 2026-11-29: Criterion 2 is now seen in CI. Mutation-on-diff run 45924262849 (PR #2089, after #2044)
  scored `server/services/coach-context-builder.ts` at 13.0% (61 killed, 15 timeout, 393 survived),
  and the run succeeded. Run 45737346682 (PR #2060) also passed.
- Criterion 3 not met: the timezone half is shown (the run above). The database half cannot get
  a score while criterion 1 takes the skip branch. Those modules get a "Needs a database, not run"
  listing and a green check, not a score. Also, `write-card-save-pool.concurrent.test.ts` is
  a test file, not a co-located `<module>.test.ts`, so this job never selects it. The #2015
  failures came from the write-cards modules' own tests. Getting a score would need a Postgres
  service plus a reversal of the #2040 set-aside. That is left to the owner because it adds
  CI time to every PR.

## Resolution (2026-11-29)

No code change. #2040 (database set-aside) and #2044 (`forks` pool for the timezone pin)
had already fixed both failure modes: neither kind of PR now gets a red "failed tests in the
initial test run" check. Criterion 3 is only half met (see Updates). Adding a Postgres service
to score database-backed modules is an open owner decision, not part of this todo. The
Implementation Notes are stale: the workflow now documents the set-aside, and `DATABASE_URL`
is a placeholder on purpose.
