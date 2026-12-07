import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { FormData } from "undici";

import { placeCall, startSideband } from "../place-call";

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

describe("startSideband (Task 4 stub)", () => {
  it("returns a fresh session id", () => {
    const ctx = {
      userId: "1",
      conversationId: 7,
      tz: "UTC",
      toolOpts: { writeCards: true },
    };
    const a = startSideband("rtc_abc", ctx);
    const b = startSideband("rtc_abc", ctx);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });
});
