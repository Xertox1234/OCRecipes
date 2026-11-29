---
title: "A food logged at once can outlive a client that leaves after finalize's abort check"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-29
assignee:
labels: [deferred, server]
github_issue:
---

# A food logged at once can outlive a client that leaves after finalize's abort check

## Summary

Coach roadmap T2 logs a small typed food during the `log_food_item` tool
call. `finalizeTurn` (server/services/coach-pro-chat/finalize-turn.ts) withdraws
that log when the client has left, but it checks `isAborted()` once, before
`persistCoachReply`, which checks again. A client that disconnects between the
two checks leaves the food logged while the route's abort path
(`settleAbortedCoachTurn` in server/services/chat-turn.ts) stores only the
partial text, with no write_card block. The log is still in the user's food
log, but the chat has no card or Undo for it.

## Background

Found in the T2 review (security and server reviewers). The window is a few
milliseconds wide and the log is the user's own, from their own words, and
visible in their food log, so this is low.

The final T2 review found a close relative: if the model call fails with a
non-abort error after the food was logged (a provider 5xx mid-stream),
`finalizeTurn` never runs, so the log stays while the user sees only an
error. The next turn's `describeLoggedFood` line stops a double log, and the
entry can be edited in the food log. A fix: catch in `handleCoachChat`
(server/services/coach-pro-chat.ts) and call `withdrawFoodLoggedAtOnce`.

## Acceptance Criteria

- [x] A turn that ends aborted after its food was logged at once either
      withdraws the log or stores the reply with its write_card block, so the
      card and its Undo are reachable.
- [x] A test covers an abort that lands after finalize's first check.
- [x] A model call that throws after the food was logged withdraws the log.

## Resolution (2026-11-29)

- `finalizeTurn` (server/services/coach-pro-chat/finalize-turn.ts) now records
  whether the food logged at once was placed in the reply's blocks
  (`loggedShown`). If the client has left by the time the reply would be
  saved, `persistCoachReply` is skipped and the route's abort path stores
  only the partial text, so the log is withdrawn with
  `withdrawFoodLoggedAtOnce`.
- `streamReply` (server/services/coach-pro-chat/stream-reply.ts) runs the Pro
  stream through `streamProWithdrawingOnFailure`, which withdraws a food
  logged at once when the model call throws (a provider error mid-stream,
  `CoachProviderFailureError` included) and then rethrows. It sits there
  rather than in `handleCoachChat` because only the stream holds the logged
  block until it returns.
- Tests in `server/services/__tests__/coach-pro-chat-write-cards.test.ts`
  ("a small food log applied at once"): "a log the user never got to see is
  withdrawn: the client left after the card was placed, before the reply was
  saved" and "a log the user never got to see is withdrawn: the model call
  failed after it was logged". Both failed before the change (no
  `withdrawLoggedWriteCard` call) and pass after it.
