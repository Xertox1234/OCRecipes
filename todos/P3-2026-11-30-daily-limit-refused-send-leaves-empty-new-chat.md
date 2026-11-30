---
title: "A send refused at the daily limit still creates an empty 'New Chat' conversation"
status: backlog
priority: low
created: 2026-11-30
updated: 2026-11-30
assignee:
labels: [deferred, client-state, coach]
github_issue:
---

# A send refused at the daily limit still creates an empty "New Chat" conversation

## Summary

On CoachPro, a free user's first send in a new chat creates the conversation, then the message is refused at the daily limit (429, `DAILY_LIMIT_REACHED`). The conversation stays behind with no messages, as an empty "New Chat" in the thread bar.

## Background

Seen on the simulator 2026-11-30 with a free account on CoachPro, while checking the one Coach chat work (`docs/superpowers/plans/2026-11-30-one-coach-chat.md`). Free users have 3 messages a day, so every new chat they start after the limit leaves one more empty thread. Deferred: not part of PR 4 (dead-code deletion).

`CoachProScreen.handleCreateConversation` (`client/screens/CoachProScreen.tsx`, `createConversation({ type: "coach" })`) runs before the message is sent. CoachChat's stream `onError` (`client/components/coach/CoachChat.tsx`, the `ErrorCode.DAILY_LIMIT_REACHED` branch) sets `isAtDailyLimit` but leaves the new conversation alone.

## Acceptance Criteria

- [ ] After a refused first send (daily limit) in a new chat, no empty conversation is left: none in the thread bar, none in AllConversations, none on the server.
- [ ] A test covers it (the refused first send leaves no conversation, either because none was created or because it is deleted on the 429).
- [ ] A refused send in an existing conversation keeps that conversation and its messages.

## Implementation Notes

- Two ways: create the conversation lazily (only once the server accepts the message), or delete it when the first send comes back `DAILY_LIMIT_REACHED`. The server could also refuse before creating (check the limit in the create route) — check `server/routes/chat.ts` for where the limit is counted.
- Delete-on-429 must only remove a conversation this send created and that has no messages; never one the user opened.
- Files: `client/screens/CoachProScreen.tsx`, `client/components/coach/CoachChat.tsx`, `client/hooks/useCoachStream.ts`, possibly `server/routes/chat.ts`.
- The inline at-limit notice and UpgradeModal stay as they are (owner decision 3 in the plan).

## Updates

### 2026-11-30

- Initial creation (simulator sighting, free account on CoachPro).
