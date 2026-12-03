---
title: "typescript-eslint 8.72+ runs the CI lint job out of memory"
status: done
priority: low
created: 2026-11-17
updated: 2026-12-03
assignee:
labels: [deferred, dependencies, ci]
github_issue:
human_led: true
blocked_reason: "Bisect needs several draft PRs on CI; the executor makes one PR. Run in an interactive session (owner 2026-12-01)"
---

# typescript-eslint 8.72+ runs the CI lint job out of memory

## Summary

`typescript-eslint` is held at 8.59.4. `package.json` allows `^8.59.4`, but 8.72.2 and 8.73.0
both make the `Lint · Types · Patterns` job in CI die with a JavaScript heap out-of-memory
error. Find the cause, then lift the hold.

## Background

Found on 2026-11-17 during the dependency update work.

- 8.72.2 was pulled out of an in-range batch after CI lint ran out of memory.
- 8.73.0 was tried alone in PR 1910 (closed unmerged). Run 44220890289: heap at 4082 MB after
  99 s, `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript
heap out of memory`, exit code 134.
- The same commit passed `npm run lint` on a developer laptop. CI sets no `NODE_OPTIONS` for
  the lint step (`.github/workflows/ci.yml`, `run: npm run lint`), so the runner's default heap
  limit applies. `.husky/pre-commit` already raises its own limit to 4096 MB.
- Not known: which release between 8.59.4 and 8.72.2 introduced the growth, and whether the
  growth comes from `typescript-eslint` itself or from the dedupe it causes. On 8.73.0,
  `@tanstack/eslint-plugin-query` stops using its nested 8.72.1 copies and shares the root
  ones.
- The lint script is `ESLINT_NO_TYPE_AWARE= npx expo lint && node
scripts/check-react-compiler-bailouts.js`.

Until this is done, every in-range update must name packages one by one. A bare `npm update`
pulls `typescript-eslint` forward and breaks CI lint.

## Acceptance Criteria

- [x] The first release in 8.60–8.72 that makes CI lint run out of memory is named, with the
      run that shows it.
- [x] The cause is stated: a `typescript-eslint` change (link the upstream issue or changelog
      line), a config interaction here, or plain growth that needs a higher limit.
- [x] Either `typescript-eslint` is on the newest 8.x with CI lint green, or the todo records
      why it stays held and what would lift the hold.
- [ ] If the fix is a higher heap limit for the CI lint step, the PR states the peak heap
      measured before and after, so the limit is not a guess.

## Implementation Notes

- A draft PR per candidate version is the cheapest bisect: only the CI runner reproduces the
  failure. Lockfile only: `npm update typescript-eslint` at the candidate version.
- Check upstream first: search the `typescript-eslint` issue tracker for memory regressions in
  the 8.6x–8.7x range before bisecting.
- Raising the limit (`NODE_OPTIONS=--max-old-space-size=…` on the lint step) hides the growth
  and does not add CI time, but it should be the answer only once the cause is known.
- ESLint 10 is a separate, later upgrade and needs a `typescript-eslint` that supports it, so
  this todo blocks that one.

## Scope Contract

- **Mechanisms to use:** draft PRs for the bisect; the existing lint script and CI step.
- **Files in scope:** `package-lock.json`, `package.json` (only the `typescript-eslint` line),
  `.github/workflows/ci.yml` (only the lint step's environment), `eslint.config.js` if the
  cause is a config interaction.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- A raised heap limit can hide a real leak that keeps growing until it fails again.
- Lint rule behaviour can change across 14 minor releases. A green lint job is the check; new
  findings would need fixing in the same PR.

## Updates

### 2026-11-17

- Initial creation

### 2026-12-01

- Owner triage: human-led. The bisect (several draft PRs, each running CI lint) does not fit the executor's one-branch, one-PR contract; a session runs it when the owner asks.

### 2026-12-03

- Run in the owner's session (the owner named this todo on 2026-12-03); bisect by lockfile-only draft PRs, all on the same `main`.
- Criterion 1 evidence: 8.72.1 is the first bad release. Lint passed on 8.62.1 (PR 2219), 8.66.0 (2220), 8.70.0 (2221), 8.70.1 (2224), 8.71.0 (2225), 8.71.2 (2226) and 8.72.0 (2227, job 144396116142). It ran out of heap on 8.72.1 (PR 2228, run 47152770551, Mark-Compact at 4079 MB, exit 134), 8.72.2 (PR 2229, run 47152784992) and 8.74.0 (PR 2222, run 47138928375).
- Criterion 2 evidence: the cause is the 8.72.1 change "typescript-estree: use one Program per tsconfig for the project service in single-run mode" (https://github.com/typescript-eslint/typescript-eslint/pull/12988) meeting `projectService: true` in `eslint.config.js`. Shown by PR 2230: 8.74.0 with `TSESTREE_SINGLE_RUN=false` on the Lint step passed that step, and the suppressions step (a second ESLint run without the switch) then ran out of heap (run 47154086292); with the switch on both steps the whole job passed (job 144433076519, commit b5b8a833c). The dedupe of the `@tanstack/eslint-plugin-query` copies is not the cause: 8.70.0 and 8.72.0 kept the nested 8.72.1 copies and passed, and 8.72.1 has none and failed.
- Criterion 3 evidence: `typescript-eslint` is `^8.74.0` (the newest 8.x on 2026-12-03) with the switch on both CI ESLint steps.
- Criterion 4 not met: it does not apply, because the fix is not a higher heap limit; the limit is unchanged. No peak heap was measured for the passing runs.
- Cost: on CI the Lint step went from 2 min 11 s (8.59.4) to 3 min 25 s, and the suppressions step from 2 min 0 s to 3 min 7 s, one run each. Part of that is the version: 8.72.0 without the switch took 2 min 52 s for Lint.
- Scope note: the contract names only the lint step's environment; the suppressions step needed the same line because it also runs ESLint.
- Not done: no upstream issue was filed. The switch should come out when upstream fixes the memory growth.
- Not checked: local `npm run lint` and the pre-commit hook on 8.74.0 (the todo records that a laptop passed on 8.73.0).
