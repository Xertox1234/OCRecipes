import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";

import {
  openChatStream,
  handleChatStreamRefusal,
  markChatTurnStale,
  pollChatTurnSettled,
} from "../chat-stream";

const {
  mockStreamSse,
  mockWatchStreamHealth,
  mockPoll,
  mockNotify,
  mockRaise,
  health,
} = vi.hoisted(() => {
  const health = { noteBytes: vi.fn(), dispose: vi.fn() };
  return {
    health,
    mockStreamSse: vi.fn(),
    mockWatchStreamHealth: vi.fn(() => health),
    mockPoll: vi.fn(() => () => undefined),
    mockNotify: vi.fn(() => Promise.resolve()),
    mockRaise: vi.fn(),
  };
});

vi.mock("@/lib/sse-xhr", () => ({
  streamSse: mockStreamSse,
  watchStreamHealth: mockWatchStreamHealth,
  pollUntilTurnSettled: mockPoll,
}));
vi.mock("@/lib/query-client", () => ({
  getApiUrl: () => "https://api.example.com/",
  notifyIfStreamSessionExpired: mockNotify,
}));
vi.mock("@/lib/timezone", () => ({
  getDeviceTimezone: () => "Asia/Tokyo",
}));
vi.mock("@/lib/ai-sharing-events", () => ({
  raiseIfAiSharingRequired: mockRaise,
}));

function baseOptions(
  overrides: Partial<Parameters<typeof openChatStream>[0]> = {},
) {
  return {
    conversationId: 7,
    token: "tok" as string | null,
    body: '{"content":"hi"}',
    timeoutMs: 1000,
    inactivityMs: 500,
    signal: new AbortController().signal,
    onEvent: vi.fn(),
    onClose: vi.fn(),
    onHealthTrip: vi.fn(),
    ...overrides,
  };
}

describe("openChatStream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("posts to the conversation's messages route with the chat headers", () => {
    const opts = baseOptions();
    openChatStream(opts);

    expect(mockStreamSse).toHaveBeenCalledTimes(1);
    const call = mockStreamSse.mock.calls[0][0];
    // A trailing slash on the base must not double the path separator.
    expect(call.url).toBe(
      "https://api.example.com/api/chat/conversations/7/messages",
    );
    expect(call.headers).toEqual({
      "Content-Type": "application/json",
      "X-Timezone": "Asia/Tokyo",
      Authorization: "Bearer tok",
    });
    expect(call.body).toBe(opts.body);
    expect(call.timeoutMs).toBe(1000);
    expect(call.inactivityMs).toBe(500);
    expect(call.signal).toBe(opts.signal);
    expect(call.onEvent).toBe(opts.onEvent);
    expect(call.onClose).toBe(opts.onClose);
  });

  it("sends no Authorization header without a token", () => {
    openChatStream(baseOptions({ token: null }));
    const call = mockStreamSse.mock.calls[0][0];
    expect(call.headers).not.toHaveProperty("Authorization");
  });

  it("feeds the stream's bytes to the health guard and returns its dispose", () => {
    const opts = baseOptions();
    const dispose = openChatStream(opts);

    expect(mockWatchStreamHealth).toHaveBeenCalledWith(opts.onHealthTrip);
    expect(mockStreamSse.mock.calls[0][0].onBytes).toBe(health.noteBytes);
    expect(dispose).toBe(health.dispose);
  });

  it("disposes the health guard and rethrows when the request throws", () => {
    mockStreamSse.mockImplementationOnce(() => {
      throw new Error("open failed");
    });
    expect(() => openChatStream(baseOptions())).toThrow("open failed");
    expect(health.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("handleChatStreamRefusal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ends a dead session, opens the AI-sharing question and returns the code", () => {
    const body = JSON.stringify({ error: "x", code: "AI_SHARING_REQUIRED" });
    const code = handleChatStreamRefusal(403, body, "tok");

    expect(code).toBe("AI_SHARING_REQUIRED");
    expect(mockNotify).toHaveBeenCalledWith(403, body, "tok");
    expect(mockRaise).toHaveBeenCalledWith("AI_SHARING_REQUIRED");
    // Session check first, as both callers did.
    expect(mockNotify.mock.invocationCallOrder[0]).toBeLessThan(
      mockRaise.mock.invocationCallOrder[0],
    );
  });

  it("returns undefined for a body with no code", () => {
    expect(handleChatStreamRefusal(500, "oops", null)).toBeUndefined();
    expect(mockRaise).toHaveBeenCalledWith(undefined);
  });
});

describe("markChatTurnStale / pollChatTurnSettled", () => {
  let queryClient: QueryClient;
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient();
  });
  afterEach(() => {
    queryClient.clear();
  });

  it("marks the messages and the conversation list stale without refetching", () => {
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    markChatTurnStale(queryClient, 9);

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/9/messages"],
      refetchType: "none",
    });
    expect(spy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations"],
      refetchType: "none",
    });
  });

  it("polls the conversation's messages until the turn settles", () => {
    const cancel = pollChatTurnSettled(queryClient, 9);
    expect(mockPoll).toHaveBeenCalledWith(queryClient, [
      "/api/chat/conversations/9/messages",
    ]);
    expect(typeof cancel).toBe("function");
  });
});
