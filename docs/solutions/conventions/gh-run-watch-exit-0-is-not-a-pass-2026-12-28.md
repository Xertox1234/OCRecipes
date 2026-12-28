---
title: "`gh run watch --exit-status` ending with 0 is not a pass: read the run's conclusion and commit afterwards"
track: knowledge
category: conventions
module: shared
tags: [testing, harness, ci, github-actions, e2e]
applies_to: [".github/workflows/e2e-regression.yml"]
created: 2026-12-28
---

# `gh run watch --exit-status` ending with 0 is not a pass: read the run's conclusion and commit afterwards
## Rule

Wait with `gh run watch <run> --interval 60 --exit-status` if you like, but take the result from a fresh read:

```bash
gh run view <run> --json conclusion,headSha,attempt,jobs
```

It passed only if `conclusion` is `success`, `headSha` is the commit you mean, and `jobs` shows each job you expect.

## Why

In the chat's PRs a waiter ended with 0 on a run that had been cancelled, and the phone test was reported as fine. A waiter tells you that the waiting is over. A rerun has the same run id with a new `attempt`, so an old result can also be taken for the new one.

## Examples

- `gh run rerun <run> --failed` is refused until the whole run has ended, also when the job you want is long done.
- A job that failed while downloading its tools is not about your code. Rerun it, and say so.

## Exceptions

The required checks on a PR are read from the Checks API for the head commit, not from one run.

## See Also

- [a CI poll must pin to the commit it claims](ci-status-poll-must-pin-to-the-sha-it-claims-2026-08-13.md)
- [a "Set up job" failure is never your code](ci-set-up-job-failure-is-never-your-code-2026-08-06.md)
