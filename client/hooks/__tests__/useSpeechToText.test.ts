// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";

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

// Collect event listeners registered by useSpeechRecognitionEvent
const eventListeners: Record<string, (event: unknown) => void> = {};

vi.mock("expo-speech-recognition", () => ({
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: () => mockRequestPermissionsAsync(),
    start: (opts: unknown) => mockStart(opts),
    stop: () => mockStop(),
    abort: () => mockAbort(),
    supportsOnDeviceRecognition: () => mockSupportsOnDevice(),
  },
  useSpeechRecognitionEvent: (
    eventName: string,
    listener: (event: unknown) => void,
  ) => {
    eventListeners[eventName] = listener;
  },
}));

describe("useSpeechToText", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupportsOnDevice.mockReturnValue(false);
    // Clear listeners between tests
    for (const key of Object.keys(eventListeners)) {
      delete eventListeners[key];
    }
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

  it("updates transcript on result event", () => {
    const { result } = renderHook(() => useSpeechToText());

    // Simulate start event
    act(() => {
      eventListeners["start"]?.(null);
    });
    expect(result.current.isListening).toBe(true);

    // Simulate interim result
    act(() => {
      eventListeners["result"]?.({
        isFinal: false,
        results: [{ transcript: "chicken" }],
      });
    });
    expect(result.current.transcript).toBe("chicken");
    expect(result.current.isFinal).toBe(false);
  });

  it("sets isFinal on final result event", () => {
    const { result } = renderHook(() => useSpeechToText());

    act(() => {
      eventListeners["start"]?.(null);
    });

    act(() => {
      eventListeners["result"]?.({
        isFinal: true,
        results: [{ transcript: "chicken stir fry" }],
      });
    });
    expect(result.current.transcript).toBe("chicken stir fry");
    expect(result.current.isFinal).toBe(true);
  });

  it("resets isListening and volume on end event", () => {
    const { result } = renderHook(() => useSpeechToText());

    act(() => {
      eventListeners["start"]?.(null);
    });
    expect(result.current.isListening).toBe(true);

    act(() => {
      eventListeners["end"]?.(null);
    });
    expect(result.current.isListening).toBe(false);
    expect(result.current.volume).toBe(-2);
  });

  it("maps not-allowed error to permission message", () => {
    const { result } = renderHook(() => useSpeechToText());

    act(() => {
      eventListeners["error"]?.({
        error: "not-allowed",
        message: "Permission denied",
      });
    });
    expect(result.current.error).toBe(
      "Microphone or speech recognition permission not granted.",
    );
    expect(result.current.isListening).toBe(false);
  });

  it("maps no-speech error to friendly message", () => {
    const { result } = renderHook(() => useSpeechToText());

    act(() => {
      eventListeners["error"]?.({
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
  ])("names the kind of error for %s", (error, kind) => {
    const { result } = renderHook(() => useSpeechToText());
    expect(result.current.errorKind).toBeNull();
    act(() => {
      eventListeners["error"]?.({ error, message: "x" });
    });
    expect(result.current.errorKind).toBe(kind);
  });

  it("clears the kind of error when listening starts again", async () => {
    mockRequestPermissionsAsync.mockResolvedValue({ granted: true });
    const { result } = renderHook(() => useSpeechToText());
    act(() => {
      eventListeners["error"]?.({ error: "no-speech", message: "x" });
    });
    await act(async () => {
      await result.current.startListening();
    });
    expect(result.current.errorKind).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("updates volume on volumechange event", () => {
    const { result } = renderHook(() => useSpeechToText());

    act(() => {
      eventListeners["start"]?.(null);
    });

    act(() => {
      eventListeners["volumechange"]?.({ value: 5.5 });
    });
    expect(result.current.volume).toBe(5.5);
  });

  it("cancelListening ends at once and drops what was heard so far", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await act(async () => {
      await result.current.startListening();
    });
    act(() => {
      eventListeners["start"]?.(null);
    });
    act(() => {
      result.current.cancelListening();
    });
    expect(mockAbort).toHaveBeenCalledOnce();
    expect(mockStop).not.toHaveBeenCalled();
    expect(result.current.isListening).toBe(false);
    // A result that still arrives is not this caller's any more.
    act(() => {
      eventListeners["result"]?.({
        results: [{ transcript: "log an app" }],
        isFinal: true,
      });
    });
    expect(result.current.isFinal).toBe(false);
    expect(result.current.transcript).toBe("");
  });

  it("does not report the recognizer's own 'aborted' as a failure", async () => {
    const { result } = renderHook(() => useSpeechToText());
    await act(async () => {
      await result.current.startListening();
    });
    act(() => {
      eventListeners["start"]?.(null);
    });
    act(() => {
      result.current.cancelListening();
    });
    // abort() is answered with an "aborted" error event, then "end".
    act(() => {
      eventListeners["error"]?.({ error: "aborted" });
      eventListeners["end"]?.(null);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.errorKind).toBeNull();
    expect(result.current.isListening).toBe(false);
  });

  it("calls ExpoSpeechRecognitionModule.stop() on stopListening", () => {
    const { result } = renderHook(() => useSpeechToText());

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

  it("does not abort on unmount when idle", () => {
    const { unmount } = renderHook(() => useSpeechToText());
    unmount();
    expect(mockAbort).not.toHaveBeenCalled();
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
    for (const key of Object.keys(eventListeners)) {
      delete eventListeners[key];
    }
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
      eventListeners["error"]?.({ error: "language-not-supported" });
    });
    await startOnce(result);
    expect(mockStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false }),
    );
  });

  it("stays on-device after silence or the user's own cancel", async () => {
    mockSupportsOnDevice.mockReturnValue(true);
    const { result } = await freshHook();
    await startOnce(result);
    act(() => {
      eventListeners["error"]?.({ error: "no-speech" });
    });
    await startOnce(result);
    act(() => {
      eventListeners["error"]?.({ error: "aborted" });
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
      eventListeners["error"]?.({ error: "not-allowed" });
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
