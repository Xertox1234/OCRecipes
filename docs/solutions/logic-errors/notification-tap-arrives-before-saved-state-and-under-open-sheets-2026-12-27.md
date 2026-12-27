---
title: "A notification tap can arrive before the saved state is read, and what it opens can sit behind an open sheet"
track: bug
category: logic-errors
module: client
tags: [react-native, hooks, client-state, accessibility, notifications, navigation]
applies_to: ["client/screens/CoachHomeScreen.tsx", "client/hooks/useCoachHomeSheets.ts", "client/navigation/linking.ts"]
symptoms: ["Tapping a notification opens the app on the right screen but not on the thing it was about, only when the app was closed", "The tapped item opens behind a sheet and cannot be seen", "A sheet opens again by itself over the item a moment later"]
created: 2026-12-27
severity: medium
---

# A notification tap can arrive before the saved state is read, and what it opens can sit behind an open sheet

## Problem

Tapping a cooking timer's ring should show the step being cooked. Three cases are easy to miss. Review found the last two in our code, and a test for the first that did not cover it:

1. The app was closed: the recipe was still only on disk when the tap was handled.
2. A sheet (Search, Today, the week) was open: gorhom sheets are drawn above every screen, so the step opened behind it.
3. The user had left the week to pick a meal: coming back to the chat opens the week again, over the step.

## Symptoms

- See the frontmatter.

## Root Cause

The tap was treated as navigation only. Navigation cannot wait for storage, and it does not know about sheets or about an errand that will reopen one.

## Solution

`CoachHomeScreen.tsx`, on the ring's route param:

```ts
sheets.closeAny(); // also drops the pending "open the week again"
void initChatCook(userId).then(() => {
  if (getChatCook()) setCookStepOpen(true);
  else showChat(); // finished or cleared meanwhile
});
```

- Await the same init the screen uses, then decide. Give the "it is gone" case an answer.
- The closing function clears the open sheet, the place the focus would return to, **and** any stored intention to reopen.
- Read the route param once and clear it with `setParams`, or coming back later repeats it.

## Prevention

- A cold-start test must leave the state **only on disk** (write AsyncStorage, clear the store in memory). Starting it in the store first passes with the bug in place.
- For anything that comes to the front by itself, list what can be above it and what is waiting to come back.

## Related Files

- `client/screens/CoachHomeScreen.tsx` — `onWanted`
- `client/hooks/useCoachHomeSheets.ts` — `closeAny`
- `client/screens/__tests__/CoachHomeScreen.test.tsx` — "opened from a timer that rang"

## See Also

- [Match scheduled notifications to app state](../design-patterns/match-scheduled-notifications-to-app-state-2026-12-27.md)
- [A gorhom sheet dismissed before it mounts](gorhom-sheet-dismissed-before-it-mounts-never-reports-closing-2026-12-26.md)
