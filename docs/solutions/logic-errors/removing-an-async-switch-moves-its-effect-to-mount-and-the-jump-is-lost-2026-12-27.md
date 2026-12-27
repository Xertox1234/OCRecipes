---
title: "Turning an async setting into a constant moves its effect to mount, where a navigation jump is lost"
track: bug
category: logic-errors
module: client
tags: [react-native, hooks, navigation, feature-flag]
applies_to: ["client/navigation/**/*.tsx", "client/components/ScanFAB.tsx"]
symptoms: ["After a feature switch is removed the app starts on the old first tab", "A floating button of one tab shows over another at launch", "The effect that jumps to the start tab runs and nothing happens"]
created: 2026-12-27
severity: medium
---

# Turning an async setting into a constant moves its effect to mount, where a navigation jump is lost

## Problem

The new Coach was behind a setting read from storage. An effect jumped to the Coach tab once the setting turned out to be on. When the setting was removed and its value became the constant `true`, the app started on Home again, with the scan button over the wrong screen.

## Symptoms

- See the frontmatter.

## Root Cause

The effect used to run after storage answered, well after the navigator was ready. With a constant it runs during the first mount, and a `dispatch` to a navigator that has not reported its state yet is dropped. The code did not change; when it ran did.

The scan button is a **sibling** of the tab navigator, so `useNavigationState` there reads the root's state. The tabs' state is nested in it and is **missing at launch**. "Missing" was read as "on the first tab, so show the button".

## Solution

- State the start tab instead of jumping to it: `initialRouteName="CoachTab"`. Delete the effect.
- Beside a navigator, treat missing nested state as the app's real start:

```ts
const tabs = state.routes[state.index].state;
if (!tabs) return false; // the app opens on the Coach, so not Home
```

## Prevention

- When a switch goes, look at every effect that depended on it and ask when it runs now. Replace "correct it after mount" by a right initial value.
- Test the first render with the real navigator and no saved state.

## Related Files

- `client/navigation/MainTabNavigator.tsx`, `client/navigation/SheetTabNavigator.tsx`
- `client/components/ScanFAB.tsx`

## See Also

- [Before deleting a replaced screen, compare what each one does](../best-practices/before-deleting-a-replaced-screen-compare-what-each-one-does-2026-12-27.md)
