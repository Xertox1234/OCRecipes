---
title: "Client placement: move usePurchase out of lib/iap and deleteProofMode out of screens/"
status: blocked
priority: low
created: 2026-11-08
updated: 2026-12-01
assignee:
labels: [architecture, client, iap, auth]
github_issue:
human_led: true
blocked_reason: "Code merged (#1947). Left: delete-account check on a phone; purchase/restore check waits for store setup (launch-gated)"
---

# Client placement: move usePurchase out of lib/iap and deleteProofMode out of screens/

## Summary

Two placement leftovers from the 2026-11-08 client architecture audit sit in IAP and account-deletion code, so the owner reviews them rather than an agent: `usePurchase` is a React hook stored in `client/lib/iap/`, and `DeleteAccountModal` imports `deleteProofMode` from a screen's utils file.

## Background

The audit (manifest `docs/audits/2026-11-08-architecture.md`, findings L6 and the auth part of M1) moved every other pure helper out of `client/screens/` so components, hooks and camera code no longer import from screens. These two were held back at triage (owner, 2026-11-08) because they touch in-app purchase and re-authentication paths.

- `client/lib/iap/usePurchase.ts:5` imports `usePremiumContext` from `@/context/PremiumContext` — a hook in the lib layer, which otherwise holds no React hooks.
- `client/components/DeleteAccountModal.tsx:24` imports `deleteProofMode` from `@/screens/SignInMethodsScreen-utils` — the last `components/ → screens/` import in the client.

## Acceptance Criteria

- [x] `usePurchase` lives in `client/hooks/` (pure IAP helpers may stay in `client/lib/iap/`); every importer and test mock path updated.
- [x] `deleteProofMode` lives outside `client/screens/` (e.g. `client/lib/` or beside `DeleteAccountModal`), with its tests; `SignInMethodsScreen` imports it from there.
- [x] `grep -rnE "from ['\"]@/screens/" client/components client/hooks client/camera client/lib client/context` returns no production hits.
- [ ] Pure moves only: no behaviour change; delete-account flow checked on a device afterwards.
- [ ] Purchase and restore flows checked on a device. Waits until purchases can be made at all (store setup, launch-gated).

## Implementation Notes

Pure `git mv` moves plus import rewiring, the same way the audit did M1. Check `vi.mock` path strings in tests, which `tsc` does not catch.

## Scope Contract

- **Mechanisms to use:** file moves and import rewiring — nothing new.
- **Files in scope:** `client/lib/iap/usePurchase.ts`, `client/screens/SignInMethodsScreen-utils.ts`, `client/components/DeleteAccountModal.tsx`, their importers and tests.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Updates

### 2026-11-08

- Filed from the client architecture audit (L6 + M1 auth part), deferred by the owner at triage.

### 2026-11-19

- Owner lifted the `human_led` gate for this run: the agent makes the moves, the owner reviews and merges.
- `usePurchase` and its test moved to `client/hooks/`; `UpgradeModal` and three `vi.mock` paths updated.
- `deleteProofMode` could not move alone: it calls `toMethodList` (same screen file) and `connectPromptMode` (`ConnectAccountScreen-utils`). All three, with the `ConnectPromptMode` and `DeleteProofMode` types and their tests, moved into the existing `client/lib/social-auth-utils.ts`. `SignInMethodsScreen` never imported `deleteProofMode`, so it needed no change; `ConnectAccountScreen` now imports `connectPromptMode` from lib.
- The auto-merge guard held `usePurchase.ts` only through its `iap/` folder. `usePurchase` is now named in `SENSITIVE_OVERRIDE`, with a test.
- Open: the fourth criterion's device check of purchase and delete-account (owner).
- PR #1947 merged as `91cb25f73`.
- Owner: purchases cannot be made yet. The device check is split: delete-account can be checked once the change reaches a phone; purchase and restore wait for the store setup. Until then the moved hook is covered only by its unit tests (`client/hooks/__tests__/usePurchase.test.ts`).

### 2026-12-01

- Triage: status `in-progress` → `blocked` (no executor is working on it; the code merged in #1947). Only the two device checks remain; `human_led` unchanged.
