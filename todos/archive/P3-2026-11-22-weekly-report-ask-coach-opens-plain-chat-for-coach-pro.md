---
title: "Weekly Report's ask-the-coach opens the plain chat for a Coach Pro user"
status: done
priority: low
created: 2026-11-22
updated: 2026-11-30
assignee:
labels: [deferred, react-native, coach]
github_issue:
---

# Weekly Report's ask-the-coach opens the plain chat for a Coach Pro user

## Summary

`openCoachWithMessage` (Weekly Report) still opens a new chat on the plain `Chat` screen for
everyone. For a Coach Pro user that chat draws no write cards, so a card in the reply cannot be
saved there.

## Background

Deferred from the Coach Pro links fix (#1973, 2026-11-22), which routes existing conversations
to `CoachPro` by plan. Its archived todo settled `openCoachWithMessage` as staying on `Chat` for
every plan, an implementation call rather than an owner ruling. The gap it leaves is that a Pro
user's Weekly Report reply has no usable cards. A new chat that starts with a message
was left on `Chat` because `CoachPro` has no "start with this message" param: its draft opens
with the opening brief, and `ChatScreen` owns the `initialMessage` auto-send (with its
malformed-id guard). `ChatScreen`'s hand-off to `CoachPro` deliberately skips chats opened with
no id, so the first send does not pull the user out mid-reply.

## Acceptance Criteria

- [x] A Coach Pro user who asks the coach from the Weekly Report gets the reply's write cards.
- [ ] A free user's Weekly Report question still opens `Chat` and auto-sends as today.
- [x] Tests cover both plans.

## Implementation Notes

- `client/navigation/openCoachConversation.ts` (`openCoachWithMessage`),
  `client/screens/WeeklyReportScreen.tsx`, `client/screens/CoachProScreen.tsx` (a one-shot
  starting-message param, read-and-clear like `selectedConversationId`),
  `client/navigation/ChatStackNavigator.tsx` (`CoachPro` params type).
- Route choice helpers: `client/navigation/coachConversationRoute.ts`.

## Dependencies

- None.

## Risks

- The opening brief and a starting message on the same draft: decide which shows.

## Updates

### 2026-11-22

- Initial creation (deferred from the Coach Pro links fix).

### 2026-11-30

- Done in One Coach chat, part 3 (plan `docs/superpowers/plans/2026-11-30-one-coach-chat.md`, PR 3).
  `openCoachWithMessage` now opens `CoachPro` with a one-shot `initialMessage` for every plan
  (`client/navigation/openCoachConversation.ts`); `CoachProScreen` reads and clears it, starts a
  brief-less draft and auto-sends it once (part 2, #2161), so a Coach Pro user's reply shows its
  write cards. The Risk is settled: a starting message's draft shows no brief.
- Criterion 2 not met: superseded by the owner's decision of 2026-11-30 (one Coach chat for every
  plan, todo `todos/P3-2026-11-26-two-chat-stacks-shared-plumbing.md`). A free user's Weekly
  Report question now opens the same `CoachPro` screen (Pro tools hidden) and auto-sends there;
  the plain `Chat` screen is no longer routed.
- Criterion 3: the route no longer depends on the plan, so one helper test covers both
  (`client/navigation/__tests__/openCoachConversation.test.ts`); the free and Pro sides of the
  auto-send are covered by `CoachProScreen.test.tsx` (part 2) and `CoachChat.free.test.tsx`
  (part 1).
