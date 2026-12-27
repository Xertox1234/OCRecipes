import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import * as Notifications from "expo-notifications";
import { syncCookTimerRings } from "@/lib/cook-timer-rings";
import {
  isPushRegistered,
  registerPushToken,
} from "@/lib/push-token-registration";

/** "unknown" until the phone answers, or when its answer can't be read. */
export type NotificationPermissionState = "unknown" | "on" | "off";

/**
 * Whether this phone lets the app show notifications, and a way to turn them
 * on. Otherwise only sign-in and saving a dated note ask, so a user who stays
 * signed in, or once said no, had no clear way back.
 */
export function useNotificationPermission(): {
  state: NotificationPermissionState;
  /** While "off": whether the phone would still show its question. */
  canAsk: boolean;
  /**
   * Asks, or opens the phone's settings once it may not ask again. Resolves
   * true only when notifications are on by the time it returns.
   */
  turnOn: () => Promise<boolean>;
} {
  const [state, setState] = useState<NotificationPermissionState>("unknown");
  const [canAsk, setCanAsk] = useState(false);
  const stateRef = useRef<NotificationPermissionState>("unknown");

  const settle = useCallback((granted: boolean) => {
    // Launch registers a phone that is already allowed. This covers one allowed
    // since: here, in the phone's settings, or when a dated note asked.
    if (granted && stateRef.current !== "on" && !isPushRegistered()) {
      void registerPushToken({ prompt: false });
    }
    // A cooking timer may be running already.
    if (granted && stateRef.current !== "on") void syncCookTimerRings();
    stateRef.current = granted ? "on" : "off";
    setState(stateRef.current);
  }, []);

  useEffect(() => {
    const read = () => {
      Notifications.getPermissionsAsync()
        .then(({ status, canAskAgain }) => {
          setCanAsk(canAskAgain !== false);
          settle(status === "granted");
        })
        .catch(() => {});
    };
    read();
    // The user may come back from the phone's settings having changed it.
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") read();
    });
    return () => sub.remove();
  }, [settle]);

  const turnOn = useCallback(async () => {
    try {
      let permission = await Notifications.getPermissionsAsync();
      if (permission.status !== "granted") {
        if (permission.canAskAgain === false) {
          await Linking.openSettings();
          return false;
        }
        permission = await Notifications.requestPermissionsAsync();
      }
      const granted = permission.status === "granted";
      settle(granted);
      return granted;
    } catch {
      return false;
    }
  }, [settle]);

  return { state, canAsk, turnOn };
}
