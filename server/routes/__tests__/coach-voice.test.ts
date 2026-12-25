import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

import { register } from "../coach-voice";
import { storage } from "../../storage";
import {
  createMockChatConversation,
  createMockUser,
  createMockUserProfile,
} from "../../__tests__/factories";
import {
  endSideband,
  hangUpCall,
  placeCall,
  startSideband,
} from "../../services/realtime-voice/place-call";
import { loadTurnContext } from "../../services/coach-pro-chat/load-turn-context";
import { getToolDefinitions } from "../../services/coach-tools";

vi.mock("../../storage", () => ({
  storage: {
    getEffectiveTierForUser: vi.fn(),
    getUserProfile: vi.fn(),
    countDailyAiCalls: vi.fn(),
    getChatConversation: vi.fn(),
    getUser: vi.fn(),
    claimDailyAiCall: vi.fn(),
    releaseDailyAiCall: vi.fn(),
  },
}));

const mockLog = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  trace: vi.fn(),
}));
vi.mock("../../lib/logger", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../lib/logger")>();
  return {
    ...orig,
    logger: mockLog,
    rootLogger: mockLog,
    createServiceLogger: () => mockLog,
  };
});

vi.mock("../../services/realtime-voice/place-call", () => ({
  placeCall: vi.fn(),
  startSideband: vi.fn(),
  endSideband: vi.fn(),
  hangUpCall: vi.fn(),
}));
vi.mock("../../services/coach-pro-chat/load-turn-context", () => ({
  loadTurnContext: vi.fn(),
}));
vi.mock("../../services/coach-prompt", () => ({
  buildSystemPrompt: vi.fn(() => "CHAT PROMPT"),
}));
vi.mock("../../services/coach-tools", () => ({
  getToolDefinitions: vi.fn(() => [
    {
      type: "function",
      function: { name: "get_family", description: "d", parameters: {} },
    },
  ]),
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

const SESSION = "/api/coach/voice/session";
const SDP = "v=0 offer";

function postSession(body: Record<string, unknown> = {}) {
  return request(createApp())
    .post(SESSION)
    .set("Authorization", "Bearer t")
    .send({ conversationId: 5, sdp: SDP, ...body });
}

function postEnd(sessionId = "3b8f0a52-0000-4000-8000-000000000000") {
  return request(createApp())
    .post(`${SESSION}/${sessionId}/end`)
    .set("Authorization", "Bearer t");
}

describe("POST /api/coach/voice/session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
    vi.mocked(storage.getUserProfile).mockResolvedValue(
      createMockUserProfile({ healthDataConsentAt: new Date() }),
    );
    vi.mocked(storage.getChatConversation).mockResolvedValue(
      createMockChatConversation({ id: 5, type: "coach" }),
    );
    vi.mocked(storage.getUser).mockResolvedValue(createMockUser());
    vi.mocked(storage.claimDailyAiCall).mockResolvedValue(true);
    vi.mocked(storage.releaseDailyAiCall).mockResolvedValue(undefined);
    vi.mocked(loadTurnContext).mockResolvedValue(
      // The route reads only `context` and `today`.
      {
        context: {},
        today: new Date("2026-12-06T12:00:00Z"),
      } as Awaited<ReturnType<typeof loadTurnContext>>,
    );
    vi.mocked(placeCall).mockResolvedValue({
      answerSdp: "v=0 answer",
      callId: "rtc_abc",
    });
    vi.mocked(startSideband).mockReturnValue("session-1");
    vi.mocked(hangUpCall).mockResolvedValue(undefined);
    // After the route's claim of minute 1: 4 used today.
    vi.mocked(storage.countDailyAiCalls).mockResolvedValue(4);
    isAiSharingAllowedFor.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers 404 when the switch is off, before any lookup", async () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "");
    const res = await postSession();
    expect(res.status).toBe(404);
    expect(storage.getEffectiveTierForUser).not.toHaveBeenCalled();
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("refuses a free user with 403", async () => {
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    const res = await postSession();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PREMIUM_REQUIRED");
    expect(storage.claimDailyAiCall).not.toHaveBeenCalled();
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("refuses without AI sharing (403)", async () => {
    isAiSharingAllowedFor.mockResolvedValue(false);
    const res = await postSession();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AI_SHARING_REQUIRED");
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("refuses without the health-data consent (403)", async () => {
    vi.mocked(storage.getUserProfile).mockResolvedValue(
      createMockUserProfile({ healthDataConsentAt: null }),
    );
    const res = await postSession();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("HEALTH_CONSENT_REQUIRED");
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("answers 429 and places no call when today's minutes are used up", async () => {
    vi.mocked(storage.claimDailyAiCall).mockResolvedValue(false);
    const res = await postSession();
    expect(res.status).toBe(429);
    expect(storage.claimDailyAiCall).toHaveBeenCalledWith(
      "1",
      "realtimeVoiceMinute",
      20,
    );
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("answers 404 for another user's conversation, with no claim", async () => {
    vi.mocked(storage.getChatConversation).mockResolvedValue(undefined);
    const res = await postSession();
    expect(res.status).toBe(404);
    expect(storage.getChatConversation).toHaveBeenCalledWith(5, "1");
    expect(storage.claimDailyAiCall).not.toHaveBeenCalled();
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("answers the same 404 for the user's own non-coach conversation", async () => {
    vi.mocked(storage.getChatConversation).mockResolvedValue(
      createMockChatConversation({ id: 5, type: "recipe" }),
    );
    const own = await postSession();
    vi.mocked(storage.getChatConversation).mockResolvedValue(undefined);
    const other = await postSession();
    expect(own.status).toBe(404);
    expect(own.body).toEqual(other.body);
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("refuses an SDP over 20 000 characters (400)", async () => {
    const res = await postSession({ sdp: "x".repeat(20_001) });
    expect(res.status).toBe(400);
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("refuses an unknown card kind (400), as the chat send does", async () => {
    const res = await postSession({ cardKinds: ["not_a_kind"] });
    expect(res.status).toBe(400);
    expect(placeCall).not.toHaveBeenCalled();
  });

  it("places the call and answers 201 with the answer SDP and session id", async () => {
    const res = await postSession({
      writeCards: true,
      cardKinds: ["goals", "family"],
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ sdp: "v=0 answer", sessionId: "session-1" });

    expect(placeCall).toHaveBeenCalledTimes(1);
    const [sdp, session] = vi.mocked(placeCall).mock.calls[0];
    expect(sdp).toBe(SDP);
    expect(session).toMatchObject({
      type: "realtime",
      // The chat tools, then the voice-only confirm_card.
      tools: [
        { type: "function", name: "get_family" },
        { type: "function", name: "confirm_card" },
      ],
    });
    const instructions = (session as { instructions: string }).instructions;
    expect(instructions.startsWith("CHAT PROMPT")).toBe(true);
    expect(instructions).toContain("VOICE CALL");

    // Voice never offers the family card, even when the app can draw it.
    const toolOpts = vi.mocked(getToolDefinitions).mock.calls[0][0];
    expect(toolOpts).toMatchObject({ writeCards: true, goalsCard: true });
    expect(toolOpts?.familyCard).toBeUndefined();

    expect(startSideband).toHaveBeenCalledWith(
      "rtc_abc",
      expect.objectContaining({
        userId: "1",
        conversationId: 5,
        toolOpts: expect.objectContaining({ writeCards: true }),
        minutesLeftToday: 16,
      }),
    );
    expect(storage.releaseDailyAiCall).not.toHaveBeenCalled();
    // The sideband guards settings against the very session placed.
    expect(vi.mocked(startSideband).mock.calls[0][1].expectedSession).toBe(
      session,
    );
  });

  // A spoken reply builds none of them, so the call must not be told that a
  // card shows the meals, the groceries or the recipe.
  it("does not offer the week plan, grocery list or recipe card in a call", async () => {
    await postSession({
      writeCards: true,
      cardKinds: [
        "week_plan",
        "grocery_list",
        "my_recipe",
        "composed_card",
        "week_progress",
      ],
    });
    const options = vi.mocked(loadTurnContext).mock.calls[0][1];
    expect(options.weekProgressCard).toBe(true);
    expect(options.weekPlanCard ?? false).toBe(false);
    expect(options.groceryListCard ?? false).toBe(false);
    expect(options.myRecipeCard ?? false).toBe(false);
    expect(options.composedCard ?? false).toBe(false);
  });

  it("tells the sideband the app draws the allergy card only when it says so", async () => {
    await postSession({ writeCards: true, cardKinds: ["allergy"] });
    expect(startSideband).toHaveBeenLastCalledWith(
      "rtc_abc",
      expect.objectContaining({ allergyCard: true }),
    );
    await postSession({ writeCards: true, cardKinds: ["goals"] });
    expect(startSideband).toHaveBeenLastCalledWith(
      "rtc_abc",
      expect.objectContaining({ allergyCard: false }),
    );
  });

  it("still joins the call when today's count cannot be read", async () => {
    vi.mocked(storage.countDailyAiCalls).mockRejectedValue(
      new Error("db detail"),
    );
    const res = await postSession();
    expect(res.status).toBe(201);
    // Unknown, not zero: no "last minute today" line at the start.
    expect(startSideband).toHaveBeenCalledWith(
      "rtc_abc",
      expect.objectContaining({ minutesLeftToday: null }),
    );
    expect(hangUpCall).not.toHaveBeenCalled();
  });

  it("hangs the placed call up when the sideband cannot start", async () => {
    vi.mocked(startSideband).mockImplementation(() => {
      throw new TypeError("sk-live detail");
    });
    const res = await postSession();
    expect(res.status).toBe(502);
    expect(hangUpCall).toHaveBeenCalledWith("rtc_abc");
    const logged = JSON.stringify(
      Object.values(mockLog).flatMap((fn) => fn.mock.calls),
    );
    expect(logged).not.toContain("sk-live");
    expect(JSON.stringify(res.body)).not.toContain("sk-live");
  });

  it("hides the provider's error and gives the minute back when placing fails", async () => {
    vi.mocked(placeCall).mockRejectedValue(new Error("sk-live key leaked"));
    const res = await postSession();

    expect(res.status).toBe(502);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain("sk-live");
    expect(body).not.toContain("key leaked");
    const logged = JSON.stringify(
      Object.values(mockLog).flatMap((fn) => fn.mock.calls),
    );
    expect(logged).not.toContain("sk-live");
    expect(logged).not.toContain("key leaked");
    expect(storage.releaseDailyAiCall).toHaveBeenCalledWith(
      "1",
      "realtimeVoiceMinute",
    );
    expect(startSideband).not.toHaveBeenCalled();
  });

  it("still answers 502 when giving the minute back fails", async () => {
    vi.mocked(placeCall).mockRejectedValue(new Error("sk-live key leaked"));
    vi.mocked(storage.releaseDailyAiCall).mockRejectedValue(
      new Error("db detail"),
    );
    const res = await postSession();
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain("db detail");
  });
});

describe("POST /api/coach/voice/session/:sessionId/end", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers 404 when the switch is off", async () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "");
    const res = await postEnd();
    expect(res.status).toBe(404);
    expect(endSideband).not.toHaveBeenCalled();
  });

  it("answers 204, twice, and ends only for the signed-in user", async () => {
    const id = "3b8f0a52-0000-4000-8000-000000000000";
    expect((await postEnd(id)).status).toBe(204);
    expect((await postEnd(id)).status).toBe(204);
    expect(endSideband).toHaveBeenCalledWith(id, "1");
  });
});
