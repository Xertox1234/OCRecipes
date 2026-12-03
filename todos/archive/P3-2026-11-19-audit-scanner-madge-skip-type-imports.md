---
title: "Make the audit scanner's madge run skip type-only imports"
status: done
priority: low
created: 2026-11-19
updated: 2026-11-19
assignee:
labels: [deferred, tooling, audit]
github_issue:
---

# Make the audit scanner's madge run skip type-only imports

## Summary

`scripts/audit-scanners.ts` runs plain `madge --circular`, which counts `import type` edges, so every maintainability audit reports 100+ cycles that triage then rules type-only by hand. Run it with `skipTypeImports` so the rows are runtime cycles only.

## Background

2026-11-19 maintainability audit: madge reported 117 cycles; with `detectiveOptions.{ts,tsx}.skipTypeImports=true` it reported 0. The 2026-09-23 and 2026-10-25 audits made the same type-only ruling. See `docs/solutions/best-practices/madge-counts-type-only-imports-use-skip-type-imports-2026-11-19.md`.

## Acceptance Criteria

- [x] The scanner's madge call skips type-only imports (madge 8 reads `.madgerc` from cwd — pass the config without leaving a file in the repo, e.g. a temp cwd or madge's JS API)
- [x] A test pins that a type-only cycle is not reported and a value cycle still is (both as fixtures)
- [x] The row's Verification re-run command matches what the scanner actually runs
- [x] Fail-open behaviour unchanged (a madge failure is still `skipped — <reason>`, never a clean zero)

## Implementation Notes

- File: `scripts/audit-scanners.ts` (madge block near `:564`), its test under `scripts/__tests__/`.
- Keep `NPX_PINS.madge` pinned.

## Scope Contract

- **Mechanisms to use:** madge's own `detectiveOptions.skipTypeImports` — nothing new.
- **Files in scope:** `scripts/audit-scanners.ts`, `scripts/__tests__/audit-scanners*.test.ts`, test fixtures it needs
- No new mechanisms, files, or abstractions beyond those listed.

## Risks

- A config that silently fails to apply would turn real cycles into a false zero — the value-cycle fixture is the control.

## Updates

### 2026-11-19

- Filed from the 2026-11-19 maintainability audit codification.

### 2026-12-02

- Criterion 1 evidence: `scripts/audit-scanners.ts` MADGE*ENV (madge*\* env read by rc; no file in repo). Verified by reading madge 8.0.0 / rc / detective-typescript source; live madge run was blocked in the sandbox.
- Criterion 2 evidence: `scripts/__tests__/audit-scanners.test.ts` runMadge tests use mocked madge output (type-only fixture -> [], value cycle -> reported) and assert the env passed to spawn; not a real madge run.
- Criterion 3 evidence: parseMadge verification string now carries the same env prefix (test asserts it).
- Criterion 4 evidence: fail-open test for spawn error and unparseable output.
