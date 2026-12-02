---
title: "Other refused first sends can still leave an empty chat (Ask Coach overlay, photo cap, failed delete)"
status: backlog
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

- [ ] Each of the three paths is either confirmed to leave no empty conversation, or fixed so it
      leaves none (only a conversation this send created and that has no messages is removed).
- [ ] A test per fixed path.

## Implementation Notes

- Reuse `refusedNewConversation` (`client/components/coach/coach-chat-utils.ts`) and the
  `onRefusedNewConversation` prop added in #2171.
- Owner decision (2026-12-01): fix (3) server-side. `getChatConversations` (`server/storage/chat.ts:75`)
  leaves out coach conversations that have no messages and are older than one minute. Nothing is
  deleted. This also hides empty chats left by paths (1) and (2), so each of those is either fixed
  in the client the #2171 way or confirmed covered by the server filter, with a test.
- Keep a just-created conversation (under a minute old) in the list, so a send that is still in
  flight never loses its chat. Recipe conversations are unaffected.
- Files: `client/components/CoachOverlayContent.tsx`, `client/screens/CoachProScreen.tsx`,
  `server/storage/chat.ts`, `server/storage/__tests__/chat.test.ts`, and the client tests beside them.
- Review: server-reviewer (list query) + mobile-reviewer.

## Updates

### 2026-11-30

- Initial creation (deferred from #2171).

### 2026-12-01

- Owner triage: path (3) is fixed server-side — the conversation list hides coach chats with no messages older than one minute; nothing is deleted. Written into Implementation Notes.
