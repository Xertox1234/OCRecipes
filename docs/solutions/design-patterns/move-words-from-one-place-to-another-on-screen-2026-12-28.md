---
title: "Moving something from one place on the screen to another: animate only the offset, measure against the overlay, and keep looking until it lands"
track: knowledge
category: design-patterns
module: client
tags: [react-native, performance, design-system, reanimated, animation]
applies_to: ["client/components/coach/SendLift.tsx", "client/components/kit/**/*.tsx"]
created: 2026-12-28
---

# Moving something from one place on the screen to another: animate only the offset, measure against the overlay, and keep looking until it lands
## When this applies

A view flies between two places that belong to different parts of the tree, such as the typed words that lift out of the message line into the chat (`SendLift`).

## Examples

**Leave the copy laid out at the start and animate only the offset.** If the copy is laid out at its end and starts with an offset back, the layout reaches the screen a frame before the offset does, and the words show at their end first.

**Measure both ends against the overlay, not the window.** `getBoundingClientRect` gives window places. On a tablet the screen's column starts further in, so the words flew too far right. Take the overlay's own corner off both.

**Two equal measurements don't mean the scroll is over.** After a send the list scrolls in two steps and stands still between them. The first version stopped measuring there and landed about 90 points too low. Look every frame until the words land, and send the spring to the new place when it moves: a running spring keeps its speed, so the path bends and doesn't jump.

**Give up by a clock, and always show the real thing.** The message is hidden while its copy flies. If no place is found in 300 ms, if the message is taller than the chat, or if its view goes away, end the flight and show it. Test that it is shown again: a review found that nothing did.

**Turn it off** for Reduce Motion and for screen readers.

## Why

The animation is the easy part. What goes wrong is where the ends are, because the page is still moving when you ask.

## Exceptions

Inside one parent a layout animation is simpler. See [when it runs without being asked](../logic-errors/layout-animation-runs-when-anything-above-it-moves-2026-12-28.md).

## Related Files

- `client/components/coach/SendLift.tsx`, `client/components/coach/send-lift-utils.ts`
