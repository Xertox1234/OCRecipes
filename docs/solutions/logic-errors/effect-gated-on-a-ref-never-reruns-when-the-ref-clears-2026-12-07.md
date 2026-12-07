---
title: "An effect that waits on a condition read from a ref never re-runs when the ref clears without a state change — a queued item sits until something unrelated re-renders"
track: bug
category: logic-errors
module: client
severity: medium
tags: [hooks, react-native, useEffect, refs, queue]
applies_to: ["client/components/**/*.tsx", "client/hooks/**/*.ts"]
symptoms: [A queue-flush effect checks a busy predicate that reads a ref, The work that set the ref can end without any state change (a cancelled picker returns early), The queued item goes out late and out of order, or never, until an unrelated dependency changes]
created: 2026-12-07
---

# An effect gated on a ref never re-runs when the ref clears

## Problem

V3 voice queues a hand-off (a spoken question sent on to typed Coach) and flushes it in an
effect whose dependencies are `handoffTick`, `turnBlocked`, `isStartingTurn` and `handleSend`.
`turnBlocked()` also reads `isPhotoBusy()`, which is a ref. With the photo picker open, a
hand-off arrived and was held back. When the user then cancelled the picker, `runPhotoSend` returned
before `setSending(true)`. The `finally` set `isSendingPhoto` to false, which it already was, so
React skipped the update. None of the effect's dependencies changed, so the queued question
waited until some unrelated re-render.

## Root Cause

Refs don't trigger renders. An effect can only notice a condition change through its dependency
list, and a value read through a ref is invisible to it.

## Solution

Give the ref-backed work a "settled" signal that the effect *does* watch. Here `useCoachPhotoSend`
gained an `onIdle` callback, fired in `.finally` after the ref clears, and CoachChat bumps
`handoffTick` from it. Test the path: busy → item queued → busy ends with no state change → item
sent.

## Prevention

When an effect's guard calls a function that reads a ref, list every way the ref can clear and
check that each one also changes a dependency.

## Related Files

- `client/components/coach/CoachChat.tsx`: the hand-off flush effect
- `client/hooks/useCoachPhotoSend.ts`: `onIdle`

## See Also

- [ref-guard-for-one-shot-effects](../design-patterns/ref-guard-for-one-shot-effects-2026-05-13.md)
