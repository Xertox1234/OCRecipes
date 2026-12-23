// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AppState, Platform } from "react-native";

import { useHoldToTalk } from "@/components/coach/HoldToTalk";
import { useSpeechToText } from "../useSpeechToText";
import { useSpokenWords } from "../useSpokenWords";

const { native, heardBy } = vi.hoisted(() => ({
  native: {
    requestPermissionsAsync: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
    supportsOnDeviceRecognition: vi.fn(),
  },
  heardBy: new Map<string, Set<(event: unknown) => void>>(),
}));
// Every mounted hook hears every event, as with the real native module.
const emit = (name: string, event: unknown = null) =>
  [...(heardBy.get(name) ?? [])].forEach((listener) => listener(event));

vi.mock("expo-speech-recognition", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    ExpoSpeechRecognitionModule: native,
    useSpeechRecognitionEvent: (
      name: string,
      listener: (event: unknown) => void,
    ) => {
      const latest = useRef(listener);
      useEffect(() => {
        latest.current = listener;
      });
      useEffect(() => {
        const hear = (event: unknown) => latest.current(event);
        const all = heardBy.get(name) ?? new Set();
        heardBy.set(name, all.add(hear));
        return () => {
          all.delete(hear);
        };
      }, [name]);
    },
  };
});
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const say = (transcript: string, isFinal = true) =>
  act(() => emit("result", { isFinal, results: [{ transcript }] }));
const fail = (error: string, code?: number) =>
  act(async () => {
    emit("error", { error, code });
    emit("end");
  });

function setUp(first: { allowed?: boolean; paused?: boolean } = {}) {
  const onPhrase = vi.fn();
  const onStopped = vi.fn();
  const view = renderHook(
    (p: { allowed: boolean; paused: boolean }) =>
      useSpokenWords({ ...p, words: ["next", "back"], onPhrase, onStopped }),
    { initialProps: { allowed: true, paused: false, ...first } },
  );
  const turnOn = async () => {
    act(() => view.result.current.start());
    await wait(0);
    act(() => emit("start"));
  };
  return { ...view, onPhrase, onStopped, turnOn };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  native.requestPermissionsAsync.mockResolvedValue({ granted: true });
  native.supportsOnDeviceRecognition.mockReturnValue(true);
  native.start.mockImplementation(() => {});
  speaksLocale("en-US");
  native.abort.mockImplementation(() => {
    emit("error", { error: "aborted" });
    emit("end");
  });
});
const speaksLocale = (locale: string) =>
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function () {
    return { resolvedOptions: () => ({ locale }) };
  } as unknown as typeof Intl.DateTimeFormat);
afterEach(() => {
  act(() => emit("end"));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useSpokenWords", () => {
  it("listens on the phone only, without stopping the user's music", async () => {
    const { result, turnOn } = setUp();
    expect(result.current).toMatchObject({ available: true, on: false });
    expect(native.start).not.toHaveBeenCalled();
    await turnOn();
    expect(result.current.on).toBe(true);
    expect(native.start).toHaveBeenCalledOnce();
    expect(native.start.mock.calls[0][0]).toMatchObject({
      continuous: true,
      requiresOnDeviceRecognition: true,
      contextualStrings: ["next", "back"],
      iosCategory: {
        // Not "allowBluetooth": that is a headset's call quality.
        categoryOptions: [
          "defaultToSpeaker",
          "allowBluetoothA2DP",
          "mixWithOthers",
        ],
      },
    });
  });

  // iOS says whether it recognises the phone's own language by itself; asked
  // for another, it may send the words to Apple.
  it("listens in the language the phone was asked about", async () => {
    speaksLocale("en-CA");
    const { turnOn } = setUp();
    await turnOn();
    expect(native.start.mock.calls[0][0].lang).toBe("en-CA");
  });

  it.each(["fr-CA", "en"])(
    "is not offered on an iPhone set to %s",
    (locale) => {
      speaksLocale(locale);
      expect(setUp().result.current.available).toBe(false);
    },
  );

  it("says each finished phrase, and keeps listening", async () => {
    const { result, turnOn, onPhrase } = setUp();
    await turnOn();
    say("nex", false);
    expect(onPhrase).not.toHaveBeenCalled();
    say("Next.");
    say(" pass the salt");
    expect(onPhrase.mock.calls).toEqual([["Next."], ["pass the salt"]]);
    expect(result.current.on).toBe(true);
    expect(native.start).toHaveBeenCalledOnce();
  });

  it("does not hear one word twice, but does a second one later", async () => {
    const { turnOn, onPhrase } = setUp();
    await turnOn();
    say("next");
    say(" Next.");
    expect(onPhrase).toHaveBeenCalledOnce();
    await wait(1500);
    say("next");
    expect(onPhrase).toHaveBeenCalledTimes(2);
  });

  it("does not take a late echo of a finished word for a second one", async () => {
    const { turnOn, onPhrase } = setUp();
    await turnOn();
    say("next");
    await wait(300);
    say("next", false);
    await wait(2000);
    expect(onPhrase).toHaveBeenCalledOnce();
  });

  it("nor an echo of one that took a while to finish", async () => {
    const { turnOn, onPhrase } = setUp();
    await turnOn();
    say("next", false);
    await wait(900);
    say("next");
    await wait(300);
    say("next", false);
    await wait(2000);
    expect(onPhrase).toHaveBeenCalledOnce();
  });

  it("hears the same word again in the session after", async () => {
    const { turnOn, onPhrase } = setUp();
    await turnOn();
    say("next", false);
    await wait(1200);
    act(() => emit("start"));
    await wait(300);
    say("next", false);
    await wait(1200);
    expect(onPhrase.mock.calls).toEqual([["next"], ["next"]]);
  });

  it("takes words that stop changing as a phrase, and starts afresh", async () => {
    // Before iOS 18 the words pile up and are never final.
    const { turnOn, onPhrase } = setUp();
    await turnOn();
    say("next", false);
    await wait(900);
    say("next to the stove", false);
    await wait(900);
    expect(onPhrase).not.toHaveBeenCalled();
    await wait(600);
    expect(onPhrase.mock.calls).toEqual([["next to the stove"]]);
    expect(native.abort).toHaveBeenCalledOnce();
    expect(native.start).toHaveBeenCalledTimes(2);
    act(() => emit("start"));
    say("next", false);
    await wait(1500);
    expect(onPhrase).toHaveBeenLastCalledWith("next");
  });

  it("opens again after silence, for as long as it is on", async () => {
    const { result, turnOn, onStopped } = setUp();
    await turnOn();
    for (let i = 2; i < 12; i += 1) {
      await wait(5000);
      await fail(i % 2 ? "no-speech" : "speech-timeout");
      await wait(500);
      expect(native.start).toHaveBeenCalledTimes(i);
    }
    expect(result.current.on).toBe(true);
    expect(onStopped).not.toHaveBeenCalled();
  });

  it("gives up when the phone keeps ending it at once", async () => {
    const { result, turnOn, onStopped } = setUp();
    native.start.mockImplementation(() => setTimeout(() => emit("end"), 10));
    await turnOn();
    await wait(60_000);
    expect(native.start.mock.calls.length).toBeLessThan(8);
    expect(result.current.on).toBe(false);
    expect(onStopped.mock.calls).toEqual([["failed"]]);
  });

  it("does not add up hiccups with good listening between them", async () => {
    const { result, turnOn, onPhrase, onStopped } = setUp();
    await turnOn();
    for (let i = 0; i < 8; i += 1) {
      await fail("busy");
      await wait(1000);
      say(`word ${i}`, false);
      await wait(1500);
    }
    expect(onPhrase).toHaveBeenCalledTimes(8);
    expect(onStopped).not.toHaveBeenCalled();
    expect(result.current.on).toBe(true);
  });

  it.each(["busy", "client", "network", "audio-capture", "too-many-requests"])(
    "tries again after a hiccup, but not for ever: %s",
    async (error) => {
      const { result, turnOn, onPhrase, onStopped } = setUp();
      await turnOn();
      await fail(error);
      await wait(1000);
      expect(native.start).toHaveBeenCalledTimes(2);
      say("next");
      expect(onPhrase).toHaveBeenCalledOnce();
      expect(onStopped).not.toHaveBeenCalled();
      for (let i = 0; i < 8; i += 1) {
        await fail(error);
        await wait(10_000);
      }
      // It ran 10 s each time, so that was never "at once".
      expect(result.current.on).toBe(true);
      native.start.mockImplementation(() =>
        setTimeout(() => {
          emit("error", { error });
          emit("end");
        }, 10),
      );
      await fail(error);
      await wait(60_000);
      expect(result.current.on).toBe(false);
      expect(onStopped.mock.calls).toEqual([["failed"]]);
    },
  );

  it.each([
    "language-not-supported",
    "not-allowed",
    "service-not-allowed",
    "interrupted",
  ])("stops, and says so once, when the phone can't: %s", async (error) => {
    const { result, turnOn, onStopped } = setUp();
    await turnOn();
    await fail(error);
    await wait(5000);
    expect(result.current.on).toBe(false);
    expect(onStopped.mock.calls).toEqual([["failed"]]);
    expect(native.start).toHaveBeenCalledOnce();
  });

  it("stops when the phone refuses to start", async () => {
    const { result, turnOn, onStopped } = setUp();
    native.start.mockImplementation(() => {
      throw new Error("no recogniser");
    });
    await turnOn();
    expect(result.current.on).toBe(false);
    expect(onStopped.mock.calls).toEqual([["failed"]]);
  });

  it("stays off when the microphone is refused", async () => {
    native.requestPermissionsAsync.mockResolvedValue({ granted: false });
    const { result, turnOn, onStopped } = setUp();
    await turnOn();
    expect(result.current.on).toBe(false);
    expect(onStopped.mock.calls).toEqual([["not-allowed"]]);
    expect(native.start).not.toHaveBeenCalled();
  });

  it("a second tap closes it, and nothing said later counts", async () => {
    const { result, turnOn, onPhrase, onStopped } = setUp();
    await turnOn();
    say("next", false);
    act(() => result.current.stop());
    expect(native.abort).toHaveBeenCalledOnce();
    say("next");
    await wait(5000);
    expect(onPhrase).not.toHaveBeenCalled();
    expect(onStopped).not.toHaveBeenCalled();
    expect(native.start).toHaveBeenCalledOnce();
  });

  it("closes while paused, and opens again after", async () => {
    const { result, turnOn, rerender, onPhrase } = setUp();
    await turnOn();
    rerender({ allowed: true, paused: true });
    expect(native.abort).toHaveBeenCalledOnce();
    say("next");
    await wait(5000);
    expect(onPhrase).not.toHaveBeenCalled();
    expect(result.current.on).toBe(true);
    rerender({ allowed: true, paused: false });
    await wait(0);
    expect(native.start).toHaveBeenCalledTimes(2);
  });

  it("is off for good once it is no longer allowed", async () => {
    const { result, turnOn, rerender } = setUp();
    await turnOn();
    rerender({ allowed: false, paused: false });
    expect(native.abort).toHaveBeenCalledOnce();
    rerender({ allowed: true, paused: false });
    await wait(5000);
    expect(result.current.on).toBe(false);
    expect(native.start).toHaveBeenCalledOnce();
  });

  it("closes when the app goes to the background or the screen goes", async () => {
    const heard: ((state: "active" | "background" | "inactive") => void)[] = [];
    vi.spyOn(AppState, "addEventListener").mockImplementation((_, listen) => {
      heard.push(listen);
      return { remove: vi.fn() };
    });
    const { result, turnOn, unmount } = setUp();
    await turnOn();
    act(() => heard.at(-1)?.("inactive"));
    expect(result.current.on).toBe(true);
    act(() => heard.at(-1)?.("background"));
    expect(result.current.on).toBe(false);
    expect(native.abort).toHaveBeenCalledOnce();
    await turnOn();
    unmount();
    expect(native.abort).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["ios", 18, true, true],
    ["ios", 18, false, false],
    ["android", 33, true, true],
    ["android", 32, true, false],
  ] as const)(
    "on %s %s, on-device %s: available %s",
    (os, version, onDevice, available) => {
      const before = { OS: Platform.OS, Version: Platform.Version };
      Object.assign(Platform, { OS: os, Version: version });
      native.supportsOnDeviceRecognition.mockReturnValue(onDevice);
      try {
        expect(setUp().result.current.available).toBe(available);
      } finally {
        Object.assign(Platform, before);
      }
    },
  );
});

describe("useSpokenWords on Android", () => {
  // 13: supported, not downloaded yet. 12: not supported. iOS has its own codes.
  it.each([
    ["android", 13, "not-downloaded"],
    ["android", 12, "failed"],
    ["ios", 13, "failed"],
  ] as const)("on %s, code %s ends it as %s", async (os, code, why) => {
    const before = { OS: Platform.OS, Version: Platform.Version };
    Object.assign(Platform, { OS: os, Version: 34 });
    try {
      const { result, turnOn, onStopped } = setUp();
      await turnOn();
      await fail("language-not-supported", code);
      expect(result.current.on).toBe(false);
      expect(onStopped).toHaveBeenCalledExactlyOnceWith(why);
    } finally {
      Object.assign(Platform, before);
    }
  });

  it("listens in US English whatever the phone's language", async () => {
    const before = { OS: Platform.OS, Version: Platform.Version };
    Object.assign(Platform, { OS: "android", Version: 33 });
    speaksLocale("fr-CA");
    try {
      const { result, turnOn } = setUp();
      expect(result.current.available).toBe(true);
      await turnOn();
      expect(native.start.mock.calls[0][0].lang).toBe("en-US");
    } finally {
      Object.assign(Platform, before);
    }
  });
});

describe("useSpokenWords beside hold to talk", () => {
  it("drops late words, and asks again if another got the microphone", async () => {
    const { turnOn, onPhrase } = setUp();
    const other = renderHook(() => useSpeechToText()).result;
    await turnOn();
    native.abort.mockImplementation(() => {});
    say("mind the pan", false);
    await wait(1200);
    // The old session is closing.
    say("next");
    expect(onPhrase.mock.calls).toEqual([["mind the pan"]]);
    await act(async () => void other.current.startListening());
    await act(async () => emit("end"));
    expect(native.start.mock.lastCall?.[0]).toMatchObject({
      continuous: false,
    });
    await wait(1000);
    expect(native.start.mock.lastCall?.[0]).toMatchObject({ continuous: true });
  });

  function both() {
    const onPhrase = vi.fn();
    const onSend = vi.fn();
    const view = renderHook(() => {
      const talk = useHoldToTalk({ onSend, disabled: false });
      const words = useSpokenWords({
        allowed: true,
        paused: talk.mode !== "off",
        words: ["next"],
        onPhrase,
        onStopped: vi.fn(),
      });
      return { talk, words };
    });
    return { ...view, onPhrase, onSend };
  }

  it("a quick hold never sends what the kitchen said", async () => {
    const { result, onSend, onPhrase } = both();
    act(() => result.current.words.start());
    await wait(0);
    act(() => emit("start"));
    say("did you feed the cat", false);
    act(() => result.current.talk.begin());
    act(() => result.current.talk.release());
    await wait(3000);
    expect(onSend).not.toHaveBeenCalled();
    expect(onPhrase).not.toHaveBeenCalled();
    // And it listens on.
    expect(result.current.words.on).toBe(true);
    expect(native.start.mock.lastCall?.[0]).toMatchObject({ continuous: true });
  });

  it("a held question goes to the Coach, then it listens again", async () => {
    const { result, onSend, onPhrase } = both();
    act(() => result.current.words.start());
    await wait(0);
    act(() => emit("start"));
    act(() => result.current.talk.begin());
    await wait(0);
    act(() => emit("start"));
    expect(native.start.mock.lastCall?.[0]).toMatchObject({
      continuous: false,
    });
    say("can I use butter", false);
    act(() => result.current.talk.release());
    say("can I use butter?");
    act(() => emit("end"));
    expect(onSend.mock.calls).toEqual([["can I use butter?"]]);
    expect(onPhrase).not.toHaveBeenCalled();
    await wait(0);
    expect(native.start.mock.lastCall?.[0]).toMatchObject({ continuous: true });
  });
});
