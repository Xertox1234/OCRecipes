---
title: A disabled Pressable inside a pressable row hands the tap to the row — the greyed button ticks the item
track: bug
category: logic-errors
module: client
severity: medium
tags: [react-native, accessibility, pressable, responder]
symptoms: [Tapping a greyed-out inner button (− at the lowest amount) ticks or opens the whole row, A test asserting the parent onPress was NOT called fails only because the mock bubbles clicks, so the assertion gets deleted as a mock artifact]
applies_to: ["client/**/*.tsx"]
created: '2026-12-15'
---

# A disabled Pressable inside a pressable row hands the tap to the row

## Problem

The grocery row is a `Pressable` that ticks the item. Slice 3b (#2362) put − / + amount buttons inside it. The first version set `disabled={!canLess}` on −. On the simulator, tapping the greyed − at the lowest amount ticked the item.

## Symptoms

- A tap on a disabled inner button triggers the outer row's `onPress`.
- In Vitest the RN mock's `Pressable` click bubbles to the parent even for an **enabled** child, so a "parent not called" assertion fails either way. That makes it easy to dismiss the real bug as a mock artifact.

## Root Cause

A `disabled` `Pressable` refuses the touch responder (`onStartShouldSetResponder` returns false). The responder system then offers the touch to the next ancestor that wants it, which is the row. An enabled child claims the responder, so the parent never sees the touch. In other words, `disabled` means "not mine", not "swallow it".

## Solution

Keep the inner button enabled. Express "disabled" through accessibility and ignore the tap in the handler:

```tsx
<Pressable
  onPress={() => { if (!enabled) return; onStep(); }}
  accessibilityState={{ disabled: !enabled }}
  style={{ opacity: enabled ? 1 : 0.4 }}
/>
```

The test asserts `aria-disabled` / `accessibilityState.disabled` and that the step handler did not fire. It does **not** assert on the parent's handler, because the mock cannot model the responder system.

## Prevention

For any `Pressable` nested in another pressable surface (row, card), flag `disabled={…}` on the inner one. Demand the enabled-plus-`accessibilityState` shape, and check on a simulator or device that the disabled tap does nothing.

## Related Files

- `client/screens/meal-plan/GroceryListScreen.tsx` (`AmountStepButton`)
- `client/screens/meal-plan/__tests__/GroceryListScreen.amount.test.tsx`

## See Also

- `docs/solutions/logic-errors/toast-action-button-unreachable-by-screen-reader-2026-07-13.md`: the same row also hides inner buttons from screen readers, which is why it exposes `accessibilityActions`.
