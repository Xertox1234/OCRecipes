---
title: "A Coach card's saved, busy and Undo state must live outside the card, because the timeline unmounts it"
track: knowledge
category: conventions
module: client
tags: [react-native, client-state, accessibility, performance, coach]
applies_to: ["client/components/coach/**/*.tsx", "client/screens/CoachHomeScreen.tsx"]
created: 2026-12-26
---

# A Coach card's saved, busy and Undo state must live outside the card, because the timeline unmounts it
## Rule

Anything a Coach card must remember after a tap (busy, saved, receipt, Undo, error, "unsure") goes in a store keyed by the card's id, or in the screen. It never goes in the card's own `useState`.

## Why

The timeline is virtualised, and a finished reply also moves from the streaming footer to a saved row. Both unmount the card. With local state, a saved card came back offering Save again, and a failure was never shown.

## Examples

- `write-card-session.ts` keeps one entry per `cardId`, and `useSyncExternalStore` reads it.
- A card with state outside its message must be part of the list's `extraData`, or the row does not redraw.
- A card that announces itself on mount repeats itself on every scroll. Announce from the action.
- Tie progress and results to the mutation's `variables` when one sheet serves several ids.
- Refuse an ignored tap before writing any ref or state.
- An optimistic toggle rolls back only the field it wrote. Cancel the running read before writing.
- A card for which the host draws nothing must take no space.

## Exceptions

State that means nothing after a scroll, such as pressed or a running animation, can stay in the card.

## Related Files

- `client/components/coach/blocks/write-cards/write-card-session.ts`
- `client/components/coach/TimelineList.tsx`

## See Also

- [Callbacks passed to mutate() are skipped](../logic-errors/mutate-callbacks-are-skipped-once-a-chat-card-unmounts-2026-12-22.md)
- [extraData for ref-based state](flatlist-extradata-for-ref-based-state-2026-06-03.md)
