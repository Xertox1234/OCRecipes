---
title: "A push token listener that fetches the token wakes itself up again and never stops"
track: bug
category: logic-errors
module: client
severity: high
tags: [react-native, hooks, client-state, expo-notifications]
symptoms: ["POST /api/push-tokens repeats for as long as the user is signed in", "The listener test passes because its mock of the token fetch never fires the listener"]
applies_to: ["client/lib/push-token-registration.ts", "client/lib/notifications.ts", "client/hooks/useAuth.ts"]
created: 2026-12-27
---

# A push token listener that fetches the token wakes itself up again and never stops

## Problem

`addPushTokenListener` was added so that a token the platform changes reaches the server. The listener called `registerPushToken()`, which called `getExpoPushTokenAsync()`. That fetch fires the same listener, so each registration started the next one. The confirmation review of PR #2594 caught it before the merge.

## Symptoms

- Token fetches and `POST /api/push-tokens` repeat without end while the user is signed in.
- Unit tests stay green: a mocked fetch returns a token and tells no listener.

## Root Cause

`getExpoPushTokenAsync()` gets the phone's own token through `getDevicePushTokenAsync()` unless it is given one. On both platforms the native module sends `onDevicePushToken` for every token it gets, not only for a changed one. The JSDoc of `PushTokenListener` in expo-notifications warns about it: calling `getDevicePushTokenAsync` inside the listener "may lead to an infinite loop". `getExpoPushTokenAsync` reaches that call one step down, so the warning is easy to miss.

## Solution

Use the token the listener is given, so nothing is fetched:

```ts
Notifications.addPushTokenListener((devicePushToken) => {
  void registerPushToken({ prompt: false, devicePushToken });
});

// in registerPushToken
await Notifications.getExpoPushTokenAsync({
  projectId: PROJECT_ID,
  ...(options.devicePushToken && { devicePushToken: options.devicePushToken }),
});
```

## Prevention

- A change listener works from the value in its argument. If it has to call a getter, first read whether that getter, or anything it calls, fires the listener.
- In the test, make the mock behave like the phone: a fetch without `devicePushToken` calls the listener again. Cap the number of fetches so a loop fails the test and does not hang it.

## Related Files

- `client/lib/push-token-registration.ts`
- `client/lib/__tests__/push-token-registration.test.ts`

## See Also

- [A push token belongs to the app install, so sign-out must clear it](device-level-state-outlives-sign-out-push-token-and-scheduled-notifications-2026-10-11.md)
