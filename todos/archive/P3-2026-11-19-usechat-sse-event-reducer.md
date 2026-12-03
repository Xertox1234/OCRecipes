---
title: "Replace useChat's handleEvent if-chain with a pure applyChatSseEvent"
status: done
priority: low
created: 2026-11-19
updated: 2026-12-01
assignee:
labels: [deferred, maintainability, client, chat]
github_issue:
---

# Replace useChat's handleEvent if-chain with a pure applyChatSseEvent

## Summary

Maintainability audit 2026-11-19 finding, deferred at triage by the owner: a structural refactor that deserves its own PR and review.

## Background

`client/hooks/useChat.ts` (863 lines on 2026-12-01, after #2177): `handleEvent` (from `:512`) is a 120-line chain of independent `if (data.x)` branches inside `sendMessage`, each dual-writing a ref and a state (`streamingRecipeRef.current = …` ×5).

Source: `docs/audits/2026-11-19-maintainability.md` (local manifest).

## Acceptance Criteria

- [x] One stream ref object + a single `publish()` to state
- [x] Pure `applyChatSseEvent(stream, data) -> { stream, effects }` with Vitest cases per event type
- [x] Effects (query invalidation, notify) run in the hook; 16 ms flush timer and epoch check unchanged

## Implementation Notes

- The shared stream request now lives in `client/lib/chat-stream.ts` (#2174, 2026-12-01); `useChat` already calls it. Keep using it, don't fork; this todo changes only how `useChat` applies each event.
- Review: mobile-reviewer.
- Behaviour-preserving refactor: existing tests stay green; new pure helpers get tests first.

## Scope Contract

- **Mechanisms to use:** existing patterns only (extract module / hook / pure function) — nothing new.
- **Files in scope:** client/hooks/useChat.ts, client/hooks/chat-sse-event.ts, related tests
- No new mechanisms, files, or abstractions beyond those listed.

## Risks

- Behaviour drift during the move — keep it a pure restructuring and diff behaviour against the existing tests.

## Updates

### 2026-11-19

- Filed from the 2026-11-19 maintainability audit (deferred at triage).

### 2026-12-01

- Triage: still current after #2174. Line numbers refreshed and the shared transport named (`client/lib/chat-stream.ts`).

### 2026-12-02

- Criterion 1 evidence: client/hooks/useChat.ts `streamRef` (one ChatStream ref) and `publishStream` (the single publish of non-content fields; content stays on the 16 ms timer / done / override paths).
- Criterion 2 evidence: client/hooks/chat-sse-event.ts `applyChatSseEvent`; client/hooks/**tests**/chat-sse-event.test.ts.
- Criterion 3 evidence: effects (invalidate, error copy, flush timer, epoch check) remain in useChat.ts; existing useChat.test.ts passes unchanged.
