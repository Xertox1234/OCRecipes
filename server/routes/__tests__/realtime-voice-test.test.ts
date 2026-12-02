import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

import { register } from "../realtime-voice-test";
import { buildRealtimeTestSecretParams } from "../../services/realtime-voice-test";

const create = vi.fn();

vi.mock("../../lib/openai", () => ({
  getOpenAI: () => ({ realtime: { clientSecrets: { create } } }),
}));

vi.mock("../../middleware/auth");

vi.mock("express-rate-limit");

const reportError = vi.fn();
vi.mock("../../lib/error-reporter", () => ({
  reportError: (...args: unknown[]) => reportError(...args),
}));

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const ROUTE = "/api/realtime-voice-test/session";

describe("POST /api/realtime-voice-test/session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("REALTIME_VOICE_TEST_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers 404 when the test switch is off, and calls nothing", async () => {
    vi.stubEnv("REALTIME_VOICE_TEST_ENABLED", "");
    const res = await request(createApp())
      .post(ROUTE)
      .set("Authorization", "Bearer valid-token");
    expect(res.status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 404 when no OpenAI key is set", async () => {
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "");
    const res = await request(createApp())
      .post(ROUTE)
      .set("Authorization", "Bearer valid-token");
    expect(res.status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 404 in production even with the switch on", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await request(createApp())
      .post(ROUTE)
      .set("Authorization", "Bearer valid-token");
    expect(res.status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("returns the short-lived secret, never the real key", async () => {
    create.mockResolvedValue({
      value: "ek_short_lived",
      expires_at: 1_800_000_000,
      session: { type: "realtime" },
    });
    const res = await request(createApp())
      .post(ROUTE)
      .set("Authorization", "Bearer valid-token");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      clientSecret: "ek_short_lived",
      expiresAt: 1_800_000_000,
      model: "gpt-realtime-2.1-mini",
    });
    expect(JSON.stringify(res.body)).not.toContain("sk-test");
    expect(create).toHaveBeenCalledWith(buildRealtimeTestSecretParams());
  });

  it("reports a failed mint through handleRouteError without the provider's message", async () => {
    create.mockRejectedValue(new Error("401 Incorrect API key sk-test"));
    const res = await request(createApp())
      .post(ROUTE)
      .set("Authorization", "Bearer valid-token");
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("sk-test");
    // Sentry gets the failure, named by kind only: the message can hold the key.
    expect(reportError).toHaveBeenCalledTimes(1);
    const [reported] = reportError.mock.calls[0] as [Error];
    expect(reported.message).toBe("realtime client secret mint failed: Error");
    expect(JSON.stringify(reportError.mock.calls)).not.toContain("sk-test");
  });
});

describe("buildRealtimeTestSecretParams", () => {
  it("asks for a one-minute secret on the mini model with barge-in on", () => {
    const params = buildRealtimeTestSecretParams();
    expect(params.expires_after).toEqual({ anchor: "created_at", seconds: 60 });
    const session = params.session;
    expect(session?.type).toBe("realtime");
    if (session?.type !== "realtime") return;
    expect(session.model).toBe("gpt-realtime-2.1-mini");
    expect(session.audio?.input?.noise_reduction).toEqual({
      type: "far_field",
    });
    expect(session.audio?.input?.turn_detection).toMatchObject({
      type: "semantic_vad",
      interrupt_response: true,
      create_response: true,
    });
    // The user's speech is transcribed so the test log can show whether
    // the model "heard itself" (an echo shows up as a turn nobody spoke).
    expect(session.audio?.input?.transcription?.model).toBeTruthy();
  });
});
