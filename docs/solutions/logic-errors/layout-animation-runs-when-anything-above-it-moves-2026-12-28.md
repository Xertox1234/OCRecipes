---
title: "A layout animation runs whenever its view moves inside the nearest real parent, so a card glides over the text when something above it shrinks"
track: bug
category: logic-errors
module: client
tags: [react-native, performance, design-system, reanimated, animation]
applies_to: ["client/components/coach/**/*.tsx", "client/components/kit/**/*.tsx"]
symptoms: ["A card slides over the text under it when a message above it changes size"]
severity: medium
created: 2026-12-28
---

# A layout animation runs whenever its view moves inside the nearest real parent, so a card glides over the text when something above it shrinks
## Problem

Each Coach card is wrapped in `Morph`, whose layout animation makes a card fold into a receipt in place. When a newer reply came, the words above an older card became smaller. The card had not changed, yet it glided to its new place, over the text below it.

## Symptoms

- A card slides although nothing about the card changed.
- Text and card overlap for the length of the animation.

## Root Cause

A layout animation compares the view's frame with its last one **in its native parent**. React Native flattens plain wrapper views away, so that parent can be much higher up than the JSX suggests. Any sibling that changes height in between moves the frame.

## Solution

Give the animated views a real parent that moves with them and has no layout animation itself:

```tsx
<View collapsable={false} style={styles.cards}>{cards}</View>
```

The parent jumps to its new place at once. Inside it nothing moved, so nothing animates. Without `collapsable={false}` the wrapper is flattened and changes nothing.

## Prevention

- When you add `layout=` to a view, ask what else can change height inside the same native parent.
- Unit tests can't see this: jsdom lays nothing out. Look at it with two items on screen while the upper one changes.

## Related Files

- `client/components/coach/CoachCardHost.tsx`

## See Also

- [a focus move needs a real native view](screen-reader-focus-moves-need-the-modal-gone-and-a-real-native-view-2026-12-19.md) — another effect of flattening
