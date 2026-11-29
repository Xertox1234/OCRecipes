---
title: "Refresh today's totals when a Coach reply that logged food at once ends in a stream error"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-29
assignee:
labels: [deferred, client]
github_issue:
---

# Refresh today's totals when a Coach reply that logged food at once ends in a stream error

## Summary

`CoachChat.tsx` refreshes the food log and daily summary queries when a reply
arrives carrying a food logged at once (`arrivedSavedRefreshKeys` in
client/lib/write-card-refresh.ts), but only in `onDone`. If the stream dies
after the server logged the food, the `onError` reconcile refetches the chat
messages only, so Home's totals stay stale until the next focus or refetch.

## Background

Found in the T2 mobile review. Coach roadmap T2 logs a small typed food during
the turn, so no Save tap runs the usual refresh.

## Acceptance Criteria

- [x] After a stream error, if the refetched newest reply carries a saved
      `loggedAtOnce` food card, the same refresh keys are invalidated.
- [x] A test of the pure helper covers the refetched-message case.

## Resolution (2026-11-29)

New pure helper `refetchedSavedRefreshKeys(messages, after)` in
client/lib/write-card-refresh.ts: when the newest re-read row is an assistant
reply newer than `after` and its metadata blocks (validated with
`filterValidBlocks`) carry a saved `loggedAtOnce` card, it returns the same
keys `arrivedSavedRefreshKeys` gives `onDone`; otherwise none. `CoachChat.tsx`'s
`onError` reconcile captures the newest reply id before the re-read and, once
the chat messages are refetched, invalidates those keys (before the turn-epoch
check, since the food was logged either way). Tests: the four
`refetchedSavedRefreshKeys` cases in
client/lib/**tests**/write-card-refresh.test.ts.
