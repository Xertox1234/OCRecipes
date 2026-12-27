---
title: "An Android notification channel keeps its first settings, belongs on the trigger, and gets alarm sound on Android 16 only with the alarm category"
track: bug
category: logic-errors
module: client
tags: [client-state, react-native, android, notifications, expo-notifications]
applies_to: ["client/lib/notifications.ts", "client/lib/cook-timer-rings.ts", "client/hooks/useNotebookNotifications.ts"]
symptoms: ["A changed vibration or sound setting has no effect on a phone that already ran the app", "A local notification uses the default channel although a channelId is given", "On Android 16 an alarm-usage channel plays as an ordinary notification", "A one-minute timer rings about half a minute late"]
created: 2026-12-27
severity: medium
---

# An Android notification channel keeps its first settings, belongs on the trigger, and gets alarm sound on Android 16 only with the alarm category

## Problem

The cooking timer's ring was correct in the unit tests and wrong on an Android 16 emulator: no vibration, ordinary sound, 37 seconds late for a one-minute timer. A Coach reminder had been on the wrong channel for longer.

## Symptoms

- See the frontmatter. None of these throws or logs.

## Root Cause

Four separate rules of the platform or the library:

1. **A channel is permanent.** For a channel id that exists, Android ignores later changes to sound and vibration, and never raises importance. (An app can still lower importance, as long as the user has not changed the channel, and update the name and description.)
2. **Vibration is off unless asked for.** The channel needed `enableVibrate: true`; HIGH importance does not turn it on.
3. **`channelId` is read from the `trigger`.** In `content` it is ignored without a warning.
4. **Alarm usage is not enough on Android 16.** Android plays `USAGE_ALARM` as an ordinary notification unless the notification's category is alarm. expo-notifications 58 cannot set that (expo/expo#55844), so it needs our own native code.

The delay is a fifth: without the exact-alarm permission Android may deliver late. That permission needs a new build.

## Solution

```ts
await Notifications.setNotificationChannelAsync("cook-timers", {
  name: "Cooking timers",
  importance: AndroidImportance.HIGH,
  enableVibrate: true,
  audioAttributes: { usage: AndroidAudioUsage.ALARM },
});
await Notifications.scheduleNotificationAsync({
  content: { title, body, sound: true },
  trigger: { type: DATE, date: endsAt, channelId: "cook-timers" },
});
```

## Prevention

- Get a channel right before it ships. Changing it later needs a new channel id.
- To test a channel change, remove the app or its data first; otherwise the old channel is what you test.
- Judge by the phone: `adb shell dumpsys notification --noredact` shows the channel, usage and vibration in force, `adb shell dumpsys alarm` the scheduled moment and its window.
- Tell the user about a limit that is real ("With the phone locked, the ring can come late.") rather than leave it out.

## Related Files

- `client/lib/notifications.ts` — `setupNotificationChannel`
- `client/lib/cook-timer-rings.ts`

## See Also

- [Match scheduled notifications to app state](../design-patterns/match-scheduled-notifications-to-app-state-2026-12-27.md)
