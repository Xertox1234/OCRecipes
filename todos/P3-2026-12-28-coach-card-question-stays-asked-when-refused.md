---
title: 'A Coach card''s question says "Asked the Coach" when the message was refused'
status: backlog
priority: low
created: 2026-12-28
updated: 2026-12-28
assignee:
labels: [deferred, client-state]
github_issue:
---

# A Coach card's question says "Asked the Coach" when the message was refused

## Summary

A tap on a card's question ("Add to groceries") is marked used as soon as the turn starts. When the server then refuses it, such as at the daily limit, the row stays off and says "Asked the Coach".

## Background

Seen on the Android emulator on 2026-12-28 while looking at the new recipe card. Older than that card: `onQuickReply` in `CoachHomeScreen.tsx` has done this for every card since before it. Deferred because the words are not lost: they stay in the chat to send again, or go back to the message box at the limit. "Ask again" on a closed save card uses the same set.

## Acceptance Criteria

- [ ] A card's question that was refused or failed is offered again, unless its words wait in the chat with their own Try again: then the two must not both send it
- [ ] A question that was answered stays used
- [ ] The same for a closed save card's "Ask again"

## Implementation Notes

- `client/screens/CoachHomeScreen.tsx` (`usedKeys`, `onQuickReply`)
- `client/hooks/useCoachHomeTurn.ts`: `startTurn` resolves true when the turn starts; `onError` is where a refusal is known
- `client/components/coach/blocks/RecipeHero.tsx` keeps its own `tapped` set and gives back when the promise resolves false or rejects
