---
title: "Fading a view with overlapping children tints the screen on Android, because each child fades by itself"
track: bug
category: logic-errors
tags: [react-native, android, animation, opacity, reanimated]
module: client
applies_to: ["client/**/*.tsx"]
symptoms: ["A cover or overlay shows a colour that should be hidden behind another layer while it fades, on Android only", "The same fade is clean on iOS"]
created: 2026-12-25
severity: medium
---

# Fading a view with overlapping children tints the screen on Android

## Problem

The opening fades out as one view: an orange cover with a white bowl grown over all of it. On iOS the page faded in
from white. On Android the page came through a cream tint in light mode and a brown one in dark mode.

## Root Cause

iOS draws a fading view and its children into one picture, then fades the picture. React Native on Android doesn't:
`ReactViewGroup.hasOverlappingRendering()` returns `needsOffscreenAlphaCompositing`, which is `false` by default, so
Android applies the opacity to each child separately. A half-faded white bowl then lets the orange behind it through.

## Solution

Set `needsOffscreenAlphaCompositing` on the view whose opacity changes, when its children (or its own background and a
child) overlap:

```tsx
<Animated.View needsOffscreenAlphaCompositing style={[styles.cover, { opacity }]}>
```

It costs an off-screen buffer the size of the view while it fades. That is fine for one short fade; don't put it on
list rows.

## Prevention

- Look at a fade on Android, frame by frame, before calling it done. A simulator check on iOS can't show this.
- A single layer, or children that don't overlap, needs nothing.

## Related Files

- `client/components/Opening.tsx`
