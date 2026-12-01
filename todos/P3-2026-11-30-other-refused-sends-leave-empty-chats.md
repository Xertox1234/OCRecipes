---
title: "Other refused first sends can still leave an empty chat (Ask Coach overlay, photo cap, failed delete)"
status: backlog
priority: low
created: 2026-11-30
updated: 2026-11-30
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

- [ ] Each of the three paths is either confirmed to leave no empty conversation, or fixed so it
      leaves none (only a conversation this send created and that has no messages is removed).
- [ ] A test per fixed path.

## Implementation Notes

- Reuse `refusedNewConversation` (`client/components/coach/coach-chat-utils.ts`) and the
  `onRefusedNewConversation` prop added in #2171.
- For (3), the simplest fix is server-side: a list query that hides empty coach conversations older
  than a minute, or a retry. Pick one and say why.

## Updates

### 2026-11-30

- Initial creation (deferred from #2171).
