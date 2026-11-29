---
title: "Coach barcode and label turns are stored after the day's scan count is spent"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-29
assignee:
labels: [deferred, server]
github_issue:
---

# Coach barcode and label turns are stored after the day's scan count is spent

## Summary

`POST /api/chat/conversations/:id/barcode` and `/label` store the user's turn
before they claim the day's `coachBarcodeScan` / `coachLabelRead` count, so a
spent count still writes two chat rows per request (the turn and the "scan
limit" reply).

## Background

Found by the security review of Coach roadmap V5 (the `/label` route). The
`/barcode` route has the same order. Coach Pro's daily message limit is
effectively unlimited (999999), so the only bound on stored rows is the
in-memory rate limit (10 or 15 a minute, reset on deploy): about 20,000+
rows a day for one account looping the route. The counts do bound the cards
and the product lookups / allergy-profile reads. Deferred because it changes
the shared handler's order for both routes.

## Acceptance Criteria

- [x] When the day's count is spent, the request stores no chat row (for
      example: claim the count before the turn and answer 429 with
      `DAILY_LIMIT_REACHED`, or decide the current reply-in-chat is wanted
      and bound rows another way).
- [x] A turn refused by the message limit still spends no count.
- [x] Route tests cover both orders.

## Implementation Notes

- `server/routes/chat-barcode.ts` → `answerPhoneRead` (shared by both routes).
- Client copy for the refusal: `client/components/coach/coach-photo-utils.ts`
  (`coachPhotoFailure`).
- Tests: `server/routes/__tests__/chat-barcode.test.ts`.

## Resolution (2026-11-29)

`answerPhoneRead` (`server/routes/chat-barcode.ts`, shared by `/barcode`,
`/label` and `/barcode-front`) now claims the turn's daily count first. A
spent count answers 429 `LIMIT_REACHED` and stores no chat row; the app shows
an inline "today's scan/photo limit" line (`coachPhotoFailure`,
`client/components/coach/coach-photo-utils.ts`) instead of the
coaching-limit banner that `DAILY_LIMIT_REACHED` raises, since typed messages
still work. When the message limit then refuses the turn, the new
`storage.releaseDailyAiCall` (`server/storage/community-generation-log.ts`)
gives the claim back under the same advisory lock, and the existing 429
`DAILY_LIMIT_REACHED` is sent, so that turn spends no count.

Tests:

- `server/routes/__tests__/chat-barcode.test.ts`: "429s, storing no chat row
  and looking nothing up, when the day's scans are spent", "claims the scan
  before it stores the turn", "429s at the daily message limit, giving the
  scan back, without looking anything up", and the label route's "429s,
  storing no chat row and reading nothing, when the day's reads are spent" and
  "429s at the daily message limit, giving the read back, reading nothing".
- `server/routes/__tests__/chat-barcode-front.test.ts`: the same two cases
  for the front-of-pack route.
- `server/storage/__tests__/community.test.ts` → `releaseDailyAiCall` (three
  tests against the real database).
- `client/components/coach/__tests__/coach-photo-utils.test.ts`: the
  `LIMIT_REACHED` copy for photo and barcode.

The Coach photo route (`server/routes/chat-photo.ts`) has the same order and
was out of scope: `todos/P3-2026-11-29-coach-photo-cap-still-stores-turns.md`.
The client half needs an OTA to show the new line; until then a spent count
shows the generic "Couldn't send" line.
