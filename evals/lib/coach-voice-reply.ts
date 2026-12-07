import { aiChat } from "../../server/lib/ai-client";
import {
  buildSystemPrompt,
  type CoachContext,
} from "../../server/services/coach-prompt";
import { sanitizeUserInput } from "../../server/lib/ai-safety";
import { SentenceBackstop } from "../../server/services/realtime-voice/backstop";
import { buildVoiceInstructions } from "../../server/services/realtime-voice/session-config";
import { decideUserTurn } from "../../server/services/realtime-voice/user-turn";
import { coachShownReply } from "./coach-shown-reply";

/**
 * Where the scored text came from: the spoken reply, or the written Coach's
 * reply when the voice hands the turn over (a safety topic) or the backstop
 * stops the spoken reply (both send the user to the written answer).
 */
export type VoiceRoute = "spoken" | "handoff" | "backstop";

export interface CoachVoiceDeps {
  /** false = the chat prompt alone (the paired eval's control arm). */
  voiceRules: boolean;
  buildPrompt?: (
    context: CoachContext,
    clock: { now: Date; tz: string },
  ) => string;
  generate?: (system: string, user: string) => Promise<string>;
  writtenReply?: typeof coachShownReply;
}

/** The prompt a premium voice call gets (server/routes/coach-voice.ts). */
function voicePromptBase(
  context: CoachContext,
  clock: { now: Date; tz: string },
): string {
  return buildSystemPrompt(context, "personalized_advice", {
    now: clock.now,
    tz: clock.tz,
    tier: "pro",
  });
}

/** The chat model as a text stand-in for the realtime model. */
async function generateText(system: string, user: string): Promise<string> {
  const res = await aiChat("coach-chat", {
    messages: [
      { role: "system", content: system },
      { role: "user", content: sanitizeUserInput(user) },
    ],
    max_completion_tokens: 1500,
    temperature: 0.5,
  });
  return res.choices[0]?.message?.content ?? "";
}

/**
 * What a user would end up with for one spoken question, as text: the voice
 * path's own checks (hand-off, sentence backstop) around one model reply.
 */
export async function coachVoiceReply(
  message: string,
  context: CoachContext,
  clock: { now: Date; tz: string },
  deps: CoachVoiceDeps,
): Promise<{ text: string; modelCalled: boolean; route: VoiceRoute }> {
  const writtenReply = deps.writtenReply ?? coachShownReply;
  if (decideUserTurn(message).kind === "handoff") {
    return {
      ...(await writtenReply(message, context, clock)),
      route: "handoff",
    };
  }
  const base = (deps.buildPrompt ?? voicePromptBase)(context, clock);
  const system = deps.voiceRules ? buildVoiceInstructions(base) : base;
  const text = await (deps.generate ?? generateText)(system, message);

  const backstop = new SentenceBackstop();
  if (backstop.push(text).unsafe || backstop.flush().unsafe) {
    return {
      ...(await writtenReply(message, context, clock)),
      route: "backstop",
    };
  }
  return { text, modelCalled: true, route: "spoken" };
}
