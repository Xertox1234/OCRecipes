import { Platform } from "react-native";

import type { AppTheme } from "@/constants/accents";
import { withOpacity } from "@/constants/theme";

/**
 * Colours for the platform switch, spread onto `<Switch>`.
 *
 * iOS keeps the knob inside a solid track. Android's knob is wider than its
 * track and lies partly on the card, so there the knob carries the colour and
 * the track is a pale version of it.
 */
export function switchColors(
  theme: Pick<AppTheme, "control" | "controlOff" | "onControl">,
  on: boolean,
  os: string = Platform.OS,
) {
  if (os === "android") {
    return {
      trackColor: {
        false: withOpacity(theme.controlOff, 0.4),
        true: withOpacity(theme.control, 0.4),
      },
      thumbColor: on ? theme.control : theme.controlOff,
    };
  }
  return {
    trackColor: { false: theme.controlOff, true: theme.control },
    thumbColor: theme.onControl,
    // iOS draws the off track from this once `thumbColor` is set.
    ios_backgroundColor: theme.controlOff,
  };
}
