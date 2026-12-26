---
title: A view tilted with perspective cuts holes in the views beside it on iOS, and the holes stay after release
track: bug
category: logic-errors
tags: [react-native, animation, reanimated, ios]
module: client
applies_to: ["client/hooks/usePressFeel.ts"]
symptoms: [A pressed button loses a diagonal corner while held, Strips of the numbers and buttons nearby go blank and stay blank at rest, Unit tests pass and a tap on the exact centre looks fine]
created: 2026-12-25
severity: medium
---

# A tilted view cuts through its neighbours on iOS

## Problem

The kit's press tilts a button toward the thumb with `perspective`, `rotateX`
and `rotateY`. On iOS that gave the button real depth inside its parent.

## Symptoms

Holding a button near its edge cut a diagonal piece out of it. After release,
strips of nearby views stayed blank. A tap on the centre has no tilt, so it
looked right.

## Root Cause

iOS sorts sibling layers by depth once one of them has a 3D transform, and cuts
them where their planes cross. Tall clipped children (the rolling digits' wheels)
overlap a lot of the screen, so they lost the most.

## Solution

On iOS, pass one `matrix` with the same x, y and w terms but no z terms
(`flatPress`). The shape drawn is the same and there is no depth to sort. Android
keeps the list: it has no such sorting, and React Native there takes its camera
distance from the matrix's depth terms.

## Prevention

- Look at a 3D press held near an edge, and again at rest, not only at a tap.
- Before you trust a simulator check of an edit, prove that the edit loaded.
  Metro started with `CI=1` does not watch files: a fix here looked as if it had
  failed because the app still ran the old code. Log a marker and grep for it.

## Related Files

- `client/hooks/usePressFeel.ts`
- `client/components/kit/RollingNumber.tsx`
