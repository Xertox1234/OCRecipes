import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Set while the Coach's camera is open on Android, holding when it opened.
 * Android can destroy the app while the camera is in front; the photo then
 * arrives only through `getPendingResultAsync` after the restart, and the
 * mark says the pending result is the Coach's (other screens use the camera
 * too). Coach chat audit 2026-11-24, L28. Written and read by
 * coach-photo-picker.ts.
 */
export const COACH_CAMERA_OPEN_KEY = "@ocrecipes/coach_camera_open";

/**
 * Sign-out sweep (clearDurableLocalState): after an Android process kill the
 * mark would offer the next account the previous user's pending photo.
 * Never throws; `false` means the removal failed. Kept apart from
 * coach-photo-picker.ts so the auth teardown does not load expo-image-picker.
 */
export async function clearCoachCameraMark(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(COACH_CAMERA_OPEN_KEY);
    return true;
  } catch {
    return false;
  }
}
