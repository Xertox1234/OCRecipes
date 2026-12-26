---
title: "An animated style or prop only follows the shared values its own updater uses — one read inside a helper worklet never redraws it"
track: bug
category: logic-errors
module: client
severity: medium
tags: [reanimated, worklets, shared-values, react-native-svg, animation]
symptoms: [An SVG path freezes at its last shape when the finger lifts while the view beside it keeps moving, An animated part moves only when React happens to re-render]
applies_to: ["client/**/*.tsx"]
created: 2026-12-25
---

# An animated style or prop only follows the shared values its own updater uses

## Problem

`StringSlider` drew its line with two `useAnimatedProps` updaters that both called a
small worklet, `line()`, which read the shared values. During a drag it looked right,
because each step re-rendered the component. When the finger lifted, the handle shivered
and the line stayed bent.

## Root Cause

Reanimated re-runs an updater when one of its _inputs_ changes. It finds the inputs by
scanning the updater's closure: shared values, arrays and plain objects
(`extractInputs` in `react-native-reanimated/src/mappers.ts`). It does not look inside a
function. An updater whose closure holds only `line` has no inputs, so nothing wakes it.

## Solution

Read the shared values in the updater and pass plain numbers to the helper:

```tsx
// Never redraws on its own
const line = () => {
  "worklet";
  return stringPaths(pos.get(), bend.get());
};
const props = useAnimatedProps(() => ({ d: line().filled }));

// Follows pos and bend
const props = useAnimatedProps(() => ({
  d: stringPaths(pos.get(), bend.get()).filled,
}));
```

## Prevention

Unit tests can't catch this: the shared mock runs every updater on each render. Types and
lint pass too. After sharing maths between updaters, watch the motion with nothing
re-rendering, such as the moment after the finger lifts.

## Related Files

- `client/components/kit/StringSlider.tsx`
- `client/components/kit/slider-line-utils.ts`

## See Also

- `docs/solutions/logic-errors/ios-perspective-tilt-cuts-through-neighbouring-views-2026-12-25.md`
