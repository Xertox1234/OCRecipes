/**
 * Coach realtime voice (roadmap V3): the switch, the model, the call length
 * and the fixed spoken lines. Unlike the dev-only test route
 * (realtime-voice-test.ts), this switch may be on in production: OpenAI is
 * named in AI_RECIPIENTS and on the privacy page for Coach voice calls.
 */

/** Same model the phone test passed on (owner decision, 2026-12-06). */
export const REALTIME_VOICE_MODEL = "gpt-realtime-2.1-mini";

/** One call never runs longer than this. */
export const SESSION_MAX_MINUTES = 10;

/**
 * Off unless REALTIME_VOICE_ENABLED is exactly "true" and the OpenAI key is
 * set. Off by default.
 */
export function isRealtimeVoiceEnabled(): boolean {
  return (
    process.env.REALTIME_VOICE_ENABLED === "true" &&
    !!process.env.AI_INTEGRATIONS_OPENAI_API_KEY
  );
}

/** Lines the Coach says verbatim in a call. */
export const VOICE_LINES = {
  handoff: "That's one I'll answer in writing.",
  notCaught: "Sorry, I didn't catch that. Could you say it again?",
  lastMinuteToday: "One minute of voice time left today.",
  lastMinuteCall: "One minute left in this call.",
  dailyCapEnd: "That's today's voice time used up. You can keep typing to me.",
  sessionCapEnd:
    "That's ten minutes for this call. Start a new one whenever you like.",
  allergyOnScreen: "It's on screen. Check it and tap Save.",
  familyInChat:
    "You can add family members in the chat or on the Family screen.",
} as const;
