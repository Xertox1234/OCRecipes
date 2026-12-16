import { useCallback, useRef } from "react";
import * as Haptics from "expo-haptics";

import { useHaptics } from "@/hooks/useHaptics";
import {
  KIT_HAPTIC_MAP,
  detentGate,
  type KitHaptic,
} from "@/constants/kit-motion";

const IMPACT = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
} as const;

const NOTIFICATION = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
} as const;

/**
 * Fires a kit haptic by name. Goes through `useHaptics`, so Android's system
 * haptics toggle and the app's Reduce Motion rule still apply. Detents are
 * thinned to one per 40 ms. Call from the JS thread (`scheduleOnRN` from a
 * gesture worklet).
 */
export function useKitHaptics(): (name: KitHaptic) => void {
  const { impact, notification, selection } = useHaptics();
  const gate = useRef<((nowMs: number) => boolean) | null>(null);

  return useCallback(
    (name: KitHaptic) => {
      const feedback = KIT_HAPTIC_MAP[name];
      switch (feedback.kind) {
        case "selection":
          gate.current ??= detentGate(40);
          if (gate.current(Date.now())) selection();
          return;
        case "impact":
          impact(IMPACT[feedback.style]);
          return;
        case "notification":
          notification(NOTIFICATION[feedback.type]);
          return;
      }
    },
    [impact, notification, selection],
  );
}
