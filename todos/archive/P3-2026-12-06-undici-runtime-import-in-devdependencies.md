---
title: "Server code imports undici at runtime, but undici is not a declared dependency"
status: done
priority: low
created: 2026-12-06
updated: 2026-12-13
assignee:
labels: [deferred, architecture]
github_issue:
---

# Server code imports undici at runtime, but undici is not a declared dependency

## Summary

`server/services/realtime-voice/place-call.ts` imports `fetch`, `FormData` and `WebSocket` from `undici` (V3 realtime voice, PR #2288 and PR 3). `undici` is in neither `dependencies` nor `devDependencies` in `package.json`: it appears only under `overrides` (`^7.30.1`), and reaches `node_modules` as a transitive dependency of another production package (the lockfile entry `node_modules/undici` 7.30.1 has no `dev` flag). `server:build` bundles with `--packages=external`, so the deployed server resolves `undici` from `node_modules` at startup.

## Background

Found during V3 Task 4 (2026-12-06); the wording was corrected in the PR 3 confirmation review. Production works today: `api.ocrecipes.com/api/health` answered `ok` and `/api/coach/voice/status` answered 401 after #2288 deployed. The risk is an undeclared direct import: if the package that pulls `undici` in drops or replaces it, or the `overrides` entry is removed, the server would fail to start, because `coach-voice.ts` loads `place-call.ts` when routes are registered. It was deferred because adding a package changes `package-lock.json`, which needs an `npm install` outside the shared checkout.

## Acceptance Criteria

- [x] `undici` is listed under `dependencies` at `^7.30.1`, and `package-lock.json` agrees.
- [x] No other runtime server import resolves only through a transitive or dev package (grep `server/` imports against `dependencies`).

## Implementation Notes

- Files: `package.json`, `package-lock.json`.
- Run the install in a worktree, never the shared main checkout while executors run.
- Node 22's global `fetch`/`FormData`/`WebSocket` are an alternative, but step 0 found `sdp` must go as a plain form field; re-check that against the global `FormData` before switching.

## Updates

### 2026-12-13

- Triage: declare `undici` under `dependencies` (the first criterion as written). Not switching to
  Node's global `fetch`/`FormData`/`WebSocket`; that alternative is dropped.

### 2026-12-13 (implementation)

- Criterion 1 evidence: `package.json` dependencies and the root `packages[""].dependencies` in `package-lock.json` both list `undici` `^7.30.1`; the `node_modules/undici` 7.30.1 entry is unchanged.
- Criterion 2 evidence: scripted scan of non-test imports under `server/` and `shared/` against `dependencies` found only `vitest`, imported by `server/middleware/__mocks__/*.ts` (test-only mocks).
