/** Colours for the platform switch, spread onto `<Switch>`. No React or RN dependencies. */
import type { AppTheme } from "@/constants/accents";

export function switchColors(
  theme: Pick<AppTheme, "control" | "controlOff" | "onControl">,
) {
  return {
    trackColor: { false: theme.controlOff, true: theme.control },
    thumbColor: theme.onControl,
    // iOS draws the off track from this once `thumbColor` is set.
    ios_backgroundColor: theme.controlOff,
  };
}
