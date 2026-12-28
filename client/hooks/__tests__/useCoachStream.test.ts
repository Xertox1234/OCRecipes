// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

import {
  HOLD_GATE_MS,
  DRAIN_INTERVAL_MS,
  STREAM_INACTIVITY_MS,
  XHR_TIMEOUT_MS,
  type UseCoachStreamReturn,
} from "../useCoachStream";
import { SSE_TIMEOUT_MS } from "@shared/constants/sse";
import { coachRevealPacing } from "@/constants/animations";
import { AppState } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { RESUME_DEAD_SOCKET_MS } from "@/lib/sse-xhr";
import { clearJobs, getJobs } from "@/lib/jobs";

// A lone word with nothing after it ("Hello", stream not done) may be half
// of a token-split word, so the reveal holds it up to tailFlushMs before
// showing it anyway. Advance this far to see it.
const TAIL_SHOWN_MS =
  HOLD_GATE_MS + coachRevealPacing.tailFlushMs + DRAIN_INTERVAL_MS;

// ── Pure helper tests (no timers, no XHR) ────────────────────────
// The reveal pacing itself is unit-tested in
// client/components/coach/__tests__/stream-reveal-utils.test.ts.

// ── Hook behaviour tests (fake timers + XHR mock) ─────────────────

const { mockTokenStorage, mockGetApiUrl, mockNotifyStream, mockQueryClient } =
  vi.hoisted(() => ({
    mockTokenStorage: { get: vi.fn().mockResolvedValue("test-token") },
    mockGetApiUrl: vi.fn(() => "http://localhost:3000"),
    mockNotifyStream: vi.fn(() => Promise.resolve()),
    // Only what pollUntilTurnSettled touches. The last message is the
    // user's, so the poll keeps going until the test cancels it (unmount).
    mockQueryClient: {
      refetchQueries: vi.fn(() => Promise.resolve()),
      getQueryData: vi.fn(() => [{ role: "user" }]),
    },
  }));

vi.mock("@/lib/token-storage", () => ({ tokenStorage: mockTokenStorage }));
// The "Coach replied" mark (notifyWhenAway). The real one writes the query
// cache, which the mocked queryClient above does not have.
const { mockNoteCoachReplyFinished } = vi.hoisted(() => ({
  mockNoteCoachReplyFinished: vi.fn(),
}));
vi.mock("@/hooks/useCoachUnreadReplies", () => ({
  noteCoachReplyFinished: mockNoteCoachReplyFinished,
}));
vi.mock("@/lib/query-client", () => ({
  getApiUrl: mockGetApiUrl,
  notifyIfStreamSessionExpired: mockNotifyStream,
  queryClient: mockQueryClient,
}));
// An explicit zone, not the ambient one: a test that reads the runner's own
// zone passes on a UTC CI box whether or not the header is sent.
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "America/Los_Angeles",
}));
// The hook now also imports stripCoachBlocksFenceIncremental and
// createFenceScanState (perf fix — see coach-chat-utils.ts). None of this
// file's fixtures include a coach_blocks fence, so the real strip functions
// behave identically to the old `(s) => s.trim()` stub for them; only
// filterValidBlocks stays overridden, as before.
vi.mock("@/components/coach/coach-chat-utils", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/coach/coach-chat-utils")
    >();
  return {
    ...actual,
    filterValidBlocks: (arr: unknown[]) => arr,
  };
});

/**
 * MockXHR is a plain object that the hook will receive as the XHR instance.
 * We return this same object from the XMLHttpRequest constructor so that
 * test helpers (emit, complete) operate on the exact object the hook wired.
 */
class MockXHR {
  readyState = 0;
  responseText = "";
  status = 200;
  timeout = 0;
  onreadystatechange: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onload: (() => void) | null = null;
  sentBody: string | null = null;
  aborted = false;
  headers: Record<string, string> = {};

  open = vi.fn();
  setRequestHeader = vi.fn((k: string, v: string) => (this.headers[k] = v));
  send = vi.fn((body: string) => {
    this.sentBody = body;
    this.readyState = 1;
  });
  // RN's abort() (XMLHttpRequest.js `abort`) zeroes status, then dispatches
  // readystatechange at DONE before `abort`. Model it, or a hook that treats
  // any readyState 4 as a finish passes here and misfires on device.
  abort = vi.fn(() => {
    this.aborted = true;
    if (this.readyState === 0 || this.readyState === 4) return;
    this.status = 0;
    this.responseText = "";
    this.readyState = 4;
    this.onreadystatechange?.();
  });

  /** Simulate an SSE event arriving from the server. */
  emit(payload: object) {
    this.responseText += `data: ${JSON.stringify(payload)}\n\n`;
    this.readyState = 3;
    this.onreadystatechange?.();
  }

  /** Simulate a raw network chunk — may end mid-line, as TCP can split. */
  emitRaw(chunk: string) {
    this.responseText += chunk;
    this.readyState = 3;
    this.onreadystatechange?.();
  }

  /** Simulate the connection completing cleanly: readystatechange, then load. */
  complete() {
    this.readyState = 4;
    this.status = 200;
    this.onreadystatechange?.();
    this.onload?.();
  }

  /**
   * Simulate a native failure after headers arrived, in RN's order
   * (`__didCompleteResponse` → `setReadyState(DONE)`): the response text is
   * replaced by the error string, status stays 200, readystatechange fires
   * FIRST, and only then `timeout` or `error`. No `load`.
   */
  private failNatively(kind: "timeout" | "error") {
    this.responseText = kind === "timeout" ? "timed out" : "network lost";
    this.readyState = 4;
    this.onreadystatechange?.();
    if (kind === "timeout") this.ontimeout?.();
    else this.onerror?.();
  }

  fireTimeout() {
    this.failNatively("timeout");
  }

  fireNetworkError() {
    this.failNatively("error");
  }
}

let mockXhr: MockXHR;

beforeEach(() => {
  vi.useFakeTimers();
  mockXhr = new MockXHR();
  // Return the SAME mockXhr instance from the constructor so hooks wire up
  // their event handlers on the same object our helpers call emit() on.
  const instance = mockXhr;
  vi.stubGlobal(
    "XMLHttpRequest",

    // `this: any` required — jsdom's XHR interface can't be matched structurally
    function (this: any) {
      return instance;
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setupHook() {
  const onDone = vi.fn();
  const onError = vi.fn();
  const { useCoachStream } = await import("../useCoachStream");
  const { result } = renderHook(() => useCoachStream({ onDone, onError }));
  return { result, onDone, onError };
}

/**
 * Call startStream and flush the internal tokenStorage.get() promise so the
 * XHR is fully wired before we emit events.
 */
async function startAndFlush(result: { current: UseCoachStreamReturn }) {
  await act(async () => {
    result.current.startStream(1, "test");
    // Flush the tokenStorage.get() microtask so xhr is set up
    await Promise.resolve();
  });
}

describe("useCoachStream hold gate", () => {
  it("does not render content before 700ms even if buffer fills instantly", async () => {
    const { result } = await setupHook();

    await startAndFlush(result);

    // Server sends content immediately
    act(() => {
      mockXhr.emit({ content: "Hello world" });
    });

    // Advance 600ms — hold gate not elapsed
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(result.current.streamingContent).toBe("");

    // Advance past the gate
    act(() => {
      vi.advanceTimersByTime(200);
    }); // total 800ms
    expect(result.current.streamingContent.length).toBeGreaterThan(0);
  });
});

describe("useCoachStream reveal pacing", () => {
  it("reveals whole words, gradually, never cutting a finished word", async () => {
    const { result } = await setupHook();

    await startAndFlush(result);
    const text = "steady words arrive ".repeat(10); // 200 chars
    act(() => {
      mockXhr.emit({ content: text });
    });

    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 5);
    });
    const shown = result.current.streamingContent;

    // Some text is up, but not the whole reply in a quarter second.
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(text.length / 2);
    // It stops at a word boundary: the next unshown char is whitespace.
    expect(text.startsWith(shown)).toBe(true);
    expect(/\s/.test(text.charAt(shown.length))).toBe(true);
  });

  it("finishes the whole reply and calls onDone", async () => {
    const { result, onDone } = await setupHook();

    await startAndFlush(result);
    const text = "steady words arrive ".repeat(10).trim();
    act(() => {
      mockXhr.emit({ content: text });
      mockXhr.emit({ done: true });
    });

    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + 10_000);
    });
    expect(onDone).toHaveBeenCalledWith(text, undefined);
    expect(result.current.isStreaming).toBe(false);
  });
});

describe("useCoachStream paced steps (show-the-work spec 2026-11-09)", () => {
  it("steps hold the reveal until each has shown 1000 ms", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ step: "A" });
      mockXhr.emit({ step: "B" });
      mockXhr.emit({ content: "Hi there " });
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.statusText).toBe("A");
    act(() => {
      vi.advanceTimersByTime(1000); // t = 1100
    });
    expect(result.current.statusText).toBe("B");
    act(() => {
      vi.advanceTimersByTime(800); // t = 1900: B has not had its full second
    });
    expect(result.current.streamingContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(400); // t = 2300
    });
    expect(result.current.streamingContent).not.toBe("");
    expect(result.current.statusText).toBe("");
  });

  it("keeps a step's tool with its words, and lets go of both", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    const now = () => {
      const { status, tool } = result.current.textStore.get();
      return [status, tool];
    };
    act(() => {
      mockXhr.emit({ step: "A", tool: "get_pantry_items" });
      mockXhr.emit({ status: "plain" });
      // An older server, and one that sends something else.
      mockXhr.emit({ step: "B" });
      mockXhr.emit({ step: "C", tool: 7 });
      mockXhr.emit({ content: "Hi there " });
    });
    act(() => void vi.advanceTimersByTime(100));
    expect(now()).toEqual(["A", "get_pantry_items"]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(now()).toEqual(["B", null]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(now()).toEqual(["C", null]);
    act(() => void vi.advanceTimersByTime(1500));
    expect(now()).toEqual(["", null]);
  });

  it("with no steps, text starts after the 700 ms gate as before", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi there " });
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(result.current.streamingContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current.streamingContent).not.toBe("");
  });

  it("a step after text started shows under the text and does not pause it", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Let me see what fits your day today. " });
    });
    act(() => {
      vi.advanceTimersByTime(800);
    });
    const before = result.current.streamingContent;
    expect(before).not.toBe("");
    act(() => {
      mockXhr.emit({ step: "Checking your pantry…" });
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current.statusText).toBe("Checking your pantry…");
    expect(result.current.streamingContent.length).toBeGreaterThan(
      before.length,
    );
  });

  it("late steps each get their full second before the reply finishes", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Let me see. " });
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    act(() => {
      mockXhr.emit({ step: "A" });
      mockXhr.emit({ step: "B" });
      mockXhr.emit({ content: "Done. " });
      mockXhr.emit({ done: true });
    });
    const seen: string[] = [];
    for (let t = 0; t < 4000 && result.current.isStreaming; t += 50) {
      act(() => {
        vi.advanceTimersByTime(50);
      });
      if (
        result.current.statusText &&
        !seen.includes(result.current.statusText)
      )
        seen.push(result.current.statusText);
      if (result.current.statusText === "B" && t < 1900) {
        expect(result.current.isStreaming).toBe(true);
      }
    }
    expect(seen).toEqual(["A", "B"]);
    expect(result.current.isStreaming).toBe(false);
  });

  it("a reply with steps and no text still plays every step before it ends", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ step: "A" });
      mockXhr.emit({ done: true });
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.isStreaming).toBe(true);
    expect(result.current.statusText).toBe("A");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.isStreaming).toBe(false);
  });

  it("status events are ignored once a step arrived", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ status: "Checking your pantry…" });
      mockXhr.emit({ step: "A" });
      mockXhr.emit({ status: "Looking up nutrition…" });
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.statusText).toBe("A");
  });

  it("an error while steps are queued clears the line", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ step: "A" });
      mockXhr.emit({ step: "B" });
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.statusText).toBe("A");
    act(() => {
      mockXhr.emit({ error: "Response timeout" });
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.statusText).toBe("");
  });
});

describe("useCoachStream status text", () => {
  it("shows 'Thinking…' immediately on startStream", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    expect(result.current.statusText).toBe("Thinking…");
  });

  it("updates statusText when data.status event arrives", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ status: "Checking your pantry…" });
    });
    expect(result.current.statusText).toBe("Checking your pantry…");
  });

  it("clears statusText when first char drains", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hello" });
    });

    expect(result.current.statusText).toBe("Thinking…");

    act(() => {
      vi.advanceTimersByTime(TAIL_SHOWN_MS);
    });
    expect(result.current.statusText).toBe("");
  });

  it("does not update statusText after first char has drained", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hello" });
    });

    // Drain the first char
    act(() => {
      vi.advanceTimersByTime(TAIL_SHOWN_MS);
    });
    expect(result.current.statusText).toBe("");

    // Late-arriving status event — should NOT update statusText
    act(() => {
      mockXhr.emit({ status: "Working on it…" });
    });
    expect(result.current.statusText).toBe("");
  });
});

describe("useCoachStream abort", () => {
  it("sets isStreaming false and clears content after abortStream", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    expect(result.current.isStreaming).toBe(true);

    act(() => {
      result.current.abortStream();
    });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.streamingContent).toBe("");
    expect(result.current.statusText).toBe("");
    expect(mockXhr.abort).toHaveBeenCalled();
  });
});

// P3-2026-09-24: most of this hook's internal state (buffer, accumulated
// text, xhrRef, timers) is a single shared slot, not per-request, so an
// overlapping startStream call is refused outright rather than tracking a
// second in-flight XHR (the same-instance XHR mock below can't distinguish
// two different XHR objects, so these assert via call counts instead).
describe("useCoachStream overlapping starts", () => {
  it("refuses a second startStream while one is already in flight", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    expect(mockXhr.open).toHaveBeenCalledTimes(1);
    expect(mockXhr.send).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.startStream(2, "second message");
      await Promise.resolve();
    });

    // No second request was opened or sent.
    expect(mockXhr.open).toHaveBeenCalledTimes(1);
    expect(mockXhr.send).toHaveBeenCalledTimes(1);
  });

  it("abortStream still reaches the original in-flight XHR after a refused overlap", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    await act(async () => {
      result.current.startStream(2, "second message");
      await Promise.resolve();
    });

    act(() => {
      result.current.abortStream();
    });

    expect(mockXhr.abort).toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(false);
  });

  // The token read is async: an abort (or unmount) that lands while it is
  // still pending must stop its continuation from sending a request later —
  // otherwise it races the next startStream, reopening the overlap above.
  function deferToken() {
    let resolve!: (token: string) => void;
    mockTokenStorage.get.mockImplementationOnce(
      () => new Promise<string>((r) => (resolve = r)),
    );
    return (token = "test-token") => resolve(token);
  }

  it("does not send a request when aborted before the token read resolves", async () => {
    const { result } = await setupHook();
    const resolveToken = deferToken();

    act(() => {
      result.current.startStream(1, "first");
    });
    act(() => {
      result.current.abortStream();
    });
    await act(async () => {
      resolveToken();
      await Promise.resolve();
    });

    expect(mockXhr.open).not.toHaveBeenCalled();
    expect(mockXhr.send).not.toHaveBeenCalled();
  });

  it("sends only the new stream's request after an abort-then-restart during the token read", async () => {
    const { result } = await setupHook();
    const resolveFirst = deferToken();
    const resolveSecond = deferToken();

    act(() => {
      result.current.startStream(1, "first");
    });
    act(() => {
      result.current.abortStream();
    });
    act(() => {
      result.current.startStream(2, "second");
    });
    await act(async () => {
      resolveFirst();
      resolveSecond();
      await Promise.resolve();
    });

    expect(mockXhr.open).toHaveBeenCalledTimes(1);
    expect(mockXhr.open.mock.calls[0][1]).toContain("/conversations/2/");
    expect(mockXhr.send).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale token-read failure from an aborted stream while a new one runs", async () => {
    const { result, onError } = await setupHook();
    let rejectFirst!: (err: Error) => void;
    mockTokenStorage.get.mockImplementationOnce(
      () => new Promise<string>((_, reject) => (rejectFirst = reject)),
    );
    deferToken(); // the second stream's read stays pending

    act(() => {
      result.current.startStream(1, "first");
    });
    act(() => {
      result.current.abortStream();
    });
    act(() => {
      result.current.startStream(2, "second");
    });
    await act(async () => {
      rejectFirst(new Error("keychain locked"));
      await Promise.resolve();
    });

    expect(onError).not.toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(true);
  });

  it("does not send a request when unmounted before the token read resolves", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    const { useCoachStream } = await import("../useCoachStream");
    const { result, unmount } = renderHook(() =>
      useCoachStream({ onDone, onError }),
    );
    const resolveToken = deferToken();

    act(() => {
      result.current.startStream(1, "first");
    });
    unmount();
    await act(async () => {
      resolveToken();
      await Promise.resolve();
    });

    expect(mockXhr.send).not.toHaveBeenCalled();
  });

  it("allows a new stream to start once the first one has finished", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 5);
    });
    expect(result.current.isStreaming).toBe(false);
    expect(mockXhr.open).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.startStream(2, "second message");
      await Promise.resolve();
    });

    expect(mockXhr.open).toHaveBeenCalledTimes(2);
  });
});

// P3-2026-09-26: fail() is defined per-startStream-call and reads `settled`
// (a per-call flag) but, before this fix, never checked whether its OWN
// epoch was still current. abortStream's synthetic onreadystatechange (from
// its own xhr.abort()) clears responseText/status first, so it never called
// fail — but a genuinely late native event landing on the same (not yet
// reassigned) xhr handlers after abortStream would have, against whatever
// stream is current now.
describe("useCoachStream fail() epoch guard", () => {
  it("ignores a very late native error event on an already-aborted stream", async () => {
    const { result, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      result.current.abortStream();
    });

    // A late native failure on the (not yet reassigned) xhr handlers.
    // `settled` was never set true by the abort itself, so without the
    // epoch guard this would still call fail() and report an error.
    act(() => {
      mockXhr.fireNetworkError();
    });

    expect(onError).not.toHaveBeenCalled();
  });
});

describe("useCoachStream onDone", () => {
  it("calls onDone with full text after buffer drains", async () => {
    const { result, onDone } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });

    // Advance past hold gate and drain all 2 chars
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 5);
    });

    expect(onDone).toHaveBeenCalledWith("Hi", undefined);
    expect(result.current.isStreaming).toBe(false);
  });

  it("keeps an event whose line is split across two network chunks", async () => {
    const { result, onDone } = await setupHook();
    await startAndFlush(result);

    const line = `data: ${JSON.stringify({ content: "Hello" })}\n\n`;
    const cut = line.indexOf("Hel") + 2;
    act(() => {
      mockXhr.emit({ content: "Say " });
      mockXhr.emitRaw(line.slice(0, cut));
      mockXhr.emitRaw(line.slice(cut));
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });

    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 20);
    });

    expect(onDone).toHaveBeenCalledWith("Say Hello", undefined);
  });
});

describe("useCoachStream safety_override", () => {
  it("clears streamingContent when safety_override arrives", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    // Stream some content and drain it
    act(() => {
      mockXhr.emit({ content: "unsafe content here" });
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 2);
    });
    expect(result.current.streamingContent.length).toBeGreaterThan(0);

    // Safety override arrives
    act(() => {
      mockXhr.emit({ safety_override: "Safe message." });
    });

    // streamingContent should be cleared immediately
    expect(result.current.streamingContent).toBe("");
  });

  it("drains the safe message after safety_override", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "unsafe" });
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 5);
    });

    act(() => {
      mockXhr.emit({ safety_override: "Safe." });
    });
    act(() => {
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });

    // Drain the safe message
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 10);
    });

    expect(result.current.streamingContent).toContain("Safe.");
    expect(result.current.isStreaming).toBe(false);
  });

  it("calls onDone with the safe message text, not original content", async () => {
    const { result, onDone } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "harmful advice" });
    });
    act(() => {
      mockXhr.emit({ safety_override: "I cannot help with that." });
    });
    act(() => {
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });

    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 20);
    });

    expect(onDone).toHaveBeenCalledWith(
      expect.stringContaining("I cannot help with that."),
      undefined,
    );
    expect(onDone).not.toHaveBeenCalledWith(
      expect.stringContaining("harmful advice"),
      undefined,
    );
  });
});

describe("useCoachStream request headers", () => {
  // The server anchors notebook follow-up dates and the coach's "today" in
  // the zone this header names. Without it `parseTimezone` falls back to
  // UTC, so every UTC-negative user's follow-up fires hours early.
  it("sends X-Timezone with the device timezone", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);

    expect(mockXhr.headers["X-Timezone"]).toBe("America/Los_Angeles");
  });
});

describe("useCoachStream on a runtime with no global crypto", () => {
  // Hermes (the app's JS engine) has no global `crypto`. A bare
  // `crypto.randomUUID()` threw inside startStream's `.then`, so the XHR was
  // never sent and every coach message failed with "Response interrupted" on
  // device — while this suite, running in Node, stayed green.
  it("still sends the request, with a v4 turnKey", async () => {
    vi.stubGlobal("crypto", undefined);
    const { result, onError } = await setupHook();
    await startAndFlush(result);

    expect(onError).not.toHaveBeenCalled();
    expect(mockXhr.send).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockXhr.sentBody ?? "{}") as { turnKey?: string };
    expect(body.turnKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("useCoachStream guaranteed termination", () => {
  // Before this, the hook cleared isStreaming only on a `done` event, a
  // `data.error` event, a status >= 400, or `onerror`. A stalled socket, a
  // native timeout (RN dispatches `timeout`, not `error`), or a clean close
  // without `done` left it true forever, and CoachChat.handleSend refuses to
  // send while streaming, so the user was stuck until an app restart.
  // Every cell asserts the terminal callback fired exactly ONCE: RN dispatches
  // readystatechange before timeout/error, so a hook with two terminal paths
  // double-fires while still ending with isStreaming === false.

  it("orders the ceilings: server SSE cap < inactivity < XHR timeout", () => {
    // SSE_TIMEOUT_MS (server/routes/chat.ts's own cap) is imported from
    // shared/constants/sse.ts, not hand-copied, so this assertion can't drift
    // out of sync with the server value. The server sends its own
    // `{ error: "Response timeout" }` at this cap, so on a live connection
    // that graceful error must arrive before either client ceiling fires.
    // STREAM_INACTIVITY_MS is derived from SSE_TIMEOUT_MS (see
    // useCoachStream.ts), which pins the derivation's direction here.
    expect(STREAM_INACTIVITY_MS).toBeGreaterThan(SSE_TIMEOUT_MS);
    expect(XHR_TIMEOUT_MS).toBeGreaterThan(STREAM_INACTIVITY_MS);
  });

  it("sets xhr.timeout on the request", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    expect(mockXhr.timeout).toBe(XHR_TIMEOUT_MS);
  });

  it("a native timeout mid-stream ends the stream with one error", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Partial answer" });
      mockXhr.fireTimeout();
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a network error mid-stream ends the stream with one error", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Partial answer" });
      mockXhr.fireNetworkError();
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a clean close without `done` after content ends the stream with one error", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Half an ans" });
      mockXhr.complete();
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 10);
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a clean close without `done` and no content ends the stream with one error", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.complete();
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a stalled stream is aborted after the inactivity window, which any event resets", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    // A status event counts as activity, not just content.
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS - 1);
      mockXhr.emit({ status: "Checking your pantry…" });
    });
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS - 1);
      mockXhr.emit({ content: "Here is" });
    });
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS - 1);
    });
    expect(result.current.isStreaming).toBe(true);
    expect(onError).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2);
    });

    expect(result.current.isStreaming).toBe(false);
    // The abort also dispatches readystatechange at DONE; it must not re-enter.
    expect(mockXhr.abort).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a server `data.error` followed by the clean close fires one error", async () => {
    const { result, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ error: "Response timeout" });
      mockXhr.complete();
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBe("Response timeout");
  });

  it("control: `done` then a clean close fires onDone once and no error, even after a long drain", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS * 2);
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith("Hi", undefined);
    expect(onError).not.toHaveBeenCalled();
  });

  it("abortStream fires no error, and its inactivity timer does not fire later", async () => {
    const { result, onDone, onError } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Some" });
      result.current.abortStream();
    });
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS * 2);
    });

    expect(result.current.isStreaming).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("unmount mid-stream fires no error, and its inactivity timer does not fire later", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    const { useCoachStream } = await import("../useCoachStream");
    const { result, unmount } = renderHook(() =>
      useCoachStream({ onDone, onError }),
    );
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "Some" });
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(STREAM_INACTIVITY_MS * 2);
    });

    expect(mockXhr.abort).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("useCoachStream recipe finder actions", () => {
  it("sends finderAction in the request body", async () => {
    const finderAction = {
      type: "generate" as const,
      flowId: "00000000-0000-4000-8000-000000000000",
    };
    const { result } = await setupHook();
    await act(async () => {
      result.current.startStream(7, "Generate", { finderAction });
      // Flush the tokenStorage.get() microtask so the XHR is sent.
      await Promise.resolve();
    });
    const body = JSON.parse(mockXhr.sentBody ?? "{}") as {
      content?: string;
      finderAction?: unknown;
    };
    expect(body.content).toBe("Generate");
    expect(body.finderAction).toEqual(finderAction);
  });
});

describe("useCoachStream opening brief", () => {
  it("sends the brief form in the request body", async () => {
    const { result } = await setupHook();
    await act(async () => {
      result.current.startStream(7, "It went well", { openingBrief: "full" });
      await Promise.resolve();
    });
    const body = JSON.parse(mockXhr.sentBody ?? "{}") as {
      openingBrief?: unknown;
    };
    expect(body.openingBrief).toBe("full");
  });
});

describe("useCoachStream session expiry (R22)", () => {
  it("routes an http-error response through the shared session-expiry check with the sent token", async () => {
    mockNotifyStream.mockClear();
    const { result, onError } = await setupHook();
    await startAndFlush(result);

    const body = JSON.stringify({
      error: "Token expired",
      code: "TOKEN_EXPIRED",
    });
    act(() => {
      mockXhr.status = 401;
      mockXhr.responseText = body;
      mockXhr.readyState = 4;
      mockXhr.onreadystatechange?.();
    });

    expect(mockNotifyStream).toHaveBeenCalledWith(401, body, "test-token");
    expect(onError).toHaveBeenCalledWith(`401: ${body}`, "TOKEN_EXPIRED");
  });

  it("does not run the check on a clean stream", async () => {
    mockNotifyStream.mockClear();
    const { result } = await setupHook();
    await startAndFlush(result);

    act(() => {
      mockXhr.emit({ content: "hi", done: true });
      mockXhr.complete();
    });

    expect(mockNotifyStream).not.toHaveBeenCalled();
  });
});

describe("useCoachStream offline and dead-socket guards", () => {
  const appStateChange = () => {
    const calls = vi.mocked(AppState.addEventListener).mock.calls;
    return calls[calls.length - 1][1] as (s: string) => void;
  };

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("fails promptly with the network-error copy when the device goes offline", async () => {
    const { result, onError, onDone } = await setupHook();
    await startAndFlush(result);
    act(() => {
      onlineManager.setOnline(false);
    });
    expect(onError).toHaveBeenCalledExactlyOnceWith("Network error", undefined);
    expect(onDone).not.toHaveBeenCalled();
    expect(mockXhr.abort).toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(false);
  });

  it("aborts quietly and refetches when a resume sees no bytes for 20 s", async () => {
    const { result, onError, onDone } = await setupHook();
    await startAndFlush(result);
    act(() => {
      appStateChange()("background");
      appStateChange()("active");
    });
    act(() => {
      vi.advanceTimersByTime(RESUME_DEAD_SOCKET_MS);
    });
    expect(mockXhr.abort).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    // onDone is the consumer's reconcile hook (refetch + optimistic cleanup).
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result.current.isStreaming).toBe(false);
    expect(mockQueryClient.refetchQueries).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
      exact: true,
    });
  });

  it("keeps a live socket running when a ping arrives inside the 20 s window", async () => {
    const { result, onError, onDone } = await setupHook();
    await startAndFlush(result);
    act(() => {
      appStateChange()("background");
      appStateChange()("active");
    });
    act(() => {
      vi.advanceTimersByTime(15_000);
      mockXhr.emitRaw(": ping\n\n");
    });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(mockXhr.abort).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(true);
  });
});

describe("useCoachStream — text store (audit L36)", () => {
  it("keeps the host still while the text ticks when trackText is false", async () => {
    const { useCoachStream, createStreamTextStore } = await import(
      "../useCoachStream"
    );
    expect(createStreamTextStore().get()).toEqual({
      content: "",
      status: "",
      tool: null,
      pendingSlots: [],
    });
    let still = 0;
    let followed = 0;
    const a = renderHook(() => {
      still += 1;
      return useCoachStream({ trackText: false });
    });
    const b = renderHook(() => {
      followed += 1;
      return useCoachStream({});
    });
    const [s0, f0] = [still, followed];
    act(() => {
      a.result.current.textStore.setContent("Hello");
      b.result.current.textStore.setContent("Hello");
    });
    expect(a.result.current.textStore.get().content).toBe("Hello");
    expect(still).toBe(s0);
    expect(a.result.current.streamingContent).toBe("");
    expect(followed).toBeGreaterThan(f0);
    expect(b.result.current.streamingContent).toBe("Hello");
  });
});

describe("useCoachStream pending card slots (roadmap C4)", () => {
  const cards = [
    { type: "checked_trail", items: ["today's log"] },
    { type: "day_progress" },
    { type: "quick_replies", options: [] },
  ];
  const slots = (result: { current: UseCoachStreamReturn }) =>
    result.current.textStore.get().pendingSlots;

  it("a store write that changes only the slots reaches subscribers", async () => {
    const { createStreamTextStore } = await import("../useCoachStream");
    const store = createStreamTextStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const next = ["medium"] as const;
    store.setPendingSlots(next);
    expect(store.get().pendingSlots).toBe(next);
    expect(listener).toHaveBeenCalledTimes(1);
    store.setPendingSlots(next);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("the blocks event leaves one slot per card while the text still types", async () => {
    const { result, onDone } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Here is your day so far." });
      mockXhr.emit({ blocks: cards });
    });
    expect(slots(result)).toEqual(["trail", "tall", null]);
    expect(onDone).not.toHaveBeenCalled();
  });

  // Cleared at the finish, the store write could land a render before the
  // cards and leave a frame with neither; the bubble stops drawing instead.
  it("keeps the slots through the finish and clears them when the next reply starts", async () => {
    const { result, onDone } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ blocks: cards });
      mockXhr.emit({ done: true });
      mockXhr.complete();
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 5);
    });
    expect(onDone).toHaveBeenCalledWith("Hi", cards);
    expect(slots(result)).toEqual(["trail", "tall", null]);

    await startAndFlush(result);
    expect(slots(result)).toEqual([]);
  });

  it("clears the slots on a safety replacement", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ blocks: cards });
    });
    expect(slots(result)).toHaveLength(3);
    act(() => {
      mockXhr.emit({ safety_override: "Safe message." });
    });
    expect(slots(result)).toEqual([]);
  });

  it("clears the slots on an error", async () => {
    const { result, onError } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ blocks: cards });
      mockXhr.emit({ error: "boom" });
    });
    expect(onError).toHaveBeenCalled();
    expect(slots(result)).toEqual([]);
  });

  it("clears the slots when the reply is stopped", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ blocks: cards });
    });
    act(() => {
      result.current.abortStream();
    });
    expect(slots(result)).toEqual([]);
  });

  it("a reply with only quick replies leaves no slots", async () => {
    const { result } = await setupHook();
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Hi" });
      mockXhr.emit({ blocks: [{ type: "quick_replies", options: [] }] });
    });
    expect(slots(result)).toEqual([]);
  });
});

// One coach chat, PR 2: the merged chat marks a reply that finished while the
// user was elsewhere (Coach tab dot + toast), as useSendMessage did for the
// free chat. Only a real finish of the CURRENT session's stream marks it.
describe("useCoachStream notifyWhenAway", () => {
  const appStateChange = () => {
    const calls = vi.mocked(AppState.addEventListener).mock.calls;
    return calls[calls.length - 1][1] as (s: string) => void;
  };

  beforeEach(() => {
    mockNoteCoachReplyFinished.mockClear();
    clearJobs();
  });

  // The session check re-reads the token (a promise): flush it the same way
  // in the positive control and in every negative.
  async function flushTokenReads() {
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
  }

  async function setupNotifying(notifyWhenAway?: boolean) {
    const onDone = vi.fn();
    const onError = vi.fn();
    const { useCoachStream } = await import("../useCoachStream");
    const { result, unmount } = renderHook(() =>
      useCoachStream({
        onDone,
        onError,
        ...(notifyWhenAway !== undefined && { notifyWhenAway }),
      }),
    );
    return { result, unmount, onDone, onError };
  }

  async function finishReply() {
    act(() => {
      mockXhr.emit({ content: "All done." });
      mockXhr.emit({ done: true });
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + 10_000);
    });
    await flushTokenReads();
  }

  it("marks a reply that really finished, for its conversation", async () => {
    const { result, onDone } = await setupNotifying(true);
    await startAndFlush(result);
    await finishReply();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).toHaveBeenCalledExactlyOnceWith(
      mockQueryClient,
      1,
    );
  });

  it("is off by default (the Ask Coach overlay)", async () => {
    const { result, onDone } = await setupNotifying();
    await startAndFlush(result);
    await finishReply();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark the partial a dead socket hands to onDone", async () => {
    const { result, onDone } = await setupNotifying(true);
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Half a" });
      appStateChange()("background");
      appStateChange()("active");
    });
    act(() => {
      vi.advanceTimersByTime(RESUME_DEAD_SOCKET_MS);
    });
    await flushTokenReads();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark an aborted reply", async () => {
    const { result } = await setupNotifying(true);
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Some words" });
      result.current.abortStream();
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + 10_000);
    });
    await flushTokenReads();
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark a reply aborted after `done` but before it finished showing", async () => {
    const { result, onDone } = await setupNotifying(true);
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "steady words arrive ".repeat(20) });
      mockXhr.emit({ done: true });
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + DRAIN_INTERVAL_MS * 2);
      result.current.abortStream();
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    await flushTokenReads();
    expect(onDone).not.toHaveBeenCalled();
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark a reply that ended in an error", async () => {
    const { result, onError } = await setupNotifying(true);
    await startAndFlush(result);
    act(() => {
      mockXhr.emit({ content: "Some words" });
      mockXhr.emit({ error: "boom" });
    });
    act(() => {
      vi.advanceTimersByTime(HOLD_GATE_MS + 10_000);
    });
    await flushTokenReads();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark a reply when the session changed before it finished", async () => {
    // Sent as one account; another (or nobody) is signed in by the finish.
    mockTokenStorage.get
      .mockResolvedValueOnce("test-token")
      .mockResolvedValueOnce("other-token");
    const { result, onDone } = await setupNotifying(true);
    await startAndFlush(result);
    await finishReply();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  it("does not mark a reply when the token can't be read at the finish", async () => {
    mockTokenStorage.get
      .mockResolvedValueOnce("test-token")
      .mockRejectedValueOnce(new Error("keychain locked"));
    const { result, onDone } = await setupNotifying(true);
    await startAndFlush(result);
    await finishReply();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockNoteCoachReplyFinished).not.toHaveBeenCalled();
  });

  // The pill. A reply left "answering" for ever is the worst it could do, so
  // there is a test for each way a reply ends.
  describe("the reply as a job", () => {
    const pills = () => getJobs().map((job) => `${job.state}: ${job.words}`);
    const ANSWERING = ["running: Coach is answering"];
    const FAILED = ["failed: Your Coach couldn't answer"];
    const LOST = ["failed: Connection lost. Open the chat"];
    afterEach(() => void onlineManager.setOnline(true));

    it("runs until the reply has been shown, then opens its chat", async () => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      expect(pills()).toEqual(ANSWERING);
      await finishReply();
      expect(pills()).toEqual(["ready: Your Coach answered"]);
      expect(getJobs()[0].target).toEqual({ kind: "reply", conversationId: 1 });
    });

    it("isn't one where the reply is watched as it comes", async () => {
      const { result } = await setupNotifying();
      await startAndFlush(result);
      expect(pills()).toEqual([]);
    });

    it("goes without a word when the person stops it", async () => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      act(() => result.current.abortStream());
      expect(pills()).toEqual([]);
    });

    it("goes without a word when its screen is gone", async () => {
      const { result, unmount } = await setupNotifying(true);
      await startAndFlush(result);
      unmount();
      expect(pills()).toEqual([]);
    });

    it("says so when the server reports an error", async () => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      act(() => mockXhr.emit({ error: "boom" }));
      expect(pills()).toEqual(FAILED);
      expect(getJobs()[0].target).toEqual({ kind: "reply", conversationId: 1 });
    });

    // The answer may still have been saved: the chat knows, this doesn't.
    it.each([
      [
        "the phone goes offline",
        () => void onlineManager.setOnline(false),
        LOST,
      ],
      ["the network fails", () => mockXhr.fireNetworkError(), LOST],
      ["it takes too long", () => mockXhr.fireTimeout(), LOST],
      [
        "nothing comes any more",
        () => void vi.advanceTimersByTime(STREAM_INACTIVITY_MS),
        LOST,
      ],
      ["it is closed half way", () => mockXhr.complete(), LOST],
      [
        "the server refuses it",
        () => {
          mockXhr.status = 429;
          mockXhr.responseText = "{}";
          mockXhr.readyState = 4;
          mockXhr.onreadystatechange?.();
          mockXhr.onload?.();
        },
        FAILED,
      ],
    ])("doesn't run on when %s", async (_name, end, expected) => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      act(end);
      expect(pills()).toEqual(expected);
    });

    it("isn't started twice when a second send is refused", async () => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      await startAndFlush(result);
      expect(pills()).toEqual(ANSWERING);
      await finishReply();
      expect(pills()).toEqual(["ready: Your Coach answered"]);
    });

    it("says so when the connection died while the phone was away", async () => {
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      act(() => {
        mockXhr.emit({ content: "Half a" });
        appStateChange()("background");
        appStateChange()("active");
      });
      act(() => void vi.advanceTimersByTime(RESUME_DEAD_SOCKET_MS));
      expect(pills()).toEqual(LOST);
    });

    it("says so when it couldn't be sent", async () => {
      mockTokenStorage.get.mockRejectedValueOnce(new Error("keychain locked"));
      const { result } = await setupNotifying(true);
      act(() => result.current.startStream(1, "Hello"));
      await flushTokenReads();
      expect(pills()).toEqual(FAILED);
    });

    it.each([
      ["someone else is signed in", () => Promise.resolve("other-token")],
      ["the token can't be read", () => Promise.reject(new Error("locked"))],
    ])("goes without a word when %s by the finish", async (_name, second) => {
      mockTokenStorage.get
        .mockResolvedValueOnce("test-token")
        .mockImplementationOnce(second);
      const { result } = await setupNotifying(true);
      await startAndFlush(result);
      await finishReply();
      expect(pills()).toEqual([]);
    });
  });
});
