---
title: "Free user's Regenerate on their last daily message deletes the reply, then the resend is refused"
status: done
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

- [x] A free user at their last message cannot lose a reply through Regenerate: either the server reports the remaining
      count (and the client hides Regenerate at 0), or a regenerate does not spend a new message.
- [x] Pro behaviour unchanged.
- [x] Route and client tests cover the at-limit case.

## Implementation Notes

- **Owner decision (final, 2026-11-30): "Regenerate is free"** — a regenerate does NOT spend a new daily message. The
  alternative (a remaining-count API, with Regenerate hidden at 0) was declined; do not build it.
- Files: `client/components/coach/CoachChat.tsx` (`handleRetry`, `retryHeld`), `server/routes/chat-admit.ts`,
  `server/storage/chat-quota.ts`.
- As built: the resend carries `regenerateOf` (the saved question's id). Inside the limit check's locked transaction
  (`checkRegenerateTarget`) the server verifies it is the user's own latest typed Coach question with the same text
  (else 409 `CONFLICT`, nothing changed), then replaces that question and its reply with the resend in the same step.
  A free user's redo is free only when the question holds today's `coach_message` claim: that claim stays (its row goes,
  `message_id` goes null) and keeps the slot, and the resend gets only an uncounted `coach_regenerate` marker — so one
  free redo per message, and refunding or deleting the redo hands nothing back. Coach Pro's redo takes the normal limit
  check and a new claim, as before. The app no longer deletes anything itself, so a refused resend leaves the exchange
  saved; `retryHeld` is gone.

## Updates

### 2026-11-30

- Criterion 1 evidence: `server/storage/__tests__/chat-quota.test.ts` "chat quota — a free Regenerate" (real DB: at the
  limit a redo succeeds, a fourth fresh message is still refused, a redo of the redo is refused and deletes nothing, a
  refunded or deleted redo hands no slot back, IDOR / not-latest / different-text targets refused).
- Criterion 2 evidence: `server/routes/__tests__/chat-admit.test.ts` "a Coach Pro Regenerate is not free" and the
  storage test "a redo that is not free (Pro) takes the normal limit check".
- Criterion 3 evidence: route — `server/routes/__tests__/chat.test.ts` "Regenerate (regenerateOf)" and
  `chat-admit.test.ts` "admitTurn — Regenerate" (route tests mock storage; the counting itself is proven in the
  storage test above); client — `client/components/coach/__tests__/CoachChat.free.test.tsx` "keeps Regenerate at the
  limit, and it resends as a Regenerate", `CoachChat.branches.test.tsx` "CoachChat — handleRetry".
