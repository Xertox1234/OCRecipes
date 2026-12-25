/**
 * The log of what was sent to AI companies. Spec:
 * docs/superpowers/specs/2026-12-25-ai-send-log-design.md
 */

/** What happened: one entry each, however many AI requests it took. */
export const AI_SEND_OCCASIONS = [
  "coach",
  "recipe_chat",
  "photo_scan",
  "food_text",
  "ideas",
  "voice_call",
  "picture",
  "weekly_report",
  "day_note",
] as const;
export type AiSendOccasion = (typeof AI_SEND_OCCASIONS)[number];
