---
title: "Triage the seven npm audit advisories (css-what chain, semver, minimatch)"
status: backlog
priority: low
created: 2026-12-19
updated: 2026-12-19
assignee:
labels: [deferred, security, dependencies]
github_issue:
---

# Triage the seven npm audit advisories

## Summary

`npm audit` reported seven advisories during the 2026-12-19 Coach v2 audit. None is in Coach v2 code; they are repo-wide and were outside that audit's window.

## Background

Reported by the audit's scanner step, not assessed further: reachability and severity of each were not checked. Five are one chain (`css-what` → `css-select` → `cheerio-select` → `cheerio`, reached through `react-native-svg`); the others are `semver` (ReDoS in range parsing) and `minimatch` (cache-key weighting, Low).

## Acceptance Criteria

- [ ] Re-run `npm audit --json` and record each advisory's severity and whether the package ships in the app, runs on the server, or is build tooling only.
- [ ] Update what can be updated without a major bump (`npm audit fix` without `--force`); never in the main checkout while executors run.
- [ ] For what remains, write one line each: why it is not reachable, or what upgrade it waits for. A High or Critical one that is reachable goes to the owner, not into this todo.

## Implementation Notes

- `react-native-svg` is pinned by the Expo SDK; do not bump it outside an SDK upgrade.
- Files: `package.json`, `package-lock.json`.
