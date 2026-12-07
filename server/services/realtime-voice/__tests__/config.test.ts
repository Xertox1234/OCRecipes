import { describe, it, expect, afterEach, vi } from "vitest";
import {
  isRealtimeVoiceEnabled,
  REALTIME_VOICE_MODEL,
  SESSION_MAX_MINUTES,
  VOICE_LINES,
} from "../config";

describe("realtime voice config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is on only with the switch at 'true' and the OpenAI key set", () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    expect(isRealtimeVoiceEnabled()).toBe(true);
  });

  it("is off by default", () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    expect(isRealtimeVoiceEnabled()).toBe(false);
  });

  it("is off for any value but 'true'", () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "1");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    expect(isRealtimeVoiceEnabled()).toBe(false);
  });

  it("is off without the key", () => {
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "");
    expect(isRealtimeVoiceEnabled()).toBe(false);
  });

  it("may be on in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REALTIME_VOICE_ENABLED", "true");
    vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "sk-test");
    expect(isRealtimeVoiceEnabled()).toBe(true);
  });

  it("pins the model, the call length and the spoken lines", () => {
    expect(REALTIME_VOICE_MODEL).toBe("gpt-realtime-2.1-mini");
    expect(SESSION_MAX_MINUTES).toBe(10);
    expect(VOICE_LINES).toEqual({
      handoff: "That's one I'll answer in writing.",
      notCaught: "Sorry, I didn't catch that. Could you say it again?",
      lastMinuteToday: "One minute of voice time left today.",
      lastMinuteCall: "One minute left in this call.",
      dailyCapEnd:
        "That's today's voice time used up. You can keep typing to me.",
      sessionCapEnd:
        "That's ten minutes for this call. Start a new one whenever you like.",
      allergyOnScreen: "It's on screen. Check it and tap Save.",
      familyInChat:
        "You can add family members in the chat or on the Family screen.",
    });
  });
});
