---
title: "Server code imports undici at runtime, but undici is a devDependency"
status: backlog
priority: low
created: 2026-12-06
updated: 2026-12-06
assignee:
labels: [deferred, architecture]
github_issue:
---

# Server code imports undici at runtime, but undici is a devDependency

## Summary

`server/services/realtime-voice/place-call.ts` imports `fetch`, `FormData` and `WebSocket` from `undici` (V3 realtime voice, PR #2288 and PR 3). `undici` sits in `devDependencies` in `package.json`, and `server:build` bundles with `--packages=external`, so the deployed server resolves `undici` from `node_modules` at startup.

## Background

Found during V3 Task 4 (2026-12-06). It does not break production today: `api.ocrecipes.com/api/health` answered `ok` and `/api/coach/voice/status` answered 401 after #2288 deployed, so the deploy installs `undici`. But if the deploy ever omits dev packages (`npm ci --omit=dev`, `NODE_ENV=production` install), the server would fail to start, because `coach-voice.ts` loads `place-call.ts` when routes are registered. It was deferred because moving a package changes `package-lock.json`, which needs an `npm install` outside the shared checkout.

## Acceptance Criteria

- [ ] `undici` is listed under `dependencies` (same version range), and `package-lock.json` agrees.
- [ ] No other runtime server import resolves only through a devDependency (grep `server/` imports against `dependencies`).

## Implementation Notes

- Files: `package.json`, `package-lock.json`.
- Run the install in a worktree, never the shared main checkout while executors run.
- Node 22's global `fetch`/`FormData`/`WebSocket` are an alternative, but step 0 found `sdp` must go as a plain form field; re-check that against the global `FormData` before switching.
