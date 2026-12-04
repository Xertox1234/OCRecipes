---
title: "React Compiler bails on a Reanimated shared value written through .value — use .set() and .get()"
track: bug
category: code-quality
tags: [react-native, hooks, performance, typescript]
module: client
applies_to: ["client/screens/**/*.tsx", "client/components/**/*.tsx"]
symptoms: ["`node scripts/check-react-compiler-bailouts.js` reports a new bailout for a component that writes `sharedValue.value = …` in an effect, a layout handler or an event handler", "The compiler's reason for the file is `This value cannot be modified`"]
created: 2026-12-04
severity: medium
---

# React Compiler bails on a Reanimated shared value written through .value — use .set() and .get()

## Problem

`WriteCardShell.tsx` (#2247, the saved-card fold) held its height, reveal, tick and flash in `useSharedValue` and wrote them the classic way:

```ts
height.value = withTiming(next, collapseTimingConfig);
```

The bailout ratchet reported one new bailout for the file.

## Symptoms

- The ratchet names a component whose only unusual code is shared-value writes.
- Printing the compiler's own reason for the file gives `This value cannot be modified`.
- Unit tests and tsc pass. Vitest doesn't run the compiler, so nothing else notices.

## Root Cause

A shared value is returned by a hook. React Compiler treats a hook's return value as immutable, so an assignment to one of its properties (`sv.value = x`) breaks its rules. It does not throw; it skips the whole component, and every manual memo the component would otherwise not need becomes load-bearing again.

## Solution

Use the method forms, which the compiler reads as ordinary calls:

```ts
height.set(withTiming(next, collapseTimingConfig)); // write
const current = height.get(); // read, on the JS thread or in a worklet
```

Convert every access in the file, reads included, so the file has one style. After the change the ratchet reported 0 new bailouts for #2247.

## Prevention

Run `node scripts/check-react-compiler-bailouts.js` after adding a shared value to a component. CI's lint step runs it too, but finding out locally saves a push.

## Related Files

- `client/components/coach/blocks/write-cards/WriteCardShell.tsx` — every shared value uses `.set()` / `.get()`
- `scripts/check-react-compiler-bailouts.js` — the ratchet

## See Also

- [react-compiler-bails-on-a-conditional-inside-a-try](react-compiler-bails-on-a-conditional-inside-a-try-2026-10-10.md) — another silent whole-component bailout
- [react-compiler-bails-on-try-finally-inside-a-hook-callback](react-compiler-bails-on-try-finally-inside-a-hook-callback-2026-10-18.md) — the `finally` trigger
- [../best-practices/react-compiler-memoization-audits-2026-06-10.md](../best-practices/react-compiler-memoization-audits-2026-06-10.md) — why a bailout matters
