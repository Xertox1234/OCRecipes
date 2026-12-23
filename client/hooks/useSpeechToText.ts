import { useState, useCallback, useRef, useEffect } from "react";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { setMicLive } from "@/lib/mic-live";
import { VOLUME_SILENT } from "@/lib/volume-scale";

// Set once an on-device session fails for a reason other than silence or our
// own cancel (on Android the English pack may not be downloaded; on iOS a
// missing model shows up as "not-allowed"). From then on, for the rest of the
// app session, dictation uses the phone's normal speech service.
let onDeviceFailed = false;

/** Ask for on-device recognition when the phone has it and it has not failed. */
function wantsOnDevice(): boolean {
  if (onDeviceFailed) return false;
  try {
    return ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
  } catch {
    return false;
  }
}

// The phone has one recogniser, and its events reach every mounted hook
// (Quick Log stays mounted behind other tabs, and sends a final result off to
// be parsed). Only the hook that started the session takes them.
interface Listener {
  /** Another hook takes the microphone. */
  lost: () => void;
}
let owner: Listener | null = null;

// The session the phone has open, until it says "end".
let session: { aborted: boolean } | null = null;
const waitingForEnd = new Set<() => void>();
/** The phone answers an abort well within this. */
const END_WAIT_MS = 500;

function sessionEnded(): void {
  session = null;
  waitingForEnd.forEach((done) => done());
  waitingForEnd.clear();
}

/** Once per session: each abort is answered with an "end" of its own. */
function abortSession(): void {
  if (!session || session.aborted) return;
  const aborted = session;
  aborted.aborted = true;
  // Nobody may be mounted to hear the end.
  setTimeout(() => {
    if (session === aborted) sessionEnded();
  }, END_WAIT_MS);
  ExpoSpeechRecognitionModule.abort();
}

/**
 * Closes the open session before another starts: iOS sends the old one's
 * "end" after the new one's "start", which would end the new one here while
 * the phone keeps recording.
 */
async function closeSession(): Promise<void> {
  while (session) {
    const ended = new Promise<void>((resolve) => waitingForEnd.add(resolve));
    abortSession();
    await ended;
  }
}

/** Nothing was heard, the microphone was refused, or recognition failed. */
export type SpeechErrorKind = "no-speech" | "not-allowed" | "failed";

export function useSpeechToText() {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [isFinal, setIsFinal] = useState(false);
  const [volume, setVolume] = useState(VOLUME_SILENT);
  const [error, setError] = useState<string | null>(null);
  // What kind of failure `error` is, for a caller that treats a silent
  // window differently from a real failure (the hands-free loop).
  const [errorKind, setErrorKind] = useState<SpeechErrorKind | null>(null);

  // Track whether we initiated listening to ignore stale events
  const activeRef = useRef(false);
  // True from the start() call until the session ends/errors — covers the
  // window before the async "start" event sets activeRef, so unmount cleanup
  // still aborts a recognizer that is spinning up.
  const startedRef = useRef(false);
  // Whether the running session asked for on-device recognition.
  const onDeviceRef = useRef(false);
  // The start() still wanted: a cancel or an unmount withdraws it while the
  // permission or the old session's end is awaited.
  const wantedRef = useRef<object | null>(null);

  const me = useRef<Listener>({ lost: () => {} });
  useEffect(() => {
    me.current.lost = () => {
      setMicLive(false);
      activeRef.current = false;
      startedRef.current = false;
      setIsListening(false);
      setVolume(VOLUME_SILENT);
    };
  }, []);

  useSpeechRecognitionEvent("start", () => {
    if (owner !== me.current) return;
    activeRef.current = true;
    setMicLive(true);
    setIsListening(true);
    setError(null);
    setErrorKind(null);
  });

  useSpeechRecognitionEvent("end", () => {
    sessionEnded();
    if (owner !== me.current) return;
    setMicLive(false);
    activeRef.current = false;
    startedRef.current = false;
    setIsListening(false);
    setVolume(VOLUME_SILENT);
  });

  useSpeechRecognitionEvent("result", (event) => {
    if (!activeRef.current) return;
    const text = event.results[0]?.transcript ?? "";
    setTranscript(text);
    setIsFinal(event.isFinal);
  });

  useSpeechRecognitionEvent("error", (event) => {
    if (owner !== me.current) return;
    setMicLive(false);
    activeRef.current = false;
    startedRef.current = false;
    setIsListening(false);
    setVolume(VOLUME_SILENT);

    const wasOnDevice = onDeviceRef.current;
    onDeviceRef.current = false;
    if (
      wasOnDevice &&
      event.error !== "aborted" &&
      event.error !== "no-speech" &&
      event.error !== "speech-timeout"
    ) {
      onDeviceFailed = true;
    }

    // Permission was granted just before start(), so an on-device
    // "not-allowed" is iOS saying the on-device model is missing: a retry
    // (now on the speech service) works, so say so rather than blame the mic.
    const kind =
      wasOnDevice && event.error === "not-allowed" ? "failed" : event.error;
    switch (kind) {
      case "aborted":
        // Our own abort() (cancelListening, unmount), not a failure.
        break;
      case "not-allowed":
        setError("Microphone or speech recognition permission not granted.");
        setErrorKind("not-allowed");
        break;
      case "no-speech":
      case "speech-timeout":
        setError("No speech detected. Please try again.");
        setErrorKind("no-speech");
        break;
      default:
        setError("Speech recognition failed. Please try again.");
        setErrorKind("failed");
        break;
    }
  });

  useSpeechRecognitionEvent("volumechange", (event) => {
    if (activeRef.current) {
      setVolume(event.value);
    }
  });

  const startListening = useCallback(async () => {
    const wanted = {};
    wantedRef.current = wanted;
    setTranscript("");
    setIsFinal(false);
    setError(null);
    setErrorKind(null);

    const permissions =
      await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (wantedRef.current !== wanted) return;
    if (!permissions.granted) {
      setError("Microphone or speech recognition permission not granted.");
      setErrorKind("not-allowed");
      return;
    }

    if (owner !== me.current) owner?.lost();
    await closeSession();
    if (wantedRef.current !== wanted) return;
    owner = me.current;
    session = { aborted: false };
    startedRef.current = true;
    onDeviceRef.current = wantsOnDevice();
    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      continuous: false,
      addsPunctuation: true,
      // Keeps the audio on the phone where it can (owner 2026-12-20);
      // Android's punctuation also only works on-device.
      requiresOnDeviceRecognition: onDeviceRef.current,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    });
  }, []);

  const stopListening = useCallback(() => {
    wantedRef.current = null;
    startedRef.current = false;
    if (owner === me.current) ExpoSpeechRecognitionModule.stop();
  }, []);

  // Ends at once and throws away what was heard: stop() would still deliver
  // a final result, which a caller that auto-sends would send.
  const cancelListening = useCallback(() => {
    wantedRef.current = null;
    activeRef.current = false;
    startedRef.current = false;
    if (owner === me.current) {
      setMicLive(false);
      abortSession();
    }
    setIsListening(false);
    setVolume(VOLUME_SILENT);
    setTranscript("");
    setIsFinal(false);
  }, []);

  // Tear down the recognizer if the component unmounts mid-session — otherwise
  // the native module keeps recording and its events setState an unmounted hook.
  // abort() (not stop()) ends immediately without a final-result event. Gated on
  // startedRef (set synchronously at start()) so it also covers the window before
  // the async "start" event fires, and stays quiet on a truly idle unmount.
  useEffect(() => {
    const mine = me.current;
    return () => {
      wantedRef.current = null;
      if (startedRef.current) abortSession();
      if (owner === mine) {
        setMicLive(false);
        owner = null;
      }
    };
  }, []);

  return {
    isListening,
    transcript,
    isFinal,
    volume,
    error,
    errorKind,
    startListening,
    stopListening,
    cancelListening,
  };
}
