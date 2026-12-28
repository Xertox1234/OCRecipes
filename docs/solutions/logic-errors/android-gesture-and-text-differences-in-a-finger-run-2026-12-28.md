---
title: "Android starts a pan's distance at 0 when it activates, ends a row's press only on finger lift, and clips large text in a fixed line height"
track: bug
category: logic-errors
module: client
tags: [react-native, accessibility, design-system, android, gesture-handler]
applies_to: ["client/components/coach/CoachDrawer.tsx", "client/components/**/*.tsx"]
symptoms: ["A swipe's direction is always 'none' on Android at activation", "A pressed row stays lit on Android during a drag", "Letters are cut off at the largest text on Android"]
severity: medium
created: 2026-12-28
---

# Android starts a pan's distance at 0 when it activates, ends a row's press only on finger lift, and clips large text in a fixed line height
## Problem

In the side menu a finger can run down the words, or push the menu away to the left. It worked on iOS. On Android the menu didn't know which of the two was meant, a pressed row stayed lit, and the tails of the letters were cut off at the largest text size.

## Symptoms

- `translationX` and `translationY` are both 0 in `onActivate` on Android.
- A row stays in its pressed look while the finger is already on another row.
- The bottom of g, p and y is missing at the largest text size.

## Root Cause

- On Android, Gesture Handler counts the distance from the activation, so the way the finger came before it is missing. The same code told the two apart on iOS.
- `Pressable`'s `onPressOut` comes on Android only when the finger lifts, although the pan has taken over.
- Android 14 and later scale text on a curve: small numbers grow more than big ones. A `lineHeight` is bigger than its `fontSize`, so it grows less, and the line becomes too low for its letters.

## Solution

```ts
onBegin: (e) => down.set({ x: e.x, y: e.y }),
onActivate: (e) => {
  const from = down.get(); // not e.translationX: 0 here on Android
  closing.set(Math.abs(e.x - from.x) > Math.abs(e.y - from.y));
},
```

Keep the pressed row in your own state and clear it when the run starts. Leave `lineHeight` undefined on a label that has to grow.

## Prevention

- Decide a direction from the saved touch-down point on both systems.
- Look at every new gesture on both, and at large text on Android too.
- A swipe that starts at the very edge is Android's Back. Start yours further in.

## Related Files

- `client/components/coach/CoachDrawer.tsx`, `client/components/coach/coach-drawer-utils.ts`

## See Also

- [iOS text loses its last line at a whole-number line height](ios-text-loses-last-line-whole-number-lineheight-no-float-slack-2026-10-12.md)
