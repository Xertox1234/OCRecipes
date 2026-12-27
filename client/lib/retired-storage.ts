import AsyncStorage from "@react-native-async-storage/async-storage";

/** Saved settings the app no longer reads. */
const RETIRED_KEYS = [
  // The switch between the old Coach and the new one (gone 2026-12-26).
  "@ocrecipes/coach_v2_enabled",
];

/** Clears them from this phone at start-up. Never throws. */
export async function removeRetiredKeys(): Promise<void> {
  for (const key of RETIRED_KEYS) {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // Tried again at the next start.
    }
  }
}
