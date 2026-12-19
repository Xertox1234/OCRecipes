import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Hidden unlock for the Kit gallery on store builds: tap the version block at
 * the bottom of Settings seven times in a row to turn it on for this device,
 * and seven more to turn it off. Dev and preview builds show it anyway
 * (`isInternalBuild`).
 */
export const KIT_GALLERY_UNLOCK_KEY = "@ocrecipes/kit_gallery_unlocked";

/** Taps in a row that flip the unlock. */
export const KIT_UNLOCK_TAPS = 7;
/** A longer pause between two taps starts the count over. */
export const KIT_UNLOCK_GAP_MS = 1_500;

export interface UnlockTapState {
  count: number;
  lastAt: number;
}

export const INITIAL_TAP_STATE: UnlockTapState = { count: 0, lastAt: 0 };

/**
 * Counts one tap at `now`. `fired` is true on the tap that completes a run of
 * {@link KIT_UNLOCK_TAPS}; the count then starts over.
 */
export function countUnlockTap(
  state: UnlockTapState,
  now: number,
): { state: UnlockTapState; fired: boolean } {
  const inRun = state.count > 0 && now - state.lastAt <= KIT_UNLOCK_GAP_MS;
  const count = inRun ? state.count + 1 : 1;
  if (count >= KIT_UNLOCK_TAPS) {
    return { state: INITIAL_TAP_STATE, fired: true };
  }
  return { state: { count, lastAt: now }, fired: false };
}

export async function isKitGalleryUnlocked(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KIT_GALLERY_UNLOCK_KEY)) === "true";
  } catch {
    return false;
  }
}

/** Saves the unlock. Never throws; `false` means the write failed. */
export async function setKitGalleryUnlocked(on: boolean): Promise<boolean> {
  try {
    await AsyncStorage.setItem(KIT_GALLERY_UNLOCK_KEY, on ? "true" : "false");
    return true;
  } catch {
    return false;
  }
}
