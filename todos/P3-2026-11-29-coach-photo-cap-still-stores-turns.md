---
title: "Coach photo turns are stored after the day's photo count is spent"
status: backlog
priority: low
created: 2026-11-29
updated: 2026-11-29
assignee:
labels: [deferred, server]
github_issue:
---

# Coach photo turns are stored after the day's photo count is spent

## Summary

`POST /api/chat/conversations/:id/photo` (`server/routes/chat-photo.ts`)
stores the user's turn before it claims the day's `photoAnalysis` count, so a
spent count still writes two chat rows per request (the turn and the "photo
limit" reply).

## Background

Found while fixing the same order in the phone-read routes (`/barcode`,
`/label`, `/barcode-front`; archived todo
`todos/archive/P3-2026-11-26-coach-scan-cap-still-stores-turns.md`). Those now
claim the count first, answer 429 `LIMIT_REACHED` with no row stored, and give
the claim back with `storage.releaseDailyAiCall` when the message limit then
refuses the turn. The photo route was out of that todo's scope. Coach Pro's
message limit is effectively unlimited, so the only bound on stored rows here
is the in-memory rate limit (10 a minute).

## Acceptance Criteria

- [ ] When the day's photo count is spent, the photo route stores no chat row
      (429 `LIMIT_REACHED`, as the phone-read routes).
- [ ] A turn refused by the message limit still spends no photo count.
- [ ] Route tests cover both orders.

## Implementation Notes

- `server/routes/chat-photo.ts`: the claim at the `claimDailyAiCall(...,
"photoAnalysis", ...)` call; copy the order from `answerPhoneRead` in
  `server/routes/chat-barcode.ts`.
- The client already shows inline copy for `LIMIT_REACHED`
  (`client/components/coach/coach-photo-utils.ts`, `coachPhotoFailure`).
- Tests: `server/routes/__tests__/chat-photo.test.ts`.
