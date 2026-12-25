import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { FormData } from "undici";

import {
  endSideband,
  hangUpCall,
  placeCall,
  startSideband,
} from "../place-call";
import { get, hangUpAll } from "../registry";
import { logAiSend } from "../../../lib/ai-send-log";
import type { SidebandSocket } from "../voice-session";

vi.mock("../../../lib/ai-send-log", () => ({ logAiSend: vi.fn() }));
vi.mock("../../../storage", () => ({
  storage: { claimDailyAiCall: vi.fn().mockResolvedValue(true) },
}));

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";

function answer(location: string | null, init: { status?: number } = {}) {
  const headers = new Headers({ "Content-Type": "application/sdp" });
  if (location !== null) headers.set("Location", location);
  return new Response("v=0 answer", { status: init.status ?? 201, headers });
}

describe("placeCall", () => {
  beforeEach(() => {
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("posts sdp and session as plain string form fields", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(answer("/v1/realtime/calls/rtc_abc"));
    await placeCall("v=0 offer", { type: "realtime" }, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(CALLS_URL);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer sk-test-key");
    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    // Step 0: the endpoint refuses file parts, so both must be strings.
    expect(typeof form.get("sdp")).toBe("string");
    expect(form.get("sdp")).toBe("v=0 offer");
    expect(typeof form.get("session")).toBe("string");
    expect(JSON.parse(form.get("session") as string)).toEqual({
      type: "realtime",
    });
  });

  it("is logged before the call leaves, also when it is refused", async () => {
    vi.mocked(logAiSend).mockClear();
    const fetchImpl = vi.fn().mockImplementation(async () => {
      expect(logAiSend).toHaveBeenCalledExactlyOnceWith("voice-call", [
        "openai",
      ]);
      return answer(null, { status: 401 });
    });
    await expect(placeCall("offer", {}, fetchImpl)).rejects.toThrow("401");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns the answer SDP and the call id from Location", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(answer("/v1/realtime/calls/rtc_abc"));
    await expect(placeCall("offer", {}, fetchImpl)).resolves.toEqual({
      answerSdp: "v=0 answer",
      callId: "rtc_abc",
    });
  });

  it("throws when Location is missing", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer(null));
    await expect(placeCall("offer", {}, fetchImpl)).rejects.toThrow();
  });

  it("throws when Location does not end in an rtc_ id", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(answer("/v1/realtime/calls/sess_odd"));
    await expect(placeCall("offer", {}, fetchImpl)).rejects.toThrow();
  });

  it("throws without the provider's body on a refused call", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('{"error":{"message":"Incorrect API key sk-te***"}}', {
        status: 401,
      }),
    );
    const err = await placeCall("offer", {}, fetchImpl).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).not.toContain("sk-");
    expect(String(err.message)).not.toContain("Incorrect");
  });
});

describe("hangUpCall", () => {
  beforeEach(() => {
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test-key");
    // A proxy base URL for the other OpenAI calls; hangup must not follow it.
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_BASE_URL", "https://proxy.example/v1");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("posts to api.openai.com with our key and a 15 s limit", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null));
    await hangUpCall("rtc_abc", fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${CALLS_URL}/rtc_abc/hangup`);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer sk-test-key");
    expect(init.signal).toBe(controller.signal);
    expect(AbortSignal.timeout).toHaveBeenCalledWith(15_000);
  });

  it("rejects without the provider's body when refused", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response('{"error":"sk-te*** not found"}', { status: 404 }),
      );
    const err = await hangUpCall("rtc_abc", fetchImpl).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).not.toContain("sk-");
  });
});

describe("placeCall timeout", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives up after 15 s, so the route gives the minute back", async () => {
    const controller = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    // A provider that never answers until the request is aborted.
    const fetchImpl = vi.fn(
      (_url: string, init: { signal?: AbortSignal }) =>
        new Promise<never>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "TimeoutError")),
          );
        }),
    );
    const pending = placeCall("offer", {}, fetchImpl);
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(fetchImpl.mock.calls[0][1].signal).toBe(controller.signal);
    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).name).toBe("TimeoutError");
  });
});

describe("startSideband / endSideband", () => {
  const ctx = {
    userId: "1",
    conversationId: 7,
    tz: "UTC",
    toolOpts: { writeCards: true },
    minutesLeftToday: 19,
  };

  function deps() {
    const sockets: SidebandSocket[] = [];
    const openSocket = vi.fn((_callId: string) => {
      const socket: SidebandSocket = {
        send: vi.fn(),
        close: vi.fn(),
        on: vi.fn(),
      };
      sockets.push(socket);
      return socket;
    });
    const hangup = vi.fn().mockResolvedValue(undefined);
    return { openSocket, hangup, sockets };
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    await hangUpAll();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("joins the call's sideband, registers the session and returns its id", () => {
    const d = deps();
    const id = startSideband("rtc_abc", ctx, d);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(d.openSocket).toHaveBeenCalledWith("rtc_abc");
    const session = get(id, "1");
    expect(session?.callId).toBe("rtc_abc");
    expect(session?.conversationId).toBe(7);
  });

  it("tells the session whether the app draws the allergy card", () => {
    const off = startSideband("rtc_a", ctx, deps());
    expect(get(off, "1")?.allergyCard).toBe(false);
    const on = startSideband("rtc_b", { ...ctx, allergyCard: true }, deps());
    expect(get(on, "1")?.allergyCard).toBe(true);
  });

  it("hands the session it placed to the settings guard", () => {
    const d = deps();
    const built = { type: "realtime" as const, instructions: "Coach." };
    const id = startSideband("rtc_g", { ...ctx, expectedSession: built }, d);
    const onMessage = vi
      .mocked(d.sockets[0].on)
      .mock.calls.find(([ev]) => ev === "message")?.[1];
    onMessage?.(JSON.stringify({ type: "session.updated", session: built }));
    expect(get(id, "1")?.isEnded).toBe(false);
  });

  it("returns a fresh id per call", () => {
    const a = startSideband("rtc_a", ctx, deps());
    const b = startSideband("rtc_b", ctx, deps());
    expect(a).not.toBe(b);
  });

  it("ends only the signed-in user's own call", async () => {
    const d = deps();
    const id = startSideband("rtc_abc", ctx, d);

    endSideband(id, "2");
    expect(d.hangup).not.toHaveBeenCalled();
    expect(get(id, "1")).toBeDefined();

    endSideband(id, "1");
    endSideband(id, "1");
    await vi.advanceTimersByTimeAsync(0);
    expect(d.hangup).toHaveBeenCalledTimes(1);
    expect(d.hangup).toHaveBeenCalledWith("rtc_abc");
    expect(get(id, "1")).toBeUndefined();
  });

  it("an unknown id is a no-op", () => {
    expect(() => endSideband("nope", "1")).not.toThrow();
  });
});
