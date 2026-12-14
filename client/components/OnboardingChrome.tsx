import React from "react";
import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { useTheme } from "@/hooks/useTheme";
import { withOpacity } from "@/constants/theme";

/** How far the fade above an onboarding footer reaches into the list. */
export const ONBOARDING_FOOTER_FADE_HEIGHT = 32;

/**
 * The fill behind a selected option row. The label on it stays `text`, so
 * the tint may run stronger than a link-text tint; on dark the light-mode
 * 0.08 left a selected row all but identical to its neighbours.
 */
export function onboardingSelectedFill(link: string, isDark: boolean): string {
  return withOpacity(link, isDark ? 0.16 : 0.08);
}

/**
 * A fade laid over the bottom of a step's scrolling list, just above its
 * footer, so a list that runs on shows it scrolls instead of being cut off
 * at the buttons. Put it first inside the footer; it sits above it.
 */
export function OnboardingFooterFade() {
  const { theme } = useTheme();
  return (
    <LinearGradient
      testID="onboarding-footer-fade"
      pointerEvents="none"
      colors={[withOpacity(theme.backgroundRoot, 0), theme.backgroundRoot]}
      style={styles.fade}
    />
  );
}

const styles = StyleSheet.create({
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -ONBOARDING_FOOTER_FADE_HEIGHT,
    height: ONBOARDING_FOOTER_FADE_HEIGHT,
  },
});
