import { Alert } from "react-native";
import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";

import { setOnDeviceFailed } from "@/lib/speech-session";

type Say = (text: string) => void;

/**
 * Android can recognise English by itself, but only once its speech files are
 * on the phone, and nothing fetches them unasked.
 */
export function offerSpeechFiles(toast: { info: Say; success: Say }): void {
  // Holding the mic works meanwhile.
  setOnDeviceFailed(true);
  const download = () => {
    ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({
      locale: "en-US",
    })
      .then(({ status }) => {
        // Android 13 shows its own window and says no more.
        if (status === "download_success") {
          setOnDeviceFailed(false);
          toast.success("Ready. Tap the mic to listen.");
        } else if (status === "download_scheduled") {
          toast.info(
            "Your phone will download them soon. Try the mic again later.",
          );
        }
      })
      // Also how a "Cancel" in Android's own window ends: no error to them.
      .catch(() =>
        toast.info("No speech files yet. You can hold the mic and say “next”."),
      );
  };
  Alert.alert(
    "Get English speech files?",
    "Your phone needs them to hear “next” and “repeat” by itself, without sending what it hears to anyone. They come from Google or your phone's maker.",
    [
      { text: "Not now", style: "cancel" },
      { text: "Download", onPress: download },
    ],
  );
}
