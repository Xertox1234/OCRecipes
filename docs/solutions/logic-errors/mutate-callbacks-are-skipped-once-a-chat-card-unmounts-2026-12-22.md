---
title: "A failed tap on a chat card says nothing after a scroll — callbacks passed to mutate() are skipped once the component unmounts"
track: bug
category: logic-errors
module: client
severity: medium
tags: [tanstack-query, mutation, toast, coach, client-state, react-native]
symptoms: ["A write fails and no error is shown", "Only happens when the card was scrolled away or folded before the answer came"]
applies_to: [client/components/coach/**/*.tsx, client/hooks/**/*.ts]
created: 2026-12-22
---

# Callbacks passed to `mutate()` are skipped once the component unmounts

## Problem

The Coach's day log card logged a meal with `mutate(id, { onError: () => toast.error(…) })`. The
hook sets `meta: { silentError: true }`, because its caller shows the failure. When the card left
the list (scrolled away, or folded to a receipt) before the request failed, nobody said anything:
the person believed the meal was logged.

## Root cause

TanStack Query runs callbacks given to `mutate()` only while the component that called it is
mounted. Callbacks given to `useMutation()` belong to the mutation and always run. `silentError`
then mutes the global toast, the one backstop left.

## Solution

Take the failure handler as an option of the hook and call it from the hook's own `onError`:

```ts
export function useConfirmMealPlanItem(options?: { onError?: (id: number) => void }) {
  return useMutation({
    …,
    onError: (_err, id) => options?.onError?.(id),
    meta: { silentError: true },
  });
}
```

Success feedback that only matters while the card is on screen can stay on `mutate()`.

## Prevention

- In anything a list can unmount (Coach cards, rows), never pair `silentError` with an `onError`
  given to `mutate()`.
- Test it: start the write, `unmount()`, reject the request, expect the toast.
