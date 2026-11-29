---
title: "Quick Log withdraw: two paths still keep a food the user never saw"
status: backlog
priority: low
created: 2026-11-29
updated: 2026-11-29
assignee:
labels: [deferred, architecture]
github_issue:
---

# Quick Log withdraw: two paths still keep a food the user never saw

## Summary

#2139 withdraws a food logged at once when the reply never reaches the user. Its PR body lists two paths it left out and promised to file them. These are those paths.

## Background

#2139 (merged 70a7c9aff, 2026-11-29) covers the stream aborting and the model call failing after the log. These two are still open:

1. **`persistCoachReply` fails after the card is placed.** The log stays, but no saved message shows it, so after a reload the user has a logged food with no reply in the thread.
2. **The offer-tool path saves its lead blocks with no abort check.** `deliverOfferToolCall` calls `persistCoachReply` even when the client has already gone.

Both are Low: rare failures, and the food can be deleted from the diary.

## Acceptance Criteria

- [ ] A `persistCoachReply` rejection after a Quick Log withdraws the log (the same withdraw call #2139 uses), and the error still reaches the caller.
- [ ] `deliverOfferToolCall` checks the abort signal before it saves, and an aborted turn saves nothing.
- [ ] A failing test first for each one (`npx vitest run <file>`).

## Implementation Notes

- `server/services/coach-pro-chat/offer-delivery.ts` (`persistCoachReply` at :22, `deliverOfferToolCall` at :71).
- `server/services/coach-pro-chat/finalize-turn.ts` (:257 and :276), where the turn ends.
- Reuse #2139's `streamProWithdrawingOnFailure` and `loggedShown` rather than adding a second withdraw path.
