---
title: "seed-e2e-user.sh comment still names the deleted coachInitialRoute.ts"
status: done
priority: low
created: 2026-11-30
updated: 2026-12-01
assignee:
labels: [deferred, harness]
github_issue:
---

# seed-e2e-user.sh comment still names the deleted coachInitialRoute.ts

## Summary

`scripts/ci/seed-e2e-user.sh:58` says premium "changes the Coach tab's first screen
(client/navigation/coachInitialRoute.ts)". Since the one-chat merge (#2163, #2165) every plan opens
CoachPro and that file is gone; premium now only changes which tools CoachChat shows.

## Background

Left out of #2165 on purpose: editing any `scripts/*.sh` makes the local pre-push gate run the hook
self-tests, and on the owner's laptop the outward-CLI guard's timing rows and three other rows fail
for a machine-speed reason (docs/harness-residuals.md, ND5 entry), so the push cannot pass locally.
Bundle it with the next PR that changes a `scripts/*.sh` file anyway.

## Acceptance Criteria

- [x] The comment says premium changes what CoachChat shows (its Pro tools), not the first screen,
      and names no deleted file.

## Implementation Notes

- One comment line in `scripts/ci/seed-e2e-user.sh` (around line 58).

## Updates

### 2026-12-01

- Owner triage: keep waiting; fold into the next PR that changes a `scripts/*.sh` file. Status set to `blocked` so `/todo` skips it.
- Fixed in its own PR (later the same day the owner asked to clear the small todos and approved the --no-verify push): the comment now says premium changes what the Coach chat shows (its Coach Pro tools) and names no deleted file.
