---
title: "CoachChat: plain state for used quick replies, fewer drilled props, a row memo that holds, streaming text out of the screen"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-26
assignee:
labels: [deferred, react-native, performance, maintainability]
github_issue:
---

# CoachChat: state, props and render cost

## Summary

CoachChat (1458 lines) re-renders every visible row on many state changes, and the whole screen on every streamed token. The row memo cannot be made to hold until two ref-plus-version-counter states become plain state. Deferred from the coach chat audit 2026-11-24, bundle K (owner 2026-11-26: small fixes now, refactors later).

## Background

Audit rows, in `docs/audits/2026-11-24-coach-chat.md`:

- **L115:** `usedQuickRepliesRef` with `quickReplyVersion`, and `acceptedCommitmentsRef` with `commitmentVersion`, mutate a ref and bump a counter. **This must come first.** Rows read those refs, and they only update today because their memo never holds. A working memo would freeze them.
- **L35:** `CoachMessageRow`'s memo is defeated. `renderItem` builds a fresh `view` (from `deriveMessageView`) and an inline `onSaveRecipe` for every row. `writeCardEdits` is passed whole, so one edit re-renders every row.
- **L36:** `useCoachStream`'s text state lives in CoachChat, so every 50 ms tick re-renders the screen. The footer then re-parses the whole reply, which is quadratic over a reply.
- **L116:** the finder props (9 of them) are drilled through three layers.
- **S3:** `client/components/coach/CoachChat.tsx` is over 600 lines (1458).

L37 (the Ask Coach sheet) was fixed in bundle K with a `ChatBubble` memo and a split scroll. Its speed test, `client/components/__tests__/CoachOverlayContent.speed.test.tsx`, is the model for measuring here.

## Acceptance Criteria

- [x] L115: used quick replies and accepted commitments are plain state (a `Set` in `useState`), with no version counters.
- [x] L35: a render-count test shows a streamed tick, and a write-card edit on one card, re-render only the rows they touch.
- [x] L36: a render-count test shows a streamed tick no longer re-renders the screen's input bar or list header, for example by moving the streaming text into the footer component.
- [x] L116: the finder props travel as one stable object or a context.
- [x] Existing CoachChat tests pass. Checked on the simulator: streaming, quick replies, write cards, the finder.

## Implementation Notes

- Files: `client/components/coach/CoachChat.tsx`, `CoachMessageRow.tsx`, `StreamingBubble.tsx`, `client/hooks/useCoachStream.ts`, `client/components/ChatBubble.tsx` (already memoized).
- Order: L115, then L35, then L36. L116 is independent.

## Updates

### 2026-11-30

- Criterion 1 evidence: `acceptedCommitmentsRef`/`commitmentVersion` no longer exist (grep of client/ and shared/ finds none); `usedQuickRepliesRef`/`quickReplyVersion` are now a `useState` Set in `CoachChat.tsx`. `savedRecipeIdsRef` (same freeze hazard once the memo holds) became state too.
- Criterion 2 evidence: `client/components/coach/__tests__/CoachChat.render-cost.test.tsx` (write-card edit re-renders only its row); `CoachMessageRow` memo uses `areRowPropsEqual`; `handleSend` reads edits via a ref.
- Criterion 3 evidence: same test file (a streamed tick leaves the input bar and saved rows alone); `useCoachStream` gains `textStore` and `trackText`; `LiveStreamingBubble` subscribes. Hook test in `useCoachStream.test.ts`.
- Criterion 4 evidence: `FinderContext` object (`blocks/index.tsx`), built once with `useMemo` in `CoachChat.tsx`; `BlockRenderer` takes `finder` instead of seven props.
- Criterion 5 evidence: existing coach tests pass (hook doubles updated for `textStore`). Simulator check 2026-11-30 (iPhone 17 Pro, demo Coach Pro account, local server + Metro on 5abb40fd1): a streamed reply grew between two frames 1.5 s apart and the finished text stayed on screen; the brief's quick reply sent and then hid; a food write card logged once ("Logged to Breakfast · 224 cal", one card, two `daily_logs` rows) with Undo; the recipe search ran ("Searching recipes…", "Checked: quick chicken dinner recipes") but the model answered in text, so no finder card rendered — the finder-card props path is covered by tests only.
