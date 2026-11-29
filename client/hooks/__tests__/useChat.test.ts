// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { onAiSharingRequired } from "@/lib/ai-sharing-events";
import { CHAT_GENERIC_ERROR, CHAT_LIMIT_ERROR } from "@/lib/chat-error-copy";

import {
  useSendMessage,
  useChatConversations,
  useChatMessages,
  useMarkPendingRecipeTurn,
  useDeleteConversation,
  useCreateConversation,
  RECIPE_TURN_POLL_INTERVAL_MS,
  RECIPE_TURN_POLL_CAP_MS,
  CHAT_INACTIVITY_MS,
  useSaveRecipeFromChat,
} from "../useChat";
import { useCreateNotebookEntry, useUpdateNotebookEntry } from "../useNotebook";
import {
  getUnreadCoachReplyIds,
  markCoachReplyUnread,
  subscribeToCoachReplyReady,
  viewCoachConversation,
} from "../useCoachUnreadReplies";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { SSE_TIMEOUT_MS } from "@shared/constants/sse";
import { AppState } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { RESUME_DEAD_SOCKET_MS, pollUntilTurnSettled } from "@/lib/sse-xhr";

// Partial mock: a spy that calls the real poll, so the rest of this file sees
// the real behaviour and the tests below can count the calls.
vi.mock("@/lib/sse-xhr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sse-xhr")>();
  return {
    ...actual,
    pollUntilTurnSettled: vi.fn(
      (...args: Parameters<typeof actual.pollUntilTurnSettled>) =>
        actual.pollUntilTurnSettled(...args),
    ),
  };
});

const { mockApiRequest, mockGetApiUrl, mockTokenStorage, mockNotifyStream } =
  vi.hoisted(() => ({
    mockNotifyStream: vi.fn(() => Promise.resolve()),
    mockApiRequest: vi.fn(),
    mockGetApiUrl: vi.fn(() => "http://localhost:3000"),
    mockTokenStorage: {
      get: vi.fn(),
      set: vi.fn(),
      clear: vi.fn(),
      invalidateCache: vi.fn(),
    },
  }));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
  getApiUrl: () => mockGetApiUrl(),
  notifyIfStreamSessionExpired: (...args: unknown[]) =>
    mockNotifyStream(...(args as [])),
}));

vi.mock("@/lib/token-storage", () => ({
  tokenStorage: mockTokenStorage,
}));

// An explicit zone, not the ambient one: a test that reads the runner's own
// zone passes on a UTC CI box whether or not the header is sent.
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "Asia/Tokyo",
}));

// XHR mock — sendMessage uses XMLHttpRequest instead of fetch for SSE streaming
// because React Native's fetch polyfill returns response.body = null on iOS/Android.
type XHRHandler = ((ev: ProgressEvent) => unknown) | null;

// Captures the instance created by `new XMLHttpRequest()` inside sendMessage.
// Must be a class (not a vi.fn arrow factory) so it is constructable.
let xhrInstance: MockXHR;
let xhrConstructorCalls = 0;

class MockXHR {
  open = vi.fn();
  setRequestHeader = vi.fn();
  timeout = 0;
  responseText = "";
  status = 200;
  onprogress: XHRHandler = null;
  onload: XHRHandler = null;
  onerror: XHRHandler = null;
  ontimeout: XHRHandler = null;
  onabort: XHRHandler = null;
  send = vi.fn();
  // Real XHR fires `onabort` when `.abort()` is called on an in-flight
  // request — this mock does so synchronously, matching how the other
  // simulate* helpers below drive their handlers.
  abort = vi.fn(() => {
    this.onabort?.(new ProgressEvent("abort"));
  });

  constructor() {
    xhrInstance = this;
    xhrConstructorCalls++;
  }

  /** Simulate incremental SSE chunks followed by a successful onload. */
  simulateChunks(chunks: string[], status = 200) {
    this.status = status;
    let accumulated = "";
    for (const chunk of chunks) {
      accumulated += chunk;
      this.responseText = accumulated;
      this.onprogress?.(new ProgressEvent("progress"));
    }
    this.onload?.(new ProgressEvent("load"));
  }

  /** Simulate a non-2xx response with a JSON error body (no onprogress). */
  simulateErrorResponse(status: number, body: object) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.(new ProgressEvent("load"));
  }

  simulateNetworkError() {
    this.onerror?.(new ProgressEvent("error"));
  }

  simulateTimeout() {
    this.ontimeout?.(new ProgressEvent("timeout"));
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  xhrConstructorCalls = 0;
  vi.stubGlobal("XMLHttpRequest", MockXHR);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useSendMessage", () => {
  it("does nothing when conversationId is null", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSendMessage(null), { wrapper });

    await act(async () => {
      await result.current.sendMessage("hello");
    });

    expect(xhrConstructorCalls).toBe(0);
  });

  it("streams SSE content and accumulates messages", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("test-token");

    const chunks = [
      'data: {"content":"Hello"}\n',
      'data: {"content":" world"}\n',
      'data: {"done":true}\n',
    ];

    const { result } = renderHook(() => useSendMessage(42), { wrapper });

    expect(result.current.isStreaming).toBe(false);

    await act(async () => {
      const p = result.current.sendMessage("test message");
      // Flush the tokenStorage.get() microtask so XHR is created and send() called
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(chunks);
      await p;
    });

    // After streaming completes, isStreaming should be false and content cleared
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.streamingContent).toBe("");

    // Verify XHR was configured correctly
    expect(xhrInstance.open).toHaveBeenCalledWith(
      "POST",
      expect.stringContaining("/api/chat/conversations/42/messages"),
      true,
    );
    expect(xhrInstance.setRequestHeader).toHaveBeenCalledWith(
      "Content-Type",
      "application/json",
    );
    expect(xhrInstance.setRequestHeader).toHaveBeenCalledWith(
      "Authorization",
      "Bearer test-token",
    );
    expect(xhrInstance.send).toHaveBeenCalledWith(
      JSON.stringify({ content: "test message" }),
    );
  });

  it("sends request without auth header when no token", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue(null);

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("hello");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"done":true}\n']);
      await p;
    });

    const setHeaderCalls = xhrInstance.setRequestHeader.mock.calls;
    const authCall = setHeaderCalls.find(
      ([k]: string[]) => k === "Authorization",
    );
    expect(authCall).toBeUndefined();
    expect(xhrInstance.setRequestHeader).toHaveBeenCalledWith(
      "Content-Type",
      "application/json",
    );
  });

  it("sets requestError on non-ok response", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateErrorResponse(500, {
        error: "Internal Server Error",
        code: "SERVER_ERROR",
      });
      await p;
    });

    expect(result.current.isStreaming).toBe(false);
    // Static copy, never the server body (client-state.md); the code stays.
    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
    expect(result.current.requestErrorCode).toBe("SERVER_ERROR");
  });

  it("names a daily-limit refusal with static copy and exposes its code", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateErrorResponse(429, {
        error: "Daily Coach Pro message limit reached",
        code: "DAILY_LIMIT_REACHED",
      });
      await p;
    });

    expect(result.current.requestError).toBe(CHAT_LIMIT_ERROR);
    expect(result.current.requestErrorCode).toBe("DAILY_LIMIT_REACHED");
  });

  // Privacy audit H3: an account that was never asked about AI sharing is
  // asked when its first message is refused. The stream bypasses apiRequest,
  // so it has to raise the signal itself.
  it("opens the AI-sharing question when a message is refused for AI being off", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");
    const asked = vi.fn();
    const off = onAiSharingRequired(asked);

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateErrorResponse(403, {
        error: "AI features are off",
        code: "AI_SHARING_REQUIRED",
      });
      await p;
    });
    off();

    expect(asked).toHaveBeenCalledTimes(1);
    expect(result.current.requestErrorCode).toBe("AI_SHARING_REQUIRED");
  });

  it("shows static copy for a server error event mid-stream", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"error":"Response too large"}\n']);
      await p;
    });

    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
  });

  it("routes an error response through the shared session-expiry check with the sent token (R22)", async () => {
    mockNotifyStream.mockClear();
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateErrorResponse(401, {
        error: "Token expired",
        code: "TOKEN_EXPIRED",
      });
      await p;
    });

    expect(mockNotifyStream).toHaveBeenCalledWith(
      401,
      expect.stringContaining("TOKEN_EXPIRED"),
      "token",
    );
    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
  });

  it("arms the XHR timeout above the server's SSE cap, so the server's graceful timeout arrives first", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      expect(xhrInstance.timeout).toBeGreaterThan(SSE_TIMEOUT_MS);
      xhrInstance.simulateTimeout();
      await p;
    });
  });

  it("sets requestError on timeout", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateTimeout();
      await p;
    });

    expect(result.current.isStreaming).toBe(false);
    expect(result.current.requestError).toBe(
      "Request timed out. Please try again.",
    );
  });

  it("sets requestError on network error", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateNetworkError();
      await p;
    });

    expect(result.current.isStreaming).toBe(false);
    expect(result.current.requestError).toBe(
      "Network error. Please check your connection and try again.",
    );
  });

  // Coach chat audit 2026-11-24 (M23): the server saves the question before
  // it streams, so a failure mid-reply can leave a saved turn the screen has
  // not seen. Without a re-read the screen gave the draft back for a resend
  // and the conversation ended up with the question twice.
  it.each([
    ["a network error", () => xhrInstance.simulateNetworkError()],
    ["a timeout", () => xhrInstance.simulateTimeout()],
  ])(
    "re-reads the messages after %s, and reports the error only once that is done",
    async (_l, fail) => {
      const { wrapper, queryClient } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("token");
      let finishReread!: () => void;
      const keys: string[] = [];
      const invalidate = vi
        .spyOn(queryClient, "invalidateQueries")
        .mockImplementation((filters) => {
          keys.push(JSON.stringify(filters?.queryKey));
          return new Promise<void>((resolve) => (finishReread = resolve));
        });

      const { result } = renderHook(() => useSendMessage(1), { wrapper });
      let p!: Promise<void>;
      await act(async () => {
        p = result.current.sendMessage("test");
        await Promise.resolve();
        await Promise.resolve();
        fail();
        await Promise.resolve();
        await Promise.resolve();
      });

      // The re-read is under way and the error has not been reported yet.
      expect(keys).toContain('["/api/chat/conversations/1/messages"]');
      expect(result.current.requestError).toBeNull();
      expect(result.current.isStreaming).toBe(true);

      await act(async () => {
        finishReread();
        await p;
      });
      expect(result.current.requestError).not.toBeNull();
      expect(result.current.isStreaming).toBe(false);
      invalidate.mockRestore();
    },
  );

  it("does not wait forever for that re-read (it can pause while offline)", async () => {
    vi.useFakeTimers();
    try {
      const { wrapper, queryClient } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("token");
      const invalidate = vi
        .spyOn(queryClient, "invalidateQueries")
        .mockImplementation(() => new Promise<void>(() => undefined));

      const { result } = renderHook(() => useSendMessage(1), { wrapper });
      let settled = false;
      await act(async () => {
        const p = result.current.sendMessage("test").then(() => {
          settled = true;
        });
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.simulateNetworkError();
        await vi.advanceTimersByTimeAsync(5000);
        await p;
      });

      expect(settled).toBe(true);
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.requestError).toBe(
        "Network error. Please check your connection and try again.",
      );
      invalidate.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  // Coach chat audit 2026-11-24 (L38): a clean close before the first token
  // used to be silent: no reply, no error, no re-read.
  it("treats a clean close with no reply and no done as an interrupted reply", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"status":"Thinking"}\n']);
      await p;
    });

    expect(result.current.streamError).toBe(true);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
    });
    invalidate.mockRestore();
  });

  // The server may still be writing a reply cut before its first token, so
  // one re-read can come too early: keep polling until the turn settles.
  it("polls the conversation's messages once after a clean close with no tokens", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"status":"Thinking"}\n']);
      await p;
    });

    expect(vi.mocked(pollUntilTurnSettled)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pollUntilTurnSettled)).toHaveBeenCalledWith(
      expect.anything(),
      ["/api/chat/conversations/1/messages"],
    );
  });

  it("does not poll after a server-sent error", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"error":"x"}\n']);
      await p;
    });

    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
    expect(vi.mocked(pollUntilTurnSettled)).not.toHaveBeenCalled();
  });

  it("a server-sent error with no reply is reported once, not also as interrupted", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"error":"x"}\n']);
      await p;
    });

    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
    expect(result.current.streamError).toBe(false);
  });

  it("sets requestError on application-level error from SSE stream", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const chunks = [
      'data: {"content":"partial"}\n',
      'data: {"error":"Rate limit exceeded"}\n',
    ];

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(chunks);
      await p;
    });

    expect(result.current.isStreaming).toBe(false);
    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);
  });

  it("invalidates query cache when done signal received", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    mockTokenStorage.get.mockResolvedValue("token");

    const chunks = ['data: {"content":"response"}\n', 'data: {"done":true}\n'];

    const { result } = renderHook(() => useSendMessage(5), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(chunks);
      await p;
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/5/messages"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations"],
    });
  });

  // P2-2026-09-24: recipe/remix generation keeps running and saves
  // server-side after the client leaves (finish-and-save policy), so an
  // intentional abort (unmount, navigating away) must mark the conversation
  // stale rather than silently skip invalidation — the OLD behavior, back
  // when the server also stopped on disconnect and there was nothing new to
  // fetch. `refetchType: "none"` defers the refetch instead of racing the
  // server's still-in-flight write (same pattern as CoachOverlayContent /
  // CoachChat, #1060).
  it("marks queries stale (not refetch) when the stream is intentionally aborted", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(9), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      // Flush the tokenStorage.get() microtask so the XHR exists to abort.
      await Promise.resolve();
      await Promise.resolve();
      result.current.abortStream();
      await p;
    });

    expect(xhrInstance.abort).toHaveBeenCalledOnce();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/9/messages"],
      refetchType: "none",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations"],
      refetchType: "none",
    });
    // Aborting is not a stream error — no error bubble should show.
    expect(result.current.streamError).toBe(false);
  });

  it("abortStream is a no-op when no stream is in flight", () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    expect(() => result.current.abortStream()).not.toThrow();
  });

  // P3-2026-09-26: sendMessage's token read (`await tokenStorage.get()`) is
  // async, same shape as useCoachStream's startStream. An abort/unmount
  // that lands while it is still pending must stop its continuation from
  // sending an orphaned request later — see useCoachStream's own
  // "overlapping starts" describe block for the precedent this mirrors.
  describe("token-read epoch guard", () => {
    function deferToken() {
      let resolve!: (token: string | null) => void;
      mockTokenStorage.get.mockImplementationOnce(
        () => new Promise<string | null>((r) => (resolve = r)),
      );
      return (token: string | null = "test-token") => resolve(token);
    }

    it("does not send a request when aborted before the token read resolves", async () => {
      const { wrapper } = createQueryWrapper();
      const { result } = renderHook(() => useSendMessage(1), { wrapper });
      const resolveToken = deferToken();

      act(() => {
        void result.current.sendMessage("first");
      });
      act(() => {
        result.current.abortStream();
      });
      await act(async () => {
        resolveToken();
        await Promise.resolve();
      });

      expect(xhrConstructorCalls).toBe(0);
      expect(result.current.isStreaming).toBe(false);
    });

    it("sends only the new stream's request after an abort-then-restart during the token read", async () => {
      const { wrapper } = createQueryWrapper();
      const { result } = renderHook(() => useSendMessage(1), { wrapper });
      const resolveFirst = deferToken();
      const resolveSecond = deferToken();

      act(() => {
        void result.current.sendMessage("first");
      });
      act(() => {
        result.current.abortStream();
      });
      act(() => {
        void result.current.sendMessage("second");
      });
      await act(async () => {
        resolveFirst();
        resolveSecond();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(xhrConstructorCalls).toBe(1);
      expect(xhrInstance.send).toHaveBeenCalledWith(
        JSON.stringify({ content: "second" }),
      );
    });

    it("ignores a stale token-read failure from an aborted send while a new one runs", async () => {
      const { wrapper } = createQueryWrapper();
      const { result } = renderHook(() => useSendMessage(1), { wrapper });
      let rejectFirst!: (err: Error) => void;
      mockTokenStorage.get.mockImplementationOnce(
        () => new Promise<string | null>((_, reject) => (rejectFirst = reject)),
      );
      const resolveSecond = deferToken(); // the second send's read stays pending

      act(() => {
        void result.current.sendMessage("first");
      });
      act(() => {
        result.current.abortStream();
      });
      act(() => {
        void result.current.sendMessage("second");
      });
      await act(async () => {
        rejectFirst(new Error("keychain locked"));
        await Promise.resolve();
      });

      expect(result.current.requestError).toBeNull();
      expect(result.current.isStreaming).toBe(true);

      // Let the second (current) send finish cleanly.
      await act(async () => {
        resolveSecond();
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.simulateChunks(['data: {"done":true}\n']);
      });
      expect(result.current.isStreaming).toBe(false);
    });

    it("does not send a request when unmounted before the token read resolves", async () => {
      const { wrapper } = createQueryWrapper();
      const { result, unmount } = renderHook(() => useSendMessage(1), {
        wrapper,
      });
      const resolveToken = deferToken();

      act(() => {
        void result.current.sendMessage("first");
      });
      unmount();
      await act(async () => {
        resolveToken();
        await Promise.resolve();
      });

      expect(xhrConstructorCalls).toBe(0);
    });

    // User ruling 2026-09-29: leaving a chat mid-reply keeps the reply
    // running, so the full answer is there on return (ChatScreen never aborts
    // on unmount; the screens that do call abortStream in their own cleanup).
    // Unmount only stops a send that has not been sent yet (the case above).
    it("keeps an already-sent reply running when unmounted, and refreshes the conversation when it finishes", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      mockTokenStorage.get.mockResolvedValue("token");
      const { result, unmount } = renderHook(() => useSendMessage(5), {
        wrapper,
      });

      let p!: Promise<void>;
      await act(async () => {
        p = result.current.sendMessage("hello");
        await Promise.resolve();
        await Promise.resolve();
      });
      const xhr = xhrInstance;
      expect(xhrConstructorCalls).toBe(1);

      unmount();
      expect(xhr.abort).not.toHaveBeenCalled();

      await act(async () => {
        xhr.simulateChunks([
          'data: {"content":"Hi"}\n',
          'data: {"done":true}\n',
        ]);
        await p;
      });

      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/chat/conversations/5/messages"],
      });
    });

    // AC2: the harder case — abortStream() on an ALREADY in-flight XHR
    // (token read already resolved, xhr created and sent), then an
    // immediate same-tick restart. This is what the finally block's
    // "ownership-scoped" epoch gate exists for: without it, the first
    // call's finally (which runs asynchronously once its aborted XHR
    // settles) would unconditionally tear down the second call's
    // just-started state.
    it("restarts cleanly after aborting an already-in-flight XHR in the same tick", async () => {
      const { wrapper } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("token");

      const { result } = renderHook(() => useSendMessage(1), { wrapper });

      let p1!: Promise<void>;
      await act(async () => {
        p1 = result.current.sendMessage("first");
        // Flush the tokenStorage.get() microtask so the first XHR is created.
        await Promise.resolve();
        await Promise.resolve();
      });
      const firstXhr = xhrInstance;
      expect(xhrConstructorCalls).toBe(1);

      let p2!: Promise<void>;
      act(() => {
        // Synchronously resets isStreamingRef, so the restart below (same
        // tick) is accepted rather than refused by the overlap guard.
        result.current.abortStream();
      });
      act(() => {
        p2 = result.current.sendMessage("second");
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(firstXhr.abort).toHaveBeenCalledOnce();
      expect(xhrConstructorCalls).toBe(2);
      const secondXhr = xhrInstance;
      expect(secondXhr).not.toBe(firstXhr);
      expect(secondXhr.send).toHaveBeenCalledWith(
        JSON.stringify({ content: "second" }),
      );

      // The aborted first call has settled (its XHR fired onabort) while the
      // second is still in flight. Its `finally` must not tear down the
      // second call's state: this is what pins the ownership-scoped epoch
      // gate in useSendMessage's finally (an unconditional reset there turns
      // isStreaming false here).
      await act(async () => {
        await p1;
      });
      expect(result.current.isStreaming).toBe(true);

      await act(async () => {
        secondXhr.simulateChunks(['data: {"done":true}\n']);
        await p2;
      });

      expect(result.current.isStreaming).toBe(false);
    });
  });

  // P3-2026-09-24: xhrRef/isStreamingRef are single-slot state on this hook
  // instance. Before the fix, a second overlapping sendMessage call
  // overwrote xhrRef with the newer XHR, orphaning the first — abortStream
  // could then only ever reach the LAST call, and the first request's own
  // `finally` unconditionally nulled xhrRef out from under the second.
  it("refuses an overlapping sendMessage while one is already in flight, so abortStream still reaches the original request", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    let firstXhr!: MockXHR;
    let p1!: Promise<void>;
    let p2!: Promise<void>;

    await act(async () => {
      p1 = result.current.sendMessage("first");
      // Flush the tokenStorage.get() microtask so the first XHR is created.
      await Promise.resolve();
      await Promise.resolve();
      firstXhr = xhrInstance;
      const callsAfterFirst = xhrConstructorCalls;

      // Second call while the first is still streaming — must be refused:
      // no second XHR, no state reset for the in-flight request.
      p2 = result.current.sendMessage("second");
      await Promise.resolve();
      await Promise.resolve();

      expect(xhrConstructorCalls).toBe(callsAfterFirst);
      expect(xhrInstance).toBe(firstXhr);

      // abortStream reaches the ONLY (original) in-flight request.
      result.current.abortStream();
      expect(firstXhr.abort).toHaveBeenCalledOnce();

      await p1;
      await p2;
    });

    expect(result.current.isStreaming).toBe(false);
  });

  it("silently ignores incomplete JSON chunks", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    // Simulate a JSON payload split across two onprogress deliveries.
    // The SSE buffer reassembles lines before passing them to JSON.parse.
    const chunks = [
      'data: {"content":"ok"}\ndata: {"conten',
      't":"split"}\ndata: {"done":true}\n',
    ];

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(chunks);
      await p;
    });

    expect(result.current.isStreaming).toBe(false);
  });

  it("clears requestError at the start of the next sendMessage call", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("token");

    const { result } = renderHook(() => useSendMessage(1), { wrapper });

    // First send — produces an error
    await act(async () => {
      const p = result.current.sendMessage("first");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateErrorResponse(429, { error: "Rate limit exceeded" });
      await p;
    });

    expect(result.current.requestError).toBe(CHAT_GENERIC_ERROR);

    // Second send — requestError is cleared at the top of sendMessage before any
    // network activity. After a successful second send it must remain null.
    await act(async () => {
      const p = result.current.sendMessage("retry");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"done":true}\n']);
      await p;
    });

    expect(result.current.requestError).toBeNull();
  });

  describe("safety_override event", () => {
    it("replaces the streamed text and drops the streamed recipe card", async () => {
      vi.useFakeTimers();
      try {
        const { wrapper } = createQueryWrapper();
        mockTokenStorage.get.mockResolvedValue("t");
        const { result } = renderHook(() => useSendMessage(42), { wrapper });
        let p!: Promise<void>;
        await act(async () => {
          p = result.current.sendMessage("extreme plan");
          await Promise.resolve();
          await Promise.resolve();
          xhrInstance.responseText =
            'data: {"content":"Try a 72-hour water fast."}\n' +
            `data: ${JSON.stringify({
              content: "",
              recipe: { title: "Water" },
              allergenWarning: "Potential allergens detected: x",
            })}\n`;
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
          await vi.advanceTimersByTimeAsync(20);
        });
        expect(result.current.streamingContent).toBe(
          "Try a 72-hour water fast.",
        );
        expect(result.current.streamingRecipe).not.toBeNull();

        await act(async () => {
          xhrInstance.responseText +=
            'data: {"safety_override":"Please consult a dietitian."}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
          await vi.advanceTimersByTimeAsync(20);
        });
        expect(result.current.streamingContent).toBe(
          "Please consult a dietitian.",
        );
        expect(result.current.streamingRecipe).toBeNull();
        expect(result.current.allergenWarning).toBeNull();
        expect(result.current.getStreamSnapshot()).toMatchObject({
          content: "Please consult a dietitian.",
          recipe: null,
        });

        await act(async () => {
          xhrInstance.responseText += 'data: {"done":true}\n';
          xhrInstance.onload?.(new ProgressEvent("load"));
          await vi.advanceTimersByTimeAsync(5);
          await p;
        });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("recipe finder events", () => {
    const block = {
      type: "recipe_results",
      source: "community",
      items: [],
      actions: ["generate"],
      notice: "no_matches",
      flow: {
        flowId: "00000000-0000-4000-8000-000000000000",
        stage: "results",
        request: "x",
        query: { q: "x" },
        round: 0,
        shownIds: [],
      },
    };

    it("sends finderAction in the body", async () => {
      const { wrapper } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("t");
      const { result } = renderHook(() => useSendMessage(42), { wrapper });
      const finderAction = {
        type: "generate" as const,
        flowId: "00000000-0000-4000-8000-000000000000",
      };
      await act(async () => {
        const p = result.current.sendMessage("Generate", undefined, undefined, {
          finderAction,
        });
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.simulateChunks(['data: {"done":true}\n']);
        await p;
      });
      expect(xhrInstance.send).toHaveBeenCalledWith(
        JSON.stringify({ content: "Generate", finderAction }),
      );
    });

    it("sends the opening brief form in the body", async () => {
      const { wrapper } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("t");
      const { result } = renderHook(() => useSendMessage(42), { wrapper });
      await act(async () => {
        const p = result.current.sendMessage("Hello", undefined, 99, {
          openingBrief: "full",
        });
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.simulateChunks(['data: {"done":true}\n']);
        await p;
      });
      expect(xhrInstance.send).toHaveBeenCalledWith(
        JSON.stringify({ content: "Hello", openingBrief: "full" }),
      );
    });

    it("exposes progress text and the finder block while streaming, then clears them", async () => {
      const { wrapper } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("t");
      const { result } = renderHook(() => useSendMessage(42), { wrapper });
      let p!: Promise<void>;
      await act(async () => {
        p = result.current.sendMessage("Mediterranean");
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.responseText =
          'data: {"status":"Searching community recipes…"}\n';
        xhrInstance.onprogress?.(new ProgressEvent("progress"));
      });
      expect(result.current.streamingStatus).toBe(
        "Searching community recipes…",
      );
      await act(async () => {
        xhrInstance.responseText += `data: ${JSON.stringify({ finder: block })}\n`;
        xhrInstance.onprogress?.(new ProgressEvent("progress"));
      });
      expect(result.current.streamingFinder).toEqual(block);
      await act(async () => {
        xhrInstance.responseText += 'data: {"done":true}\n';
        xhrInstance.onload?.(new ProgressEvent("load"));
        await p;
      });
      expect(result.current.streamingFinder).toBeNull();
      expect(result.current.streamingStatus).toBeNull();
    });

    it("a finder event's content shows when done arrives in the same chunk (onprogress path)", async () => {
      // Fake timers: the 16 ms flush timer can never fire, so only the
      // done-flush can publish the content.
      vi.useFakeTimers();
      try {
        const { wrapper } = createQueryWrapper();
        mockTokenStorage.get.mockResolvedValue("t");
        const { result } = renderHook(() => useSendMessage(42), { wrapper });
        let p!: Promise<void>;
        await act(async () => {
          p = result.current.sendMessage("spaghetti");
          await Promise.resolve();
          await Promise.resolve();
          xhrInstance.responseText =
            `data: ${JSON.stringify({ finder: block, content: "Want a recipe?" })}\n` +
            'data: {"done":true}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
        });
        expect(result.current.isStreaming).toBe(true);
        expect(result.current.streamingContent).toBe("Want a recipe?");
        expect(result.current.streamingFinder).toEqual(block);
        await act(async () => {
          xhrInstance.onload?.(new ProgressEvent("load"));
          await vi.advanceTimersByTimeAsync(5);
          await p;
        });
      } finally {
        vi.useRealTimers();
      }
    });

    // On the onload-only path the done-flush and the `finally` clear land in
    // one React batch, so no render need ever see the content while
    // streaming. The pending-bubble bridge reads this snapshot at the stream
    // end instead, so it does not depend on such a render happening.
    it("a finder event's content and block are in the stream snapshot when the whole body arrives only in onload", async () => {
      vi.useFakeTimers();
      try {
        const { wrapper } = createQueryWrapper();
        mockTokenStorage.get.mockResolvedValue("t");
        const { result } = renderHook(() => useSendMessage(42), { wrapper });
        let p!: Promise<void>;
        await act(async () => {
          p = result.current.sendMessage("spaghetti");
          await Promise.resolve();
          await Promise.resolve();
        });
        await act(async () => {
          xhrInstance.responseText =
            `data: ${JSON.stringify({ finder: block, content: "Want a recipe?" })}\n` +
            'data: {"done":true}\n';
          xhrInstance.onload?.(new ProgressEvent("load"));
          await p;
        });
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.streamingContent).toBe("");
        expect(result.current.streamingFinder).toBeNull();
        expect(result.current.getStreamSnapshot()).toEqual({
          content: "Want a recipe?",
          recipe: null,
          finder: block,
        });

        // The next send starts from an empty snapshot.
        await act(async () => {
          void result.current.sendMessage("again");
          await Promise.resolve();
        });
        expect(result.current.getStreamSnapshot()).toEqual({
          content: "",
          recipe: null,
          finder: null,
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it("an aborted stream's pending publish timer does not publish into the next stream", async () => {
      vi.useFakeTimers();
      try {
        const { wrapper } = createQueryWrapper();
        mockTokenStorage.get.mockResolvedValue("t");
        const { result } = renderHook(() => useSendMessage(42), { wrapper });
        await act(async () => {
          void result.current.sendMessage("first");
          await Promise.resolve();
          await Promise.resolve();
        });
        // Stream A's content arms its 16 ms publish timer.
        await act(async () => {
          xhrInstance.responseText = 'data: {"content":"Old reply"}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
        });
        act(() => {
          result.current.abortStream();
        });
        await act(async () => {
          void result.current.sendMessage("second");
          await Promise.resolve();
          await Promise.resolve();
        });
        // Stream B's first content, 10 ms in: its own timer fires at 26 ms.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10);
          xhrInstance.responseText = 'data: {"content":"New reply"}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
        });
        // A's timer (16 ms) fires now. It belongs to an aborted stream and
        // must not publish anything into B.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(7);
        });
        expect(result.current.isStreaming).toBe(true);
        expect(result.current.streamingContent).toBe("");
        // B's own timer still publishes B's content.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10);
        });
        expect(result.current.streamingContent).toBe("New reply");
      } finally {
        vi.useRealTimers();
      }
    });

    it("an ordinary streamed text reply still publishes on the timer and clears at the end", async () => {
      vi.useFakeTimers();
      try {
        const { wrapper } = createQueryWrapper();
        mockTokenStorage.get.mockResolvedValue("t");
        const { result } = renderHook(() => useSendMessage(42), { wrapper });
        let p!: Promise<void>;
        await act(async () => {
          p = result.current.sendMessage("hi");
          await Promise.resolve();
          await Promise.resolve();
          xhrInstance.responseText = 'data: {"content":"Hel"}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
        });
        expect(result.current.streamingContent).toBe("");
        await act(async () => {
          vi.advanceTimersByTime(20);
        });
        expect(result.current.streamingContent).toBe("Hel");
        await act(async () => {
          xhrInstance.responseText += 'data: {"content":"lo"}\n';
          xhrInstance.onprogress?.(new ProgressEvent("progress"));
          vi.advanceTimersByTime(20);
        });
        expect(result.current.streamingContent).toBe("Hello");
        await act(async () => {
          xhrInstance.responseText += 'data: {"done":true}\n';
          xhrInstance.onload?.(new ProgressEvent("load"));
          await p;
        });
        expect(result.current.streamingContent).toBe("");
        expect(result.current.isStreaming).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("ignores a malformed finder event", async () => {
      const { wrapper } = createQueryWrapper();
      mockTokenStorage.get.mockResolvedValue("t");
      const { result } = renderHook(() => useSendMessage(42), { wrapper });
      let p!: Promise<void>;
      await act(async () => {
        p = result.current.sendMessage("x");
        await Promise.resolve();
        await Promise.resolve();
        xhrInstance.responseText =
          'data: {"finder":{"type":"recipe_results"}}\n';
        xhrInstance.onprogress?.(new ProgressEvent("progress"));
      });
      expect(result.current.streamingFinder).toBeNull();
      await act(async () => {
        xhrInstance.onload?.(new ProgressEvent("load"));
        await p;
      });
    });
  });
});

// P2-2026-09-29: a Coach reply that finishes while the user is NOT on that
// chat (popped back, or switched tab) is recorded as unread and announced,
// so the Coach tab can show a dot and a toast can offer to open it. "Away"
// is decided by the conversation ChatScreen reports as on screen (focus), not
// by this hook unmounting — a tab switch leaves the screen mounted.
describe("useSendMessage — Coach reply ready (notifyWhenAway)", () => {
  const REPLY = ['data: {"content":"Hi"}\n', 'data: {"done":true}\n'];

  // Sends one message and returns once its XHR exists, so a test can change
  // what the user is looking at BEFORE the reply finishes.
  async function startSend(
    result: { current: ReturnType<typeof useSendMessage> },
    text = "hello",
  ) {
    let done!: Promise<void>;
    await act(async () => {
      done = result.current.sendMessage(text);
      await Promise.resolve();
      await Promise.resolve();
    });
    return { xhr: xhrInstance, done };
  }

  async function finish(xhr: MockXHR, done: Promise<void>, chunks = REPLY) {
    await act(async () => {
      xhr.simulateChunks(chunks);
      await done;
    });
  }

  function listen() {
    const listener = vi.fn();
    const unsubscribe = subscribeToCoachReplyReady(listener);
    return { listener, unsubscribe };
  }

  beforeEach(() => {
    mockTokenStorage.get.mockResolvedValue("token");
  });

  it("records nothing while the user is viewing that conversation", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    viewCoachConversation(queryClient, 5);
    const { result } = renderHook(
      () => useSendMessage(5, { notifyWhenAway: true }),
      { wrapper },
    );

    const { xhr, done } = await startSend(result);
    await finish(xhr, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  // ChatScreen's focus cleanup clears the viewed conversation on unmount, and
  // this hook's unmount effect leaves an already-sent reply running (user
  // ruling 2026-09-29) — so the reply still finishes after the user is gone.
  it("records an unread reply when the user popped back (screen unmounted) before it finished", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    const leave = viewCoachConversation(queryClient, 5);
    const { result, unmount } = renderHook(
      () => useSendMessage(5, { notifyWhenAway: true }),
      { wrapper },
    );
    const { xhr, done } = await startSend(result);

    leave?.();
    unmount();
    await finish(xhr, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([5]);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(5);
    unsubscribe();
  });

  // The most common case: a bottom-tab screen stays MOUNTED when its tab loses
  // focus, so the hook never unmounts — only the viewed conversation changes.
  it("records an unread reply when the user switched tab (screen still mounted) before it finished", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    const leave = viewCoachConversation(queryClient, 5);
    const { result } = renderHook(
      () => useSendMessage(5, { notifyWhenAway: true }),
      { wrapper },
    );
    const { xhr, done } = await startSend(result);

    leave?.(); // blur: the hook stays mounted
    await finish(xhr, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([5]);
    expect(listener).toHaveBeenCalledWith(5);
    unsubscribe();
  });

  it("records an unread reply when the user is on a different conversation", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    viewCoachConversation(queryClient, 8);
    const { result } = renderHook(
      () => useSendMessage(5, { notifyWhenAway: true }),
      { wrapper },
    );

    const { xhr, done } = await startSend(result);
    await finish(xhr, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([5]);
    expect(listener).toHaveBeenCalledWith(5);
    unsubscribe();
  });

  it("uses the conversation id passed to sendMessage (a chat created by the first send)", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    const { result } = renderHook(
      () => useSendMessage(null, { notifyWhenAway: true }),
      { wrapper },
    );

    let done!: Promise<void>;
    await act(async () => {
      done = result.current.sendMessage("hello", undefined, 99);
      await Promise.resolve();
      await Promise.resolve();
    });
    await finish(xhrInstance, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([99]);
    expect(listener).toHaveBeenCalledWith(99);
    unsubscribe();
  });

  // RecipeChatScreen is the other consumer: it never registers a viewed
  // conversation (and aborts on leave), so without the opt-in every one of its
  // replies would mark itself unread while the user is looking right at it.
  it("never records or announces a reply for a consumer that did not opt in", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { listener, unsubscribe } = listen();
    const { result } = renderHook(() => useSendMessage(5), { wrapper });

    const { xhr, done } = await startSend(result);
    await finish(xhr, done);

    expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  // The stream is deliberately NOT aborted on leave (#1183) or on sign-out, so
  // a reply can finish after logout has cleared the cache — and after another
  // account signed in. The token a send went out with identifies its session
  // (set only at login/register; every teardown nulls it BEFORE the query
  // cache is cleared), so only that session may record or announce its reply.
  // The "popped back" test above is the positive control: same token, records.
  describe("a reply that outlives the session that sent it", () => {
    async function popBackThenFinishAfter(
      queryClient: ReturnType<typeof createQueryWrapper>["queryClient"],
      wrapper: ReturnType<typeof createQueryWrapper>["wrapper"],
      signOut: () => void,
    ) {
      const leave = viewCoachConversation(queryClient, 5);
      const { result, unmount } = renderHook(
        () => useSendMessage(5, { notifyWhenAway: true }),
        { wrapper },
      );
      const { xhr, done } = await startSend(result);
      leave?.();
      unmount();
      signOut();
      await finish(xhr, done);
    }

    it("records nothing after sign-out: the token is gone and the cache is cleared", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();

      await popBackThenFinishAfter(queryClient, wrapper, () => {
        mockTokenStorage.get.mockResolvedValue(null);
        queryClient.clear();
      });

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it("records nothing when a different account signed in before it landed", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();

      await popBackThenFinishAfter(queryClient, wrapper, () => {
        mockTokenStorage.get.mockResolvedValue("the-next-account's-token");
        queryClient.clear();
      });

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    // Which session this is cannot be told: stay quiet rather than risk a mark
    // for a conversation the current user does not own.
    it("records nothing when the token cannot be read at that moment", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();

      await popBackThenFinishAfter(queryClient, wrapper, () => {
        mockTokenStorage.get.mockRejectedValue(new Error("storage"));
      });

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });

  describe("only a reply that actually completed counts", () => {
    it("an aborted stream records nothing", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();
      const { result } = renderHook(
        () => useSendMessage(5, { notifyWhenAway: true }),
        { wrapper },
      );

      const { done } = await startSend(result);
      await act(async () => {
        result.current.abortStream();
        await done;
      });

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it("a network error records nothing", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();
      const { result } = renderHook(
        () => useSendMessage(5, { notifyWhenAway: true }),
        { wrapper },
      );

      const { xhr, done } = await startSend(result);
      await act(async () => {
        xhr.simulateNetworkError();
        await done;
      });

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it("a server-sent error records nothing", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();
      const { result } = renderHook(
        () => useSendMessage(5, { notifyWhenAway: true }),
        { wrapper },
      );

      const { xhr, done } = await startSend(result);
      await finish(xhr, done, ['data: {"error":"Response timeout"}\n']);

      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it("a stream that ends after some content but without the done signal records nothing", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      const { listener, unsubscribe } = listen();
      const { result } = renderHook(
        () => useSendMessage(5, { notifyWhenAway: true }),
        { wrapper },
      );

      const { xhr, done } = await startSend(result);
      await finish(xhr, done, ['data: {"content":"partial"}\n']);

      expect(result.current.streamError).toBe(true);
      expect(getUnreadCoachReplyIds(queryClient)).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });
});

describe("useCreateConversation", () => {
  // Owner phone check 2026-11-05: a first Coach message sent offline showed
  // the bubble and nothing else. TanStack's default networkMode "online"
  // PAUSES a mutation while offline, so mutateAsync never settled and
  // CoachChat's "Couldn't start the conversation" catch never ran.
  it("runs and rejects while offline instead of pausing", async () => {
    const { wrapper } = createQueryWrapper();
    const networkError = new TypeError("Network request failed");
    mockApiRequest.mockRejectedValue(networkError);
    const isOnlineSpy = vi
      .spyOn(onlineManager, "isOnline")
      .mockReturnValue(false);
    try {
      const { result } = renderHook(() => useCreateConversation(), {
        wrapper,
      });
      let rejection: unknown;
      act(() => {
        result.current.mutateAsync({ type: "coach" }).catch((e: unknown) => {
          rejection = e;
        });
      });

      await vi.waitFor(() => expect(rejection).toBe(networkError));
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/chat/conversations",
        expect.objectContaining({ type: "coach" }),
      );
    } finally {
      isOnlineSpy.mockRestore();
    }
  });
});

describe("useDeleteConversation", () => {
  // A deleted conversation can never be opened, so nothing else would ever
  // clear its mark — the Coach tab dot would stick for the whole session.
  it("clears the deleted conversation's unread mark, keeping the others", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({ json: async () => ({}) });
    markCoachReplyUnread(queryClient, 5);
    markCoachReplyUnread(queryClient, 8);
    const { result } = renderHook(() => useDeleteConversation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(5);
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "DELETE",
      "/api/chat/conversations/5",
    );
    expect(getUnreadCoachReplyIds(queryClient)).toEqual([8]);
  });
});

// P3-2026-09-26: the recipe/remix finish-and-save policy keeps generating
// after an intentional abort, so a fixed settle margin (useRefreshOnFocus)
// isn't enough — these consumers poll (bounded by a cap) until the pending
// turn resolves. See the "Recipe/remix post-abort poll" block in useChat.ts.
describe("recipe/remix post-abort poll", () => {
  const PENDING_KEY = ["__pendingRecipeTurns"];
  // Advancing fake timers by EXACTLY the scheduled interval fires the timer
  // but leaves the resulting fetch's promise chain (queryFn -> React Query's
  // internal state update -> React's commit) one tick behind under fake
  // timers; a small buffer past the boundary lets it fully settle before the
  // next assertion reads `result.current`.
  const FLUSH_MS = 50;

  afterEach(() => {
    vi.useRealTimers();
  });

  const conversation = (overrides: Partial<Record<string, unknown>> = {}) => ({
    id: 7,
    userId: "u1",
    title: "Recipe chat",
    type: "recipe",
    isPinned: false,
    pinnedAt: null,
    createdAt: "2020-01-01T00:00:00.000Z",
    updatedAt: "2020-01-01T00:00:00.000Z",
    ...overrides,
  });

  it("useMarkPendingRecipeTurn writes the conversation id into the query cache with a fresh timestamp", () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { result } = renderHook(() => useMarkPendingRecipeTurn(), {
      wrapper,
    });

    const before = Date.now();
    act(() => {
      result.current(7);
    });
    const after = Date.now();

    const pending =
      queryClient.getQueryData<Record<number, number>>(PENDING_KEY);
    expect(pending?.[7]).toBeGreaterThanOrEqual(before);
    expect(pending?.[7]).toBeLessThanOrEqual(after);
  });

  // The pending-turns query entry never gets a `useQuery` observer (pollers
  // only read/write it directly), so its gcTime timer is scheduled once, at
  // first write, and never rescheduled — the default 5-minute gcTime would
  // otherwise wipe the whole map on a timer shorter than RECIPE_TURN_POLL_CAP_MS
  // can legitimately need, with nothing polling in between to keep it alive.
  it("survives past the default query gcTime (5 min) with nothing polling in between", () => {
    vi.useFakeTimers();
    const { wrapper, queryClient } = createQueryWrapper();

    const { result: markResult } = renderHook(
      () => useMarkPendingRecipeTurn(),
      {
        wrapper,
      },
    );
    act(() => {
      markResult.current(7);
    });

    // No useChatConversations/useChatMessages observer mounted here — the
    // default gcTime (5 min) would garbage-collect the query cache entry on
    // its own if useMarkPendingRecipeTurn hadn't pinned gcTime: Infinity.
    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    });

    expect(
      queryClient.getQueryData<Record<number, number>>(PENDING_KEY),
    ).toEqual({ 7: expect.any(Number) });
  });

  // Opting a caller into the poll must not fragment a query key another
  // caller already shares — pollPendingRecipeTurns configures polling
  // BEHAVIOR only, not which server data is being fetched.
  it("keeps the same query key with and without pollPendingRecipeTurns, so callers share one cache entry", () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({ json: async () => [conversation()] });

    renderHook(() => useChatConversations("coach"), { wrapper });
    renderHook(
      () => useChatConversations("coach", { pollPendingRecipeTurns: true }),
      { wrapper },
    );

    // Both hook instances resolve to the SAME cache entry — one fetch, not
    // two — which is only true if their query keys are identical.
    const matching = queryClient
      .getQueryCache()
      .findAll({ queryKey: ["/api/chat/conversations", { type: "coach" }] });
    expect(matching).toHaveLength(1);
    expect(mockApiRequest).toHaveBeenCalledTimes(1);
  });

  it("polls the recipe conversation list while a turn is pending, and stops once the conversation's updatedAt moves past the abort mark", async () => {
    vi.useFakeTimers();
    const { wrapper, queryClient } = createQueryWrapper();

    const { result: markResult } = renderHook(
      () => useMarkPendingRecipeTurn(),
      {
        wrapper,
      },
    );
    act(() => {
      markResult.current(7);
    });
    const abortedAt =
      queryClient.getQueryData<Record<number, number>>(PENDING_KEY)![7];

    const preSettle = [conversation()];
    // Past the abort mark, so `isResolved` (updatedAt > abortedAt) fires —
    // mirrors the server bumping `chatConversations.updatedAt` on save.
    const settled = [
      conversation({ updatedAt: new Date(abortedAt + 1000).toISOString() }),
    ];
    mockApiRequest
      .mockResolvedValueOnce({ json: async () => preSettle })
      .mockResolvedValueOnce({ json: async () => preSettle })
      .mockResolvedValueOnce({ json: async () => settled });

    const { result } = renderHook(
      () => useChatConversations("recipe", { pollPendingRecipeTurns: true }),
      { wrapper },
    );

    // Initial fetch (mount).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data).toEqual(preSettle);

    // First poll tick — still pre-settle, keeps polling.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        RECIPE_TURN_POLL_INTERVAL_MS + FLUSH_MS,
      );
    });
    expect(result.current.data).toEqual(preSettle);
    expect(queryClient.getQueryData(PENDING_KEY)).toEqual({
      7: expect.any(Number),
    });

    // Second poll tick — the server's save landed; resolves and stops.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        RECIPE_TURN_POLL_INTERVAL_MS + FLUSH_MS,
      );
    });
    expect(result.current.data).toEqual(settled);
    expect(queryClient.getQueryData(PENDING_KEY)).toEqual({});

    const callsAtResolution = mockApiRequest.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECIPE_TURN_POLL_INTERVAL_MS * 3);
    });
    expect(mockApiRequest.mock.calls.length).toBe(callsAtResolution);
  });

  it("stops polling and purges the mark once the cap elapses without resolving", async () => {
    vi.useFakeTimers();
    const { wrapper, queryClient } = createQueryWrapper();

    const neverSettles = [conversation()];
    mockApiRequest.mockResolvedValue({ json: async () => neverSettles });

    const { result: markResult } = renderHook(
      () => useMarkPendingRecipeTurn(),
      {
        wrapper,
      },
    );
    act(() => {
      markResult.current(7);
    });

    renderHook(
      () => useChatConversations("recipe", { pollPendingRecipeTurns: true }),
      { wrapper },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        RECIPE_TURN_POLL_CAP_MS + RECIPE_TURN_POLL_INTERVAL_MS * 2 + FLUSH_MS,
      );
    });

    expect(queryClient.getQueryData(PENDING_KEY)).toEqual({});
    const callsAtCap = mockApiRequest.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECIPE_TURN_POLL_INTERVAL_MS * 3);
    });
    expect(mockApiRequest.mock.calls.length).toBe(callsAtCap);
  });

  it("cancels the poll on unmount — no further fetches after the observer is gone", async () => {
    vi.useFakeTimers();
    const { wrapper } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({ json: async () => [conversation()] });

    const { result: markResult } = renderHook(
      () => useMarkPendingRecipeTurn(),
      {
        wrapper,
      },
    );
    act(() => {
      markResult.current(7);
    });

    const { unmount } = renderHook(
      () => useChatConversations("recipe", { pollPendingRecipeTurns: true }),
      { wrapper },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const callsBeforeUnmount = mockApiRequest.mock.calls.length;

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECIPE_TURN_POLL_CAP_MS);
    });
    expect(mockApiRequest.mock.calls.length).toBe(callsBeforeUnmount);
  });

  it("polls a conversation's messages while its turn is pending, and stops once a new assistant message appears", async () => {
    vi.useFakeTimers();
    const { wrapper, queryClient } = createQueryWrapper();
    // useChatMessages has no explicit queryFn (production relies on the
    // shared queryClient's default queryFn) — give this local client one
    // wired to the same mocked apiRequest, mirroring that default.
    queryClient.setQueryDefaults(["/api/chat/conversations/7/messages"], {
      queryFn: async () => {
        const res = await mockApiRequest(
          "GET",
          "/api/chat/conversations/7/messages",
        );
        return res.json();
      },
    });

    const userMsg = {
      id: 1,
      conversationId: 7,
      role: "user",
      content: "hi",
      metadata: null,
      createdAt: "2020-01-01T00:00:00.000Z",
    };

    const { result: markResult } = renderHook(
      () => useMarkPendingRecipeTurn(),
      {
        wrapper,
      },
    );
    act(() => {
      markResult.current(7);
    });
    const abortedAt =
      queryClient.getQueryData<Record<number, number>>(PENDING_KEY)![7];
    // Past the abort mark, so `isResolved` (an assistant message newer than
    // the abort) fires — mirrors the server's finish-and-save reply landing.
    const assistantMsg = {
      id: 2,
      conversationId: 7,
      role: "assistant",
      content: "the finished reply",
      metadata: null,
      createdAt: new Date(abortedAt + 1000).toISOString(),
    };
    mockApiRequest
      .mockResolvedValueOnce({ json: async () => [userMsg] })
      .mockResolvedValueOnce({ json: async () => [userMsg] })
      .mockResolvedValueOnce({ json: async () => [userMsg, assistantMsg] });

    const { result } = renderHook(
      () => useChatMessages(7, undefined, { pollPendingRecipeTurn: true }),
      { wrapper },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data).toEqual([userMsg]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        RECIPE_TURN_POLL_INTERVAL_MS + FLUSH_MS,
      );
    });
    expect(result.current.data).toEqual([userMsg]);
    expect(queryClient.getQueryData(PENDING_KEY)).toEqual({
      7: expect.any(Number),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        RECIPE_TURN_POLL_INTERVAL_MS + FLUSH_MS,
      );
    });
    expect(result.current.data).toEqual([userMsg, assistantMsg]);
    expect(queryClient.getQueryData(PENDING_KEY)).toEqual({});
  });
});

// The server anchors notebook follow-up dates (and the coach's "today") in
// the zone X-Timezone names; without it `parseTimezone` falls back to UTC.
// Each writer of a follow-up date must send it, or two writers anchor the
// same calendar day at different instants.
describe("X-Timezone header", () => {
  it("useSendMessage sends X-Timezone on the stream request", async () => {
    const { wrapper } = createQueryWrapper();
    mockTokenStorage.get.mockResolvedValue("test-token");

    const { result } = renderHook(() => useSendMessage(7), { wrapper });

    await act(async () => {
      const p = result.current.sendMessage("hello");
      await Promise.resolve();
      await Promise.resolve();
      xhrInstance.simulateChunks(['data: {"done":true}\n']);
      await p;
    });

    expect(xhrInstance.setRequestHeader).toHaveBeenCalledWith(
      "X-Timezone",
      "Asia/Tokyo",
    );
  });

  it("useCreateNotebookEntry sends X-Timezone", async () => {
    const { wrapper } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({ json: async () => ({ id: 1 }) });

    const { result } = renderHook(() => useCreateNotebookEntry(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        type: "commitment",
        content: "Check in",
        followUpDate: "2026-09-05",
      });
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/coach/notebook",
      expect.objectContaining({ followUpDate: "2026-09-05" }),
      { headers: { "X-Timezone": "Asia/Tokyo" } },
    );
  });

  it("useUpdateNotebookEntry sends X-Timezone", async () => {
    const { wrapper } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({ json: async () => ({ id: 3 }) });

    const { result } = renderHook(() => useUpdateNotebookEntry(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ id: 3, followUpDate: "2026-09-05" });
    });

    expect(mockApiRequest).toHaveBeenCalledWith(
      "PATCH",
      "/api/coach/notebook/3",
      { followUpDate: "2026-09-05" },
      { headers: { "X-Timezone": "Asia/Tokyo" } },
    );
  });
});

describe("useSaveRecipeFromChat", () => {
  it("refreshes Saved Items, where the saved recipe now appears", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    mockApiRequest.mockResolvedValue({
      json: () =>
        Promise.resolve({ id: 100, title: "Soup", savedItemStatus: "linked" }),
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useSaveRecipeFromChat(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ conversationId: 5, messageId: 10 });
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/saved-items"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/saved-items/count"],
    });
  });
});

describe("useSendMessage offline / dead-socket / inactivity guards", () => {
  const appStateChange = () => {
    const calls = vi.mocked(AppState.addEventListener).mock.calls;
    return calls[calls.length - 1][1] as (s: string) => void;
  };

  const ping = () => {
    xhrInstance.responseText += ": ping\n\n";
    xhrInstance.onprogress?.(new ProgressEvent("progress"));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    mockTokenStorage.get.mockResolvedValue("token");
  });

  afterEach(() => {
    vi.useRealTimers();
    onlineManager.setOnline(true);
  });

  async function startSend(result: {
    current: ReturnType<typeof useSendMessage>;
  }) {
    let p!: Promise<void>;
    await act(async () => {
      p = result.current.sendMessage("test");
      await Promise.resolve();
      await Promise.resolve();
    });
    // Boxed: returning the promise itself would make this await the send.
    return { p };
  }

  it("arms an inactivity watchdog like the coach stream", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    const { p } = await startSend(result);
    await act(async () => {
      vi.advanceTimersByTime(CHAT_INACTIVITY_MS);
      await p;
    });
    expect(result.current.requestError).toBe(
      "Request timed out. Please try again.",
    );
  });

  it("fails with the network-error copy when the device goes offline", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    const { p } = await startSend(result);
    await act(async () => {
      onlineManager.setOnline(false);
      await p;
    });
    expect(xhrInstance.abort).toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.requestError).toBe(
      "Network error. Please check your connection and try again.",
    );
  });

  it("aborts quietly and polls the messages when a resume sees no bytes for 20 s", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const refetch = vi
      .spyOn(queryClient, "refetchQueries")
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    const { p } = await startSend(result);
    await act(async () => {
      appStateChange()("background");
      appStateChange()("active");
      vi.advanceTimersByTime(RESUME_DEAD_SOCKET_MS);
      await p;
    });
    expect(xhrInstance.abort).toHaveBeenCalled();
    expect(result.current.requestError).toBeNull();
    expect(result.current.isStreaming).toBe(false);
    expect(refetch).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
      exact: true,
    });
  });

  it("keeps a live socket running when a ping arrives inside the 20 s window", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSendMessage(1), { wrapper });
    const { p } = await startSend(result);
    await act(async () => {
      appStateChange()("background");
      appStateChange()("active");
      vi.advanceTimersByTime(15_000);
      ping();
      vi.advanceTimersByTime(30_000);
    });
    expect(xhrInstance.abort).not.toHaveBeenCalled();
    expect(result.current.isStreaming).toBe(true);
    await act(async () => {
      xhrInstance.simulateChunks(['data: {"done":true}\n']);
      await p;
    });
    expect(result.current.requestError).toBeNull();
  });
});
