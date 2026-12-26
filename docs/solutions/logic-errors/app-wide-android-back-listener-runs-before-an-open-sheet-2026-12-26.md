---
title: "An app-wide Android Back listener can be newer than an open sheet's, so it acts first and leaves the sheet on screen"
track: bug
category: logic-errors
module: client
severity: medium
tags: [react-native, accessibility, android, backhandler, bottom-sheet]
symptoms: ["Android Back leaves the app or switches area while a sheet stays open", "Depends on mount order"]
applies_to: ["client/navigation/**/*.tsx", "client/hooks/useSheetBackHandler.ts", "client/components/coach/**/*.tsx"]
created: 2026-12-26
---

# An app-wide Android Back listener can be newer than an open sheet's, so it acts first and leaves the sheet on screen
## Problem

With the tab bar hidden, `SheetTabNavigator` handles Android Back itself: on the chat it leaves the app, on another area it returns to the Coach. With a sheet open, Back did that instead of closing the sheet.

## Symptoms

- Back leaves the app or changes area while a sheet is open.
- It depends on what was mounted last, so it can look fine in one order and fail from a fresh start.

## Root Cause

`BackHandler` asks listeners newest first, and the first one that returns `true` ends it. A sheet registers when its host mounts. The navigator's effect registers again whenever its dependencies change, which makes it the newest listener. A parent whose effect re-registers beats a child panel that is already open for the same reason.

## Solution

Don't rely on the order. Let every sheet publish whether the next Back is its own, and have the app-wide listener ask before it acts:

```ts
// client/hooks/useSheetBackHandler.ts
export function isSheetTakingBack(): boolean {
  return [...backClaims].some((claims) => claims());
}

// client/navigation/SheetTabNavigator.tsx
if (!navigation.isFocused()) return false; // a root modal owns Back
if (isSheetTakingBack()) return false;
```

## Prevention

- Any `hardwareBackPress` listener that acts for the whole app checks `isSheetTakingBack()` and its own focus first.
- Any other panel that Back should close needs a signal of the same kind (`isCookStepOpen()` is one).
- Test Back from a fresh start as well as after moving between areas.

## Related Files

- `client/hooks/useSheetBackHandler.ts`
- `client/navigation/SheetTabNavigator.tsx`
