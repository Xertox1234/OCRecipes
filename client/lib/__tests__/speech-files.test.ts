import { Alert, type AlertButton } from "react-native";

import { offerSpeechFiles } from "../speech-files";

const { download } = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock("expo-speech-recognition", () => ({
  ExpoSpeechRecognitionModule: { androidTriggerOfflineModelDownload: download },
}));

const toast = { info: vi.fn(), success: vi.fn(), error: vi.fn() };
const press = async (label: string) => {
  const alert = vi.spyOn(Alert, "alert");
  offerSpeechFiles(toast);
  const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
  buttons.find((b) => b.text === label)?.onPress?.();
  await vi.waitFor(() => undefined);
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe("offerSpeechFiles", () => {
  it("downloads nothing until the user says so", async () => {
    await press("Not now");
    expect(download).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it.each([
    ["download_success", "success", "Ready. Tap the mic to listen."],
    [
      "download_scheduled",
      "info",
      "Your phone will download them soon. Try the mic again later.",
    ],
  ] as const)("says what came of it: %s", async (status, kind, text) => {
    download.mockResolvedValue({ status });
    await press("Download");
    expect(download).toHaveBeenCalledExactlyOnceWith({ locale: "en-US" });
    await vi.waitFor(() =>
      expect(toast[kind]).toHaveBeenCalledExactlyOnceWith(text),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("leaves it to Android 13's own window", async () => {
    download.mockResolvedValue({ status: "opened_dialog" });
    await press("Download");
    await download.mock.results[0].value;
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  // Seen on Android 16: "Cancel" in Android's own window ends as a failure.
  it("does not call a cancelled download an error", async () => {
    download.mockRejectedValue(new Error("error_5"));
    await press("Download");
    await vi.waitFor(() =>
      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        "No speech files yet. You can hold the mic and say “next”.",
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });
});
