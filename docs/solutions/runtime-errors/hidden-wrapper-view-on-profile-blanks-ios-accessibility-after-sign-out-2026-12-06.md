---
title: "A hidden wrapper View on the screen you sign out from left a later iOS screen with no accessibility elements"
track: bug
category: runtime-errors
tags: [accessibility, react-native, testing]
module: client
applies_to: ["client/components/profile/**/*.tsx", "client/screens/ProfileScreen.tsx", "e2e/flows/**/*.yaml"]
symptoms: ["iOS only: a screen is drawn (the screenshot shows its buttons) but Maestro finds none of its elements, and the driver log says the hierarchy snapshot succeeded", "It happens only when the same app process signed out and signed in again before opening the screen; a fresh launch passes", "The per-flow E2E re-run passes, because it starts signed out"]
created: 2026-12-06
severity: high
---

# A hidden wrapper View on the screen you sign out from left a later iOS screen with no accessibility elements

## Problem

PR 2202 stopped the Profile "Plan for my family" row from being read twice by wrapping its
visible label in a `View` with `accessibilityElementsHidden` and
`importantForAccessibility="no-hide-descendants"`. From that commit on, on iOS, this sequence
left the receipt camera-permission screen with no accessibility elements:

1. the app starts with a stored session,
2. the user signs out from Profile,
3. signs in again in the same app process,
4. opens the receipt scan screen.

The screen is drawn normally. The test driver, and very likely VoiceOver (not checked on a
device), get nothing under the screen's root view.

## Symptoms

- iOS E2E: `Grant camera permission` not found, then `"Pick from gallery" is visible` fails,
  while the failure screenshot shows the permission screen.
- Only the suite's first attempt fails. The per-flow re-run starts signed out and passes.
- Not reproduced on a local simulator with the same steps.

## Root Cause

Proven by a CI bisect (full suite, first attempt only): the parent of PR 2202 passes, PR 2202
fails, and the first failing tree with only that wrapper's two props removed gets past the
step. PR #2266 has the table.

**Not known:** the mechanism inside React Native / iOS. `RCTViewComponentView` applies
`accessibilityElementsHidden` by comparing against the props the view last had and keeps those
props through `prepareForRecycle`, so view reuse reads as correct. The same wrapper pattern on
`CoachRemindersScreen` and `WeeklyReportsScreen` did not trigger it; neither is mounted at
sign-out. They are not proven safe.

## Solution

On the Profile row the label leaves the screen-reader order on the text itself, with no hidden
wrapper:

```tsx
<View style={styles.rowLeft}>
  <Feather name="users" size={20} color={theme.textSecondary} accessible={false} />
  <ThemedText
    style={styles.label}
    accessible={false}
    importantForAccessibility="no"
  >
    Plan for my family
  </ThemedText>
</View>
```

`accessible={false}` removes an iOS `Text` from the order (`RCTParagraphComponentView` returns
no elements for it). `importantForAccessibility="no"` is enough on Android because the text is
a leaf.

## Prevention

- On a screen that is mounted when the user signs out (Profile and what it renders), hide a
  decorative label on the leaf, not with an `accessibilityElementsHidden` wrapper `View`.
- `e2e/flows/plan/receipt-upload.yaml` signs out and in again with no app restart before the
  receipt screen. Keep it that way: it is the only check that catches a return.
- Reading an E2E result for this defect: only the first attempt counts, and only if its step
  list shows the Profile sign-out ran. A first attempt that started signed out, or a re-run,
  passes on a broken build. The job's own status says nothing (the re-run turns it green).
- When a flow fails only on its first attempt and passes on re-run, compare what state each
  attempt starts from before calling it flaky.

## Related Files

- `client/components/profile/InlineSettings.tsx`
- `client/components/profile/__tests__/InlineSettings.test.tsx`
- `e2e/flows/plan/receipt-upload.yaml`
- `scripts/ci/e2e-with-flow-retry.sh`
