import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

import { register } from "../coach-voice";
import { storage } from "../../storage";
import { createMockUserProfile } from "../../__tests__/factories";

vi.mock("../../storage", () => ({
  storage: {
    getEffectiveTierForUser: vi.fn(),
    getUserProfile: vi.fn(),
    countDailyAiCalls: vi.fn(),
  },
}));

const isAiSharingAllowedFor = vi.fn();
vi.mock("../../lib/ai-sharing-gate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/ai-sharing-gate")>()),
  isAiSharingAllowedFor: (...args: unknown[]) => isAiSharingAllowedFor(...args),
}));

vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const ROUTE = "/api/coach/voice/status";

function get() {
  return request(createApp()).get(ROUTE).set("Authorization", "Bearer t");
}

describe("GET /api/coach/voice/status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
    vi.mocked(storage.getUserProfile).mockResolvedValue(
      createMockUserProfile({ healthDataConsentAt: new Date() }),
    );
    vi.mocked(storage.countDailyAiCalls).mockResolvedValue(3);
    isAiSharingAllowedFor.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports 'off' when the switch is off", async () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "");
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      available: false,
      minutesLeftToday: 0,
      reason: "off",
    });
  });

  it("reports 'premium' for a free user", async () => {
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    const res = await get();
    expect(res.body).toEqual({
      available: false,
      minutesLeftToday: 0,
      reason: "premium",
    });
  });

  it("reports 'ai_sharing' when the user has not allowed AI sharing", async () => {
    isAiSharingAllowedFor.mockResolvedValue(false);
    const res = await get();
    expect(res.body).toEqual({
      available: false,
      minutesLeftToday: 0,
      reason: "ai_sharing",
    });
  });

  it("reports 'health_consent' without the health-data consent", async () => {
    vi.mocked(storage.getUserProfile).mockResolvedValue(
      createMockUserProfile({ healthDataConsentAt: null }),
    );
    const res = await get();
    expect(res.body).toEqual({
      available: false,
      minutesLeftToday: 0,
      reason: "health_consent",
    });
  });

  it("checks in order: switch, premium, sharing, consent", async () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "");
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    isAiSharingAllowedFor.mockResolvedValue(false);
    expect((await get()).body.reason).toBe("off");
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    expect((await get()).body.reason).toBe("premium");
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
    expect((await get()).body.reason).toBe("ai_sharing");
  });

  it("is available with 17 minutes left after 3 used", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ available: true, minutesLeftToday: 17 });
    expect(storage.countDailyAiCalls).toHaveBeenCalledWith(
      "1",
      "realtimeVoiceMinute",
    );
  });

  it("floors minutes left at zero but stays available", async () => {
    vi.mocked(storage.countDailyAiCalls).mockResolvedValue(25);
    const res = await get();
    expect(res.body).toEqual({ available: true, minutesLeftToday: 0 });
  });

  it("answers a plain 500 when a lookup fails, with no internals", async () => {
    vi.mocked(storage.countDailyAiCalls).mockRejectedValue(
      new Error("db secret detail"),
    );
    const res = await get();
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("db secret detail");
  });
});
