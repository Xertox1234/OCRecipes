---
title: "Match the phone's scheduled notifications to the app's state, instead of adding and removing them at each event"
track: knowledge
category: design-patterns
module: client
tags: [client-state, react-native, notifications, expo-notifications]
applies_to: ["client/lib/cook-timer-rings.ts", "client/lib/notifications.ts", "client/hooks/useNotificationPermission.ts", "client/hooks/useNotebookNotifications.ts", "client/hooks/useHealthConsent.ts"]
created: 2026-12-27
---

# Match the phone's scheduled notifications to the app's state, instead of adding and removing them at each event

## When this applies

A local notification stands for something in the app that can change: a running timer, a reminder. The phone keeps its own list, and that list survives a killed app.

## Why

The first version of the cooking rings set a notification on start and removed it on stop. Review found four ways the two lists part:

- Withdrawing health consent cancels **every** scheduled notification, the timer's too.
- Permission granted after the timer started: nothing was set, and nothing set it later.
- The app was killed between the change and the cancel: an old ring stayed.
- One notification the phone refused stopped the ones after it.

Each needs its own patch if code reacts to events. One function that compares the two lists covers all of them.

## Examples

`client/lib/cook-timer-rings.ts`:

- **Identifier from content.** `cook-timer:<recipe>:<timer>:<endsAt>`. A changed end is another identifier, so comparing identifiers is enough. The prefix marks ours; other notifications are left alone.
- **Compare, then act.** Read the phone's list, read the state *after* that wait, cancel what is extra, set what is missing.
- **One pass at a time**, with a `stale` flag that runs another pass if something changed meanwhile.
- **Each cancel and schedule has its own catch.**
- **Call it at every point where the lists can part**: a state change, permission granted, after a cancel-all, on opening and on coming back.
- **Do not run it before the saved state is loaded.** An empty state then looks like "no timers" and would cancel good rings.
- One that has ended but was not called out yet stays: Android can be late.

A new caller of `cancelAllScheduledNotificationsAsync()` must call the match afterwards, or cancel only its own.

## Related Files

- `client/lib/cook-timer-rings.ts`, `client/lib/__tests__/cook-timer-rings.test.ts`
- `client/hooks/useHealthConsent.ts` — the cancel-all, followed by a match

## See Also

- [Device-level state outlives sign-out](../logic-errors/device-level-state-outlives-sign-out-push-token-and-scheduled-notifications-2026-10-11.md)
- [Notification ids in a ref are lost on remount](../logic-errors/useref-scheduled-notification-ids-fragile-2026-05-13.md)
- [A ring tapped on a cold start](../logic-errors/notification-tap-arrives-before-saved-state-and-under-open-sheets-2026-12-27.md)
