import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";

import { setMicLive } from "@/lib/mic-live";
import {
  abortSession,
  claimMicrophone,
  hasMicrophone,
  releaseMicrophone,
  sessionEnded,
  type SpeechListener,
} from "@/lib/speech-session";

/** Words unchanged for this long are a phrase, final or not. */
const SETTLED_MS = 1200;
/** The same phrase again within this is the phone repeating itself. */
const REPEAT_MS = 1000;
/** A session shorter than this never listened. */
const QUICK_MS = 1000;
const MAX_QUICK_ENDS = 5;
const REOPEN_MS = 250;

/**
 * No use trying again; "interrupted" is a call. Any other is silence or a
 * hiccup: it opens again, up to the limit above.
 */
const FINAL = [
  "not-allowed",
  "service-not-allowed",
  "language-not-supported",
  "interrupted",
];

/** Android's code for a language it knows but has not downloaded yet. */
const LANGUAGE_UNAVAILABLE = 13;

type WhyStopped = "not-allowed" | "not-downloaded" | "failed";

/**
 * The English to listen in, or null. iOS answers `supportsOnDeviceRecognition`
 * for the phone's own locale only; asked for one it can't do by itself, the
 * library lets the words go to Apple. So the two must be the same.
 */
function wordsLocale(): string | null {
  if (Platform.OS !== "ios") return "en-US";
  const { locale } = Intl.DateTimeFormat().resolvedOptions();
  return /^en-[A-Z]{2}$/.test(locale) ? locale : null;
}

/**
 * Listening for hours is for the phone alone: where it can't recognise speech
 * itself there is no fallback to the speech service. Android can't keep
 * listening before 13.
 */
function canListenForWords(): boolean {
  if (Platform.OS === "android" && Number(Platform.Version) < 33) return false;
  if (!wordsLocale()) return false;
  try {
    return ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
  } catch {
    return false;
  }
}

/** Keeps a session open until closed, whatever the phone ends by itself. */
function openWordLoop({
  words,
  onPhrase,
  onFailed,
}: {
  words: string[];
  onPhrase: (said: string) => void;
  onFailed: (why: WhyStopped) => void;
}) {
  let closed = false;
  // A session of ours is open: its events count.
  let running = false;
  let openedAt = 0;
  let quickEnds = 0;
  let pending = "";
  let pendingAt = 0;
  let last = { said: "", at: -Infinity };
  let settle: ReturnType<typeof setTimeout> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;

  const me: SpeechListener = { lost: () => ended() };

  const close = () => {
    if (closed) return;
    closed = true;
    running = false;
    clearTimeout(settle);
    clearTimeout(again);
    if (hasMicrophone(me)) abortSession();
    releaseMicrophone(me);
  };
  const giveUp = (why: WhyStopped = "failed") => {
    if (closed) return;
    close();
    onFailed(why);
  };

  const open = async () => {
    if (!(await claimMicrophone(me, () => !closed))) {
      // Another took it while this waited.
      if (!closed) again = setTimeout(() => void open(), REOPEN_MS);
      return;
    }
    const lang = wordsLocale();
    // The phone's language changed since.
    if (!lang) return giveUp();
    running = true;
    openedAt = Date.now();
    pending = "";
    try {
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: true,
        contextualStrings: words,
        iosTaskHint: "confirmation",
        // Music plays on, also over Bluetooth: "allowBluetooth" would turn it
        // to a headset's call quality.
        iosCategory: {
          category: "playAndRecord",
          categoryOptions: [
            "defaultToSpeaker",
            "allowBluetoothA2DP",
            "mixWithOthers",
          ],
          mode: "default",
        },
        androidIntentOptions: { EXTRA_LANGUAGE_MODEL: "web_search" },
      });
    } catch {
      giveUp();
    }
  };

  const ended = () => {
    if (!running) return;
    running = false;
    setMicLive(false);
    clearTimeout(settle);
    quickEnds = Date.now() - openedAt < QUICK_MS ? quickEnds + 1 : 0;
    if (quickEnds > MAX_QUICK_ENDS) {
      giveUp();
      return;
    }
    again = setTimeout(() => void open(), REOPEN_MS * 2 ** quickEnds);
  };

  const phrase = (said: string, heardAt: number) => {
    clearTimeout(settle);
    pending = "";
    const plain = said
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    if (plain === last.said && heardAt - last.at < REPEAT_MS) return;
    last = { said: plain, at: Date.now() };
    onPhrase(said);
  };

  void open();
  return {
    close,
    started: () => {
      if (running) setMicLive(true);
    },
    ended,
    failed: (error: string, code?: number) => {
      if (!running || !FINAL.includes(error)) return;
      const missing =
        Platform.OS === "android" && code === LANGUAGE_UNAVAILABLE;
      giveUp(missing ? "not-downloaded" : "failed");
    },
    heard: (transcript: string, isFinal: boolean) => {
      const said = transcript.trim();
      if (!running || !said) return;
      if (isFinal) {
        phrase(said, said === pending ? pendingAt : Date.now());
        return;
      }
      if (said === pending) return;
      pending = said;
      pendingAt = Date.now();
      clearTimeout(settle);
      settle = setTimeout(() => {
        // Before iOS 18 a session only adds to its words, so the next phrase
        // needs a new one.
        running = false;
        quickEnds = 0;
        phrase(said, pendingAt);
        // A new session echoes nothing: the same word there is a new one.
        last = { said: "", at: 0 };
        if (!closed) void open();
      }, SETTLED_MS);
    },
  };
}

/**
 * Keeps listening for short spoken commands until it is stopped. On the phone
 * only: nothing heard is sent or kept, `onPhrase` gets each phrase.
 */
export function useSpokenWords({
  allowed,
  paused,
  words,
  onPhrase,
  onStopped,
}: {
  /** False switches it off, and it stays off. */
  allowed: boolean;
  /** Closes the microphone for now (the phone is speaking). */
  paused: boolean;
  /** What to listen for, as a hint to the phone. Read when it opens. */
  words: string[];
  onPhrase: (said: string) => void;
  /** It ended by itself. */
  onStopped: (why: WhyStopped) => void;
}) {
  const [available] = useState(canListenForWords);
  const [on, setOn] = useState(false);
  const loop = useRef<ReturnType<typeof openWordLoop> | null>(null);
  const asking = useRef(false);
  if (on && !allowed) setOn(false);

  const hear = useEffectEvent((said: string) => onPhrase(said));
  const stopped = useEffectEvent((why: WhyStopped) => onStopped(why));
  const openLoop = useEffectEvent(() =>
    openWordLoop({
      words,
      onPhrase: (said) => hear(said),
      onFailed: (why) => {
        setOn(false);
        stopped(why);
      },
    }),
  );

  const open = on && allowed && !paused;
  useEffect(() => {
    if (!open) return;
    const mine = openLoop();
    loop.current = mine;
    return () => {
      loop.current = null;
      mine.close();
    };
  }, [open]);

  useEffect(() => {
    if (!on) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") setOn(false);
    });
    return () => sub.remove();
  }, [on]);

  useSpeechRecognitionEvent("start", () => loop.current?.started());
  useSpeechRecognitionEvent("end", () => {
    sessionEnded();
    loop.current?.ended();
  });
  useSpeechRecognitionEvent("error", (event) =>
    loop.current?.failed(event.error, event.code),
  );
  useSpeechRecognitionEvent("result", (event) =>
    loop.current?.heard(event.results[0]?.transcript ?? "", event.isFinal),
  );

  // Asked before it is on: Android's own question puts the app in the
  // background, which would switch it off.
  const start = () => {
    if (asking.current) return;
    asking.current = true;
    ExpoSpeechRecognitionModule.requestPermissionsAsync()
      .then(({ granted }) => {
        if (granted) setOn(true);
        else onStopped("not-allowed");
      })
      .catch(() => onStopped("failed"))
      .finally(() => {
        asking.current = false;
      });
  };

  return { available, on, start, stop: () => setOn(false) };
}
