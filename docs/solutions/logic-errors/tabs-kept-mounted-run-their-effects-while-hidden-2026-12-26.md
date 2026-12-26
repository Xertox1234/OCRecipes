---
title: "A tab navigator that keeps its tabs mounted runs their day-change and refetch effects while they are hidden"
track: bug
category: logic-errors
module: client
severity: medium
tags: [react-native, hooks, client-state, react-navigation, tanstack-query]
symptoms: ["A request fires for a tab that is not on screen", "Returning to a tab does not refetch although staleTime is 0"]
applies_to: ["client/hooks/**/*.ts", "client/navigation/SheetTabNavigator.tsx", "client/screens/**/*.tsx"]
created: 2026-12-26
---

# A tab navigator that keeps its tabs mounted runs their day-change and refetch effects while they are hidden
## Problem

`useMainCoachConversation` asks the server again when the local day changes, and that request can start paid AI notes about past days. `SheetTabNavigator` hides a loaded tab with `display: none` and keeps it mounted. The new-day request therefore fired while the person was on another tab, although the privacy page says the notes are written "when you open the Coach". All four reviewers of the change found it. The tests had not.

## Symptoms

- A request that belongs to one screen is sent while another tab is showing.
- `staleTime: 0` does not refetch when the person comes back to the tab, because the screen never unmounted.

## Root Cause

Mounted is not the same as visible. Effects, timers, foreground listeners and query observers in a hidden tab all keep running, and nothing mounts on return.

## Solution

Gate on focus, and leave the "asked on" mark alone while unfocused so the request goes out on return:

```ts
const today = useLocalToday();
const isCoachShown = useIsFocused();
useEffect(() => {
  if (!isCoachShown || askedOn.current === today) return;
  askedOn.current = today;
  void refetch();
}, [isCoachShown, today, refetch]);
```

For a plain refetch on return, use `useRefreshOnFocus`.

## Prevention

- Any effect in a tab screen that is triggered by time, foreground or a push needs `useIsFocused()`, above all one that sends or costs something.
- Test three steps: hidden while the trigger fires (no request), shown again (one request), shown twice on one day (still one).
- A sentence on the privacy page is a specification. Check the code against its exact words.

## Related Files

- `client/hooks/useCoachTimeline.ts`
- `client/navigation/SheetTabNavigator.tsx`
