import { NativeModules } from "react-native";

/**
 * True when this binary has the native halves of react-native-webrtc
 * (`WebRTCModule`) and react-native-incall-manager (`InCallManager`).
 *
 * Check this BEFORE `require`-ing either package. A build made before they
 * were added (store build 21, Nov 19) has neither, and requiring
 * react-native-webrtc there runs `new NativeEventEmitter(null)` at module
 * load. In a release build Metro reports an error thrown while a module loads
 * as fatal, so a `try/catch` around the `require` does not save the app
 * (Sentry OCRECIPES-MOBILE-E, Dec 19).
 */
export function hasNativeVoiceModules(
  modules: Record<string, unknown> = NativeModules,
): boolean {
  return modules.WebRTCModule != null && modules.InCallManager != null;
}
