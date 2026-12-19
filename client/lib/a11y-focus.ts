/**
 * Move VoiceOver or TalkBack to a view that has just appeared (a menu, an
 * opened card), or back to the control that opened it.
 * `AccessibilityInfo.setAccessibilityFocus` is deprecated since React Native
 * 0.85; this is its replacement. Audit 2026-12-19, M16 and M17.
 */
import type { RefObject } from "react";
import { AccessibilityInfo, type ViewInstance } from "react-native";

export function focusForScreenReader(
  ref: RefObject<ViewInstance | null>,
): void {
  const node = ref.current;
  if (!node) return;
  // Optional call: react-native-web (tests, the web build) has no such event.
  AccessibilityInfo.sendAccessibilityEvent?.(node, "focus");
}
