---
title: "Callbacks passed to mutate() fire for the latest call only — overlapping calls drop the earlier ones' results; use mutateAsync().then plus a generation ref"
track: bug
category: logic-errors
tags: [client-state, hooks, react-native, tanstack-query, mutations, generation-counter]
module: client
applies_to: ["client/hooks/**/*.ts", "client/screens/**/*.tsx"]
symptoms: ["a second tap before the first request answers swallows the first request's failure toast", "two overlapping removes show one Undo bar, or the wrong one", "a slow Undo answer closes the Undo bar of a newer removal", "tests that fire one mutate at a time all pass"]
created: 2026-12-15
severity: medium
---

# Callbacks passed to mutate() fire for the latest call only

## Problem

The first version of `useGroceryRemoval` (PR #2358) passed `onSuccess` and
`onError` to each `mutate(vars, { … })` call. A user can swipe a second row
away before the first remove answers. TanStack Query v5 resets the observer
on every `mutate` call, so only the last call's per-call callbacks run, and
they run whichever call settles first. The first swipe's failure toast was
never shown, and its success could open no Undo bar or the wrong one.

## Symptoms

- Swipe two rows quickly while the first remove fails: no error toast for it.
- An Undo that answers after a newer remove sets the bar to null and hides
  the newer removal's Undo.
- Every single-call test passes. The bug needs two calls in flight.

## Root Cause

This is documented TanStack v5 behaviour ("Consecutive mutations"): callbacks
passed to `mutate` fire once, for the last call, regardless of which call
resolves first. Callbacks set in `useMutation({ … })` fire for every call, but
they have no per-call closure (see the epoch doc below).

## Solution

Call `mutateAsync(vars).then(onOk, onErr)`. Every call gets its own promise
and its own handlers. Then guard the shared UI slot (the one Undo bar) with a
generation ref. Every list action bumps the ref. An answer that arrives after
a newer action skips the shared-state write but still shows its own failure
toast:

```ts
const generation = useRef(0);
const nextGeneration = () => ++generation.current;
const isCurrent = (g: number) => g === generation.current;

const g = nextGeneration();
removeAsync({ listId, itemId }).then(
  ({ items, receipt }) => {
    if (!isCurrent(g)) return; // a newer action owns the bar
    setUndo({ message, items, receipt });
  },
  () => toast.error(`Couldn't remove ${name}.`), // always shown
);
```

Undo reads the generation without bumping it, so a restore that answers late
closes the bar only if no newer action has replaced it.

## Prevention

- A per-call callback on `mutate` is safe only when a second call can't start
  before the first settles (a disabled button, a modal that closes). A swipe,
  a list row or a repeat tap can overlap. Use `mutateAsync().then`.
- Test with two calls in flight: hold the first call's promise with a deferred
  helper, start the second, then settle them out of order.
- `.then(ok, err)` handles both outcomes, so the promise isn't left floating
  (`no-floating-promises`) and an error never becomes an unhandled rejection.

## Related Files

- `client/hooks/useGroceryRemoval.ts` — `mutateAsync` + `generation` ref
- `client/screens/meal-plan/__tests__/GroceryListScreen.remove.test.tsx` — two in-flight removes, stale Undo, late remove

## See Also

- [Hook-level mutation callbacks need an onMutate epoch](hook-level-mutation-needs-onmutate-epoch-context-2026-09-24.md) — the other half: callbacks set in useMutation have no per-call closure
- [setState + mutateAsync stale closure](setstate-mutateasync-stale-closure-2026-05-13.md) — a different mutateAsync trap
