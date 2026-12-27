/**
 * Generic notification utilities.
 * Platform-agnostic helpers for permission management and channel setup.
 */
import * as Notifications from "expo-notifications";
import { AndroidAudioUsage, AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";

import {
  COOK_TIMER_CHANNEL,
  ringsWhileOpen,
  syncCookTimerRings,
} from "@/lib/cook-timer-rings";

/** Create the Android notification channels (no-op on iOS). Call once at app startup. */
export async function setupNotificationChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  // No `sound` key: a string value names a CUSTOM sound file bundled via the
  // expo-notifications config plugin — "default" is not one, so it logged a
  // console error on every Android launch (whose LogBox toast then covered
  // the login screen's bottom controls in dev builds). Omitting the key
  // selects the system default sound. Note: Android channels are immutable
  // after creation — edits here never retouch an already-provisioned
  // channel; shipping a real custom sound later needs a NEW channel id.
  await Notifications.setNotificationChannelAsync("coach-reminders", {
    name: "Coach Reminders",
    importance: AndroidImportance.DEFAULT,
  });
  // A phone keeps a channel as it was first made, so this is set for good.
  // Alarm use: at alarm volume, also with the ringer on silent. Android 16
  // grants it only to a notification of the alarm category, which
  // expo-notifications can't set (expo/expo#55844): there it is an ordinary
  // sound until our own build sets it.
  await Notifications.setNotificationChannelAsync(COOK_TIMER_CHANNEL, {
    name: "Cooking timers",
    importance: AndroidImportance.HIGH,
    enableVibrate: true,
    audioAttributes: { usage: AndroidAudioUsage.ALARM },
  });
}

/**
 * Keep notifications that arrive while the app is open hidden: no banner, no
 * list entry, no sound, no badge change (owner ruling, SDK 58 upgrade spec §9
 * ruling 2). The one exception is a cooking timer's ring while no chat is
 * loaded to say it (Coach v2 Phase 6 spec, "App open"). Set explicitly so a
 * library default can't change it. Tapping a
 * notification from the background is untouched — that goes through the
 * response listener in client/navigation/linking.ts. Call once at module
 * scope, before any notification can arrive.
 */
export function installForegroundNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: (notification) => {
      const show = ringsWhileOpen(notification.request.content.data);
      return Promise.resolve({
        shouldShowBanner: show,
        shouldShowList: show,
        shouldPlaySound: show,
        shouldSetBadge: false,
      });
    },
  });
}

/** Request notification permissions. Returns true if granted. */
export async function requestNotificationPermission(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === "granted") return true;
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== "granted") return false;
  // A cooking timer may be running already.
  void syncCookTimerRings();
  return true;
}
