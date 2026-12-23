// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";

import { useMicLive } from "@/lib/mic-live";
import { useSpeechToText } from "../useSpeechToText";

const {
  mockRequestPermissionsAsync,
  mockStart,
  mockStop,
  mockAbort,
  mockSupportsOnDevice,
} = vi.hoisted(() => ({
  mockRequestPermissionsAsync: vi.fn(),
  mockStart: vi.fn(),
  mockStop: vi.fn(),
  mockAbort: vi.fn(),
  mockSupportsOnDevice: vi.fn(),
}));

// Every mounted hook hears every event, as with the real native module.
const { heardBy } = vi.hoisted(() => ({
  heardBy: new Map<string, Set<(event: unknown) => void>>(),
}));
const emit = (name: string, event: unknown) =>
  [...(heardBy.get(name) ?? [])].forEach((listener) => listener(event));

vi.mock("expo-speech-recognition", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    ExpoSpeechRecognitionModule: {
      requestPermissionsAsync: () => mockRequestPermissionsAsync(),
      start: (opts: unknown) => mockStart(opts),
      stop: () => mockStop(),
      abort: () => mockAbort(),
      supportsOnDeviceRecognition: () => mockSupportsOnDevice(),
    },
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

type Speech = { current: ReturnType<typeof useSpeechToText> };
/** Starts it here, and the phone says it is listening. */
async function listen(result: Speech) {
  await act(async () => {
    await result.current.startListening();
  });
  act(() => emit("start", null));
}

/** As the phone does it: an abort is answered with an error, then the end. */
const answerAbort = () => {
  emit("error", { error: "aborted" });
  emit("end", null);
};

// The phone ends whatever a test left open.
afterEach(() => act(() => emit("end", null)));

describe("useSpeechToText", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAbort.mockImplementation(answerAbort);
    mockSupportsOnDevice.mockReturnValue(false);
    mockRequestPermissionsAsync.mockResolvedValue({ granted: true });
  });

  it("starts with default state", () => {
    const { result } = renderHook(() => useSpeechToText());
    expect(result.current.isListening).toBe(false);
    expect(result.current.transcript).toBe("");
    expect(result.current.isFinal).toBe(false);
    expect(result.current.volume).toBe(-2);
    expect(result.current.error).toBeNull();
  });

  it("requests permissions and calls start on startListening", async () => {
    mockRequestPermissionsAsync.mockResolvedValue({ granted: true });

    const { result } = renderHook(() => useSpeechToText());

    await act(async () => {
      await result.current.startListening();
    });

    expect(mockRequestPermissionsAsync).toHaveBeenCalledOnce();
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({
        lang: "en-US",
        interimResults: true,
        continuous: false,
        addsPunctuation: true,
      }),
    );
  });

  it("sets error when permissions not granted", async () => {
    mockRequestPermissionsAsync.mockResolvedValue({ granted: false });

    const { result } = renderHook(() => useSpeechToText());

    await act(async () => {
      await result.current.startListening();
    });

    expect(mockStart).not.toHaveBeenCalled();
    expect(result.current.error).toBe(
      "Microphone or speech recognition permission not granted.",
    );
  });

  it("updates transcript on result event", async () => {
    const { result } = renderHook(() => useSpeechToText());

    // Simulate start event
    await listen(result);
    expect(result.current.isListening).toBe(true);

    // Simulate interim result
    act(() => {
      emit("result", {
        isFinal: false,
        results: [{ transcript: "chicken" }],
      });
    });
    expect(result.current.transcript).toBe("chicken");
    expect(result.current.isFinal).toBe(false);
  });

  it("sets isFinal on final result event", async () => {
    const { result } = renderHook(() => useSpeechToText());

    await listen(result);

    act(() => {
      emit("result", {
        isFinal: true,
        results: [{ transcript: "chicken stir fry" }],
      });
    });
    expect(result.current.transcript).toBe("chicken stir fry");
    expect(result.current.isFinal).toBe(true);
  });

  it("resets isListening and volume on end event", async () => {
    const { result } = renderHook(() => useSpeechToText());

    await listen(result);
    expect(result.current.isListening).toBe(true);

    act(() => {
      emit("end", null);
    });
    expect(result.current.isListening).toBe(false);
    expect(result.current.volume).toBe(-2);
  });

  it("maps not-allowed error to permission message", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);

    act(() => {
      emit("error", {
        error: "not-allowed",
        message: "Permission denied",
      });
    });
    expect(result.current.error).toBe(
      "Microphone or speech recognition permission not granted.",
    );
    expect(result.current.isListening).toBe(false);
  });

  it("maps no-speech error to friendly message", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);

    act(() => {
      emit("error", {
        error: "no-speech",
        message: "No speech detected",
      });
    });
    expect(result.current.error).toBe("No speech detected. Please try again.");
  });

  it.each([
    ["no-speech", "no-speech"],
    ["speech-timeout", "no-speech"],
    ["not-allowed", "not-allowed"],
    ["network", "failed"],
  ])("names the kind of error for %s", async (error, kind) => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);
    expect(result.current.errorKind).toBeNull();
    act(() => {
      emit("error", { error, message: "x" });
    });
    expect(result.current.errorKind).toBe(kind);
  });

  it("clears the kind of error when listening starts again", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);
    act(() => {
      emit("error", { error: "no-speech", message: "x" });
    });
    await act(async () => {
      await result.current.startListening();
    });
    expect(result.current.errorKind).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("updates volume on volumechange event", async () => {
    const { result } = renderHook(() => useSpeechToText());

    await listen(result);

    act(() => {
      emit("volumechange", { value: 5.5 });
    });
    expect(result.current.volume).toBe(5.5);
  });

  it("cancelListening ends at once and drops what was heard so far", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);
    act(() => {
      result.current.cancelListening();
    });
    expect(mockAbort).toHaveBeenCalledOnce();
    expect(mockStop).not.toHaveBeenCalled();
    expect(result.current.isListening).toBe(false);
    // A result that still arrives is not this caller's any more.
    act(() => {
      emit("result", {
        results: [{ transcript: "log an app" }],
        isFinal: true,
      });
    });
    expect(result.current.isFinal).toBe(false);
    expect(result.current.transcript).toBe("");
  });

  it("does not report the recognizer's own 'aborted' as a failure", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);
    act(() => {
      result.current.cancelListening();
    });
    // abort() is answered with an "aborted" error event, then "end".
    act(() => {
      emit("error", { error: "aborted" });
      emit("end", null);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.errorKind).toBeNull();
    expect(result.current.isListening).toBe(false);
  });

  it("calls ExpoSpeechRecognitionModule.stop() on stopListening", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await listen(result);

    act(() => {
      result.current.stopListening();
    });
    expect(mockStop).toHaveBeenCalledOnce();
  });

  it("aborts the recognizer on unmount after start() (incl. before the start event)", async () => {
    mockRequestPermissionsAsync.mockResolvedValue({ granted: true });
    const { result, unmount } = renderHook(() => useSpeechToText());

    // Drive the real entry point: start() is called but we never fire the
    // async "start" event — the window the unmount cleanup must still cover.
    await act(async () => {
      await result.current.startListening();
    });

    unmount();
    expect(mockAbort).toHaveBeenCalledOnce();
  });

  it.each(["unmounted", "cancelled", "stopped"])(
    "never opens once %s while the permission was being asked",
    async (how) => {
      let answer: (value: { granted: boolean }) => void = () => {};
      mockRequestPermissionsAsync.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const { result, unmount } = renderHook(() => useSpeechToText());
      const started = result.current.startListening();
      if (how === "unmounted") unmount();
      else if (how === "cancelled") act(() => result.current.cancelListening());
      else act(() => result.current.stopListening());
      await act(async () => {
        answer({ granted: true });
        await started;
      });
      expect(mockStart).not.toHaveBeenCalled();
    },
  );

  it("does not abort on unmount when idle", () => {
    const { unmount } = renderHook(() => useSpeechToText());
    unmount();
    expect(mockAbort).not.toHaveBeenCalled();
  });

  describe("with other screens' microphones mounted", () => {
    it("only the one that started it hears the words and the ending", async () => {
      const other = renderHook(() => useSpeechToText()).result;
      const mine = renderHook(() => useSpeechToText()).result;
      await listen(mine);
      act(() => {
        emit("result", { isFinal: true, results: [{ transcript: "next" }] });
        emit("volumechange", { value: 5 });
      });
      expect(mine.current).toMatchObject({ transcript: "next", isFinal: true });
      expect(other.current).toMatchObject({
        isListening: false,
        transcript: "",
        isFinal: false,
        volume: -2,
      });
      act(() => emit("error", { error: "network" }));
      expect(mine.current.errorKind).toBe("failed");
      expect(other.current.error).toBeNull();
    });

    it("a second one taking the microphone ends the first", async () => {
      const first = renderHook(() => useSpeechToText()).result;
      const second = renderHook(() => useSpeechToText()).result;
      await listen(first);
      await listen(second);
      expect(first.current.isListening).toBe(false);
      act(() =>
        emit("result", { isFinal: true, results: [{ transcript: "eggs" }] }),
      );
      expect(first.current.transcript).toBe("");
      expect(second.current.transcript).toBe("eggs");
    });

    it("closes the old session before opening its own", async () => {
      const first = renderHook(() => useSpeechToText()).result;
      const second = renderHook(() => useSpeechToText());
      await listen(first);
      mockStart.mockClear();
      mockAbort.mockImplementation(() => {});
      let started = Promise.resolve();
      await act(async () => {
        started = second.result.current.startListening();
      });
      expect(mockAbort).toHaveBeenCalledOnce();
      expect(first.current.isListening).toBe(false);
      expect(mockStart).not.toHaveBeenCalled();
      // The phone's answer to the abort is not the new session's ending.
      await act(async () => {
        emit("error", { error: "aborted" });
        emit("end", null);
        await started;
      });
      expect(mockStart).toHaveBeenCalledOnce();
      act(() => emit("start", null));
      act(() =>
        emit("result", { isFinal: true, results: [{ transcript: "eggs" }] }),
      );
      expect(second.result.current).toMatchObject({
        isListening: true,
        transcript: "eggs",
      });
      mockAbort.mockClear();
      second.unmount();
      expect(mockAbort).toHaveBeenCalledOnce();
    });

    it("two waiting for the same ending: only the last one opens", async () => {
      const first = renderHook(() => useSpeechToText()).result;
      const second = renderHook(() => useSpeechToText()).result;
      const third = renderHook(() => useSpeechToText()).result;
      await listen(first);
      mockStart.mockClear();
      mockAbort.mockImplementation(() => {});
      await act(async () => {
        void second.current.startListening();
        void third.current.startListening();
      });
      await act(async () => answerAbort());
      expect(mockStart).toHaveBeenCalledOnce();
      act(() => emit("start", null));
      expect(second.current.isListening).toBe(false);
      expect(third.current.isListening).toBe(true);
    });

    it("a later one that is withdrawn does not cost the earlier its turn", async () => {
      const first = renderHook(() => useSpeechToText()).result;
      const second = renderHook(() => useSpeechToText()).result;
      const third = renderHook(() => useSpeechToText()).result;
      await listen(first);
      mockStart.mockClear();
      mockAbort.mockImplementation(() => {});
      await act(async () => {
        void second.current.startListening();
        void third.current.startListening();
      });
      act(() => third.current.cancelListening());
      await act(async () => answerAbort());
      expect(mockStart).toHaveBeenCalledOnce();
      act(() => emit("start", null));
      expect(second.current.isListening).toBe(true);
    });

    it("stays shut when cancelled while the old session was ending", async () => {
      const first = renderHook(() => useSpeechToText()).result;
      const second = renderHook(() => useSpeechToText()).result;
      await listen(first);
      mockStart.mockClear();
      mockAbort.mockImplementation(() => {});
      await act(async () => void second.current.startListening());
      act(() => second.current.cancelListening());
      await act(async () => answerAbort());
      expect(mockStart).not.toHaveBeenCalled();
    });

    it("opens anyway when the phone never says the old one ended", async () => {
      vi.useFakeTimers();
      try {
        const first = renderHook(() => useSpeechToText()).result;
        const second = renderHook(() => useSpeechToText()).result;
        await listen(first);
        mockStart.mockClear();
        mockAbort.mockImplementation(() => {});
        await act(async () => {
          void second.current.startListening();
          await vi.advanceTimersByTimeAsync(400);
        });
        expect(mockStart).not.toHaveBeenCalled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(200);
        });
        expect(mockStart).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it("every screen can tell that a microphone is on", async () => {
      const live = renderHook(() => useMicLive()).result;
      const mine = renderHook(() => useSpeechToText());
      expect(live.current).toBe(false);
      await listen(mine.result);
      expect(live.current).toBe(true);
      act(() => emit("end", null));
      expect(live.current).toBe(false);
      await listen(mine.result);
      act(() => mine.result.current.cancelListening());
      expect(live.current).toBe(false);
      await listen(mine.result);
      act(() => mine.unmount());
      expect(live.current).toBe(false);
    });

    it("one that is not listening cannot stop another's", async () => {
      const idle = renderHook(() => useSpeechToText());
      const lost = renderHook(() => useSpeechToText());
      await listen(lost.result);
      const mine = renderHook(() => useSpeechToText()).result;
      await listen(mine);
      mockAbort.mockClear();
      act(() => {
        idle.result.current.stopListening();
        idle.result.current.cancelListening();
        lost.result.current.cancelListening();
      });
      lost.unmount();
      expect(mockStop).not.toHaveBeenCalled();
      expect(mockAbort).not.toHaveBeenCalled();
      expect(mine.current.isListening).toBe(true);
      act(() => mine.current.stopListening());
      expect(mockStop).toHaveBeenCalledOnce();
    });
  });
});

// The fallback flag lives at module level, so each test here loads a fresh
// copy of the hook (vi.resetModules) and never leaks it into the tests above.
describe("useSpeechToText on-device recognition", () => {
  async function freshHook() {
    vi.resetModules();
    const mod = await import("../useSpeechToText");
    return renderHook(() => mod.useSpeechToText());
  }

  async function startOnce(result: {
    current: { startListening: () => Promise<void> };
  }) {
    await act(async () => {
      await result.current.startListening();
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockAbort.mockImplementation(answerAbort);
    mockRequestPermissionsAsync.mockResolvedValue({ granted: true });
  });

  it("keeps audio on the phone when the phone can recognise speech itself", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    await startOnce(result);
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: true }),
    );
  });

  it("uses the phone's speech service when on-device recognition is missing", async () => {
    mockSupportsOnDevice.mockReturnValue(false);
    const { result } = await freshHook();
    await startOnce(result);
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
  });

  it("falls back to the speech service after an on-device session fails", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    await startOnce(result);
    // e.g. the English on-device pack is not downloaded.
    act(() => {
      emit("error", { error: "language-not-supported" });
    });
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
  });

  it("does without on-device while its files are known to be missing", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    const { setOnDeviceFailed } = await import("@/lib/speech-session");
    setOnDeviceFailed(true);
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
    setOnDeviceFailed(false);
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: true }),
    );
  });

  it("stays on-device after silence or the user's own cancel", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    await startOnce(result);
    act(() => {
      emit("error", { error: "no-speech" });
    });
    await startOnce(result);
    act(() => {
      emit("error", { error: "aborted" });
    });
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: true }),
    );
  });

  it("reads iOS's on-device not-allowed as a failure, not a refused mic", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    await startOnce(result);
    act(() => {
      emit("error", { error: "not-allowed" });
    });
    expect(result.current.errorKind).toBe("failed");
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
  });

  it("does not ask the phone when the check itself throws", async () => {
    mockSupportsOnDevice.mockImplementation(() => {
      throw new Error("native module missing");
    });
    const { result } = await freshHook();
    await startOnce(result);
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
  });
});
