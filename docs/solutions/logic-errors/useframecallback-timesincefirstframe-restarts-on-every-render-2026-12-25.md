---
title: "useFrameCallback's timeSinceFirstFrame starts again at 0 when the component renders, so an animation driven by it plays twice"
track: bug
category: logic-errors
tags: [react-native, performance, reanimated, useframecallback, worklet, animation]
module: client
applies_to: ["client/**/*.tsx"]
symptoms: ["A one-shot frame-driven animation reaches its end, then plays again from the start", "The replay follows a state change in the same component, such as the page becoming ready"]
created: 2026-12-25
severity: medium
---

# useFrameCallback's timeSinceFirstFrame starts again at 0 when the component renders

## Problem

The moving opening (`client/components/Opening.tsx`) read its time from
`useFrameCallback(({ timeSinceFirstFrame }) => …)`. Mid-animation it set React state. The render
restarted the clock and the opening played a second time. Its unit tests passed: they drove one fixed
callback, and a 3-second give-up timer ended the opening anyway.

## Root Cause

An inline callback is a new function on each render. Reanimated's hook unregisters the old one and
registers the new one, and a newly registered callback has no start time, so `timeSinceFirstFrame`
counts from 0 again.

## Solution

Keep the start in a shared value and use the frame's absolute `timestamp`:

```typescript
const startedAt = useSharedValue(-1);
const clock = useFrameCallback(({ timestamp }) => {
  if (startedAt.get() < 0) startedAt.set(timestamp);
  const t = (timestamp - startedAt.get()) / 1000;
```

## Prevention

- Use `timeSinceFirstFrame` only when a restart does no harm.
- A test stand-in for `useFrameCallback` must restart its count for each new function it is given, and
  the test must check the end before any fallback timer could have caused it.

## Related Files

- `client/components/Opening.tsx`
- `client/components/__tests__/Opening.test.tsx` — the stand-in clock
