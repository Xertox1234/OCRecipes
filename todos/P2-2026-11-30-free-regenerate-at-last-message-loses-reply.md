---
title: "Free user's Regenerate on their last daily message deletes the reply, then the resend is refused"
status: backlog
priority: medium
created: 2026-11-30
updated: 2026-11-30
assignee:
labels: [deferred, client-state, api]
github_issue:
---

# Free user's Regenerate on their last daily message deletes the reply, then the resend is refused

## Summary

Once free and Coach Pro share one chat screen (plan `docs/superpowers/plans/2026-11-30-one-coach-chat.md`, part 3), free
users get Regenerate. Regenerate deletes the user turn and the reply, then resends. A free user who has just used their
third message of the day loses the reply: the resend gets a 429 `DAILY_LIMIT_REACHED`.

## Background

- `handleRetry` in `client/components/coach/CoachChat.tsx` deletes both rows via `DELETE /api/chat/messages/:id`
  (`deleteChatMessage`, `server/storage/chat.ts`), which removes the rows only.
- The quota claim survives the delete (`recipeFinderClaims.messageId` is `onDelete: "set null"`), and
  `countCoachMessagesToday` (`server/storage/chat-quota.ts`) takes the larger of today's rows and claims, so the resend
  is a new claim.
- Part 2 hides Regenerate after a send has already been refused with `DAILY_LIMIT_REACHED`. Before any refusal the
  client cannot know the count: no endpoint returns it.

## Acceptance Criteria

- [ ] A free user at their last message cannot lose a reply through Regenerate: either the server reports the remaining
      count (and the client hides Regenerate at 0), or a regenerate does not spend a new message.
- [ ] Pro behaviour unchanged.
- [ ] Route and client tests cover the at-limit case.

## Implementation Notes

- Owner decision needed between the two options in criterion 1 (spend vs refund on regenerate).
- Files: `client/components/coach/CoachChat.tsx` (`handleRetry`, `retryHeld`), `server/routes/chat-admit.ts`,
  `server/storage/chat-quota.ts`.
