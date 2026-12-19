import * as Updates from "expo-updates";

/**
 * True in a development build and in a preview build (EAS channel
 * "preview"), false in a store build. Lets Will try features that are not
 * ready for everyone on his own phones without a development build.
 *
 * `Updates.channel` is null in Expo Go and development builds, so `__DEV__`
 * covers those.
 */
export function isInternalBuild(
  dev: boolean = __DEV__,
  channel: string | null = Updates.channel,
): boolean {
  return dev || channel === "preview";
}
