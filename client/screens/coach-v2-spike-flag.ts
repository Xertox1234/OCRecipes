/**
 * Shows the Coach v2 phone test screen. On in development builds, and in a
 * production-mode bundle when Metro starts with EXPO_PUBLIC_COACH_V2_SPIKE=1
 * (`--no-dev --minify`), so the frame numbers are not skewed by dev mode.
 * Spike only; deleted with the screen.
 */
export const SHOW_COACH_V2_SPIKE =
  __DEV__ || process.env.EXPO_PUBLIC_COACH_V2_SPIKE === "1";
