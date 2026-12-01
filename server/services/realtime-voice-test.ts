/**
 * Realtime voice test (Coach roadmap V3, step 1): a throwaway proof that the
 * phone can talk to OpenAI Realtime over WebRTC and be interrupted on the
 * speaker without the model hearing itself. No Coach features: no prompt, no
 * tools, no user data. Owner ruling 2026-11-30: realtime voice uses OpenAI
 * Realtime direct (an exception for realtime voice only).
 *
 * The server mints a short-lived client secret; the phone uses it to post
 * its WebRTC offer to OpenAI. The real key never leaves the server.
 */
import type { ClientSecretCreateParams } from "openai/resources/realtime/client-secrets";
import { getOpenAI } from "../lib/openai";

/** The cheaper realtime model; the proof is about echo, not answer quality. */
export const REALTIME_TEST_MODEL = "gpt-realtime-2.1-mini";

/** A secret only has to last until the phone posts its offer. */
const SECRET_LIFETIME_SECONDS = 60;

/**
 * Off unless REALTIME_VOICE_TEST_ENABLED is "true" and the OpenAI key is set,
 * and never in production: the audio goes straight to OpenAI, which the
 * privacy page does not name yet (see server/CLAUDE.md, VOICE_TRANSCRIPTION_ENABLED).
 */
export function isRealtimeVoiceTestEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.REALTIME_VOICE_TEST_ENABLED === "true" &&
    !!process.env.AI_INTEGRATIONS_OPENAI_API_KEY
  );
}

export function buildRealtimeTestSecretParams(): ClientSecretCreateParams {
  return {
    expires_after: { anchor: "created_at", seconds: SECRET_LIFETIME_SECONDS },
    session: {
      type: "realtime",
      model: REALTIME_TEST_MODEL,
      instructions:
        "You are a friendly voice for a microphone test. Speak in short, " +
        "natural sentences. When asked to talk for a while, tell a long, " +
        "gentle story so the listener can practise interrupting you.",
      audio: {
        input: {
          // A phone held away from the face, on the speaker.
          noise_reduction: { type: "far_field" },
          turn_detection: {
            type: "semantic_vad",
            create_response: true,
            interrupt_response: true,
          },
          // Shown in the test log: an echo appears as a user turn nobody spoke.
          transcription: { model: "gpt-4o-mini-transcribe" },
        },
        output: { voice: "marin" },
      },
    },
  };
}

export interface RealtimeTestSecret {
  clientSecret: string;
  /** Seconds since the epoch. */
  expiresAt: number;
  model: string;
}

export async function mintRealtimeTestSecret(): Promise<RealtimeTestSecret> {
  const created = await getOpenAI().realtime.clientSecrets.create(
    buildRealtimeTestSecretParams(),
  );
  return {
    clientSecret: created.value,
    expiresAt: created.expires_at,
    model: REALTIME_TEST_MODEL,
  };
}
