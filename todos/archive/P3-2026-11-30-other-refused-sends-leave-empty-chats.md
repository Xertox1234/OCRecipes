---
title: "Other refused first sends can still leave an empty chat (Ask Coach overlay, photo cap, failed delete)"
status: done
priority: low
created: 2026-11-30
updated: 2026-12-01
assignee:
labels: [deferred, client-state, coach]
github_issue:
---

# Other refused first sends can still leave an empty chat

## Summary

#2171 deletes the empty conversation a CoachPro send created when that first send is refused with
`DAILY_LIMIT_REACHED`. Three paths it does not cover can still leave an empty "New Chat".

## Background

Deferred warnings from the #2171 executor (todo
`todos/archive/P3-2026-11-30-daily-limit-refused-send-leaves-empty-new-chat.md`), not yet reproduced:

1. The Ask Coach overlay (`CoachOverlayContent`) also creates a conversation with
   `useCreateConversation` before sending; it has no `onRefusedNewConversation` handling.
2. A first photo send refused by the photo cap returns `LIMIT_REACHED`, not `DAILY_LIMIT_REACHED`
   (`server/routes/chat-photo.ts`), so the #2171 cleanup does not run.
3. When the cleanup's `DELETE` fails (network, rate limit), `CoachProScreen` only logs a warning, and
   the empty chat stays.

## Acceptance Criteria

- [x] Each of the three paths is either confirmed to leave no empty conversation, or fixed so it
      leaves none (only a conversation this send created and that has no messages is removed).
- [x] A test per fixed path.

## Implementation Notes

- Reuse `refusedNewConversation` (`client/components/coach/coach-chat-utils.ts`) and the
  `onRefusedNewConversation` prop added in #2171.
- For (3), the simplest fix is server-side: a list query that hides empty coach conversations older
  than a minute, or a retry. Pick one and say why.

## Updates

### 2026-11-30

- Initial creation (deferred from #2171).

### 2026-12-01

- (1) Ask Coach overlay: fixed. When its first question is refused with `DAILY_LIMIT_REACHED` and the re-read shows nothing saved, the sheet deletes the conversation it created when it closes (unmount), unless a later send started. Only that code: the text chat route can answer 500 after it has stored the turn, so "any refusal" is not safe. Tests: `client/components/__tests__/CoachOverlayContent.test.tsx` "a refused first question" (one case plus three controls: an interrupted stream, a saved question, a later send).
- (2) Photo/scan cap: fixed. `coachPhotoFailure` marks `DAILY_LIMIT_REACHED` and `LIMIT_REACHED` as `storedNothing`; both refuse before any write (`server/routes/chat-photo.ts`, `chat-barcode.ts`: the brief is only prepared, and saved later with the turn), and CoachChat hands the conversation back on `storedNothing` instead of `atDailyLimit`. Tests: `coach-photo-utils.test.ts`, `CoachChat.test.tsx` "a refused first photo send" (with a control).
- (3) Failed cleanup DELETE: `useDeleteConversation({ retryServerErrors: true })` retries twice after a 5xx or a failure with no status; a 4xx is final. Offline needed nothing: the mutation pauses and resumes on reconnect. Picked over a server filter that hides empty conversations: the retry is client-only and small, while the filter changes a list query every conversation screen reads. Residual: a server error that outlasts the retries, or the app killed while offline, still leaves the empty chat in the list, where the user can delete it. Tests: `useChat.test.ts` "retryServerErrors", `CoachProScreen.test.tsx`.
- Not run on a simulator or device.
