import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * The `coachV2` switch: a per-device preference that turns on the new Coach
 * home (Phase 2 spec, docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md).
 * Off by default; with it off nothing about today's app changes.
 */
export const COACH_V2_STORAGE_KEY = "@ocrecipes/coach_v2_enabled";

export async function isCoachV2Enabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(COACH_V2_STORAGE_KEY)) === "true";
  } catch {
    return false;
  }
}

/** Saves the switch. Never throws; `false` means the write failed. */
export async function setCoachV2Enabled(on: boolean): Promise<boolean> {
  try {
    await AsyncStorage.setItem(COACH_V2_STORAGE_KEY, on ? "true" : "false");
    return true;
  } catch {
    return false;
  }
}

export interface MainTabsLayout {
  /** Open the app on the Coach instead of Home. */
  startOnCoach: boolean;
  /** Never draw the bottom tab bar; areas open from the side menu. */
  tabBarHidden: boolean;
  /** The Coach sheet can't be dragged or backed closed: it is the home. */
  sheetLocked: boolean;
}

export function mainTabsLayout(coachV2: boolean): MainTabsLayout {
  return { startOnCoach: coachV2, tabBarHidden: coachV2, sheetLocked: coachV2 };
}
