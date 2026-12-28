---
title: "The callback of a way-out animation can arrive after something new came in, and remove the new thing"
track: bug
category: logic-errors
module: client
tags: [react-native, hooks, design-system, reanimated, animation]
applies_to: ["client/navigation/PagePill.tsx", "client/components/kit/**/*.tsx"]
symptoms: ["A newly shown pill or row vanishes at once when it arrives while the last one is leaving"]
severity: medium
created: 2026-12-28
---

# The callback of a way-out animation can arrive after something new came in, and remove the new thing
## Problem

The pill keeps drawing its last job while it slides away, and the end of that animation removes it. A new job that started in the last frames of the slide was removed too.

## Symptoms

- Now and then a new pill, toast or row doesn't show. Doing it again more slowly works.

## Root Cause

The animation ends on the UI thread and tells JS through `scheduleOnRN`. By the time it arrives, `finished` is true about the old animation and says nothing about the present state.

## Solution

Keep what is there now apart from what is still drawn, and let the present win:

```ts
// `now` first: a last one's way out can end just after a new one came.
return { drawn: now ?? drawn, leaving: now === null, gone };
```

The late callback may still clear `drawn`. It no longer matters.

The same goes for a shared value: it belongs to the component, not to the item it draws. An item with a new id needs a new `key`, or its first frame has the last one's position.

## Prevention

- A callback that removes something must name what it removes, or lose to newer state.
- Test the order "new one arrives, then the old callback runs". The shared mock can't do it: see [what the shared mocks drop](../conventions/shared-test-mocks-drop-layout-styles-and-spring-callbacks-2026-12-28.md).

## Related Files

- `client/navigation/PagePill.tsx`, `client/components/coach/SendLift.tsx` (`end(id)` checks the id)

## See Also

- [consolidated sheet state: the close handler needs a kind guard](consolidated-sheet-state-close-handler-needs-kind-guard-2026-09-25.md)
