/**
 * Coach realtime voice (roadmap V3): what the call's session is set up with.
 * The Coach's chat prompt and chat tools, reshaped for the Realtime API, plus
 * the voice rules and the plan's fixed audio settings.
 */
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type {
  RealtimeFunctionTool,
  RealtimeSessionCreateRequest,
} from "openai/resources/realtime/realtime";
import type { ExecuteToolOptions } from "../coach-tools/types";
import type { CardCapability } from "../coach-pro-chat/card-capability";
import { REALTIME_VOICE_MODEL, VOICE_LINES } from "./config";

/**
 * Chat tools nest the function (`{type, function:{name, ...}}`); realtime
 * tools are flat (`{type:"function", name, ...}`). Non-function tools are
 * dropped: the Coach registers none.
 */
export function toRealtimeTools(
  tools: ChatCompletionTool[],
): RealtimeFunctionTool[] {
  return tools.flatMap((t) =>
    t.type === "function"
      ? [
          {
            type: "function" as const,
            name: t.function.name,
            description: t.function.description,
            parameters: t.function.parameters,
          },
        ]
      : [],
  );
}

/**
 * Voice only (never in the chat's TOOL_REGISTRY): saves the card the Coach
 * read back, on the user's spoken yes. voice-tools.ts runs it and refuses
 * anything else (an unanswered card, an allergy card, a card no longer live).
 */
export const CONFIRM_CARD_TOOL: RealtimeFunctionTool = {
  type: "function",
  name: "confirm_card",
  description:
    'Save the card you just read back, only when the user answered "Save it?" with yes. Never for an allergy card.',
  parameters: {
    type: "object",
    properties: {
      cardId: {
        type: "string",
        description: "The cardId the tool result gave for that card.",
      },
    },
    required: ["cardId"],
    additionalProperties: false,
  },
};

/**
 * The tool options for a call. Writes are always cards in voice. The family
 * card (add_family_member) is never offered: the Coach says where to add a
 * family member instead (VOICE_LINES.familyInChat).
 */
export function voiceToolOptions(
  cap: CardCapability,
  familyRead: boolean,
): ExecuteToolOptions {
  return {
    writeCards: true,
    ...(cap.kinds.has("pantry") && { pantryCard: true }),
    ...(cap.kinds.has("goals") && { goalsCard: true }),
    ...(cap.kinds.has("reminders") && { remindersCard: true }),
    ...(cap.kinds.has("family_allergy") && { familyAllergyCard: true }),
    familyRead,
  };
}

/** The session posted with the call (plan, Global Constraints). */
export function buildVoiceSession(a: {
  instructions: string;
  tools: RealtimeFunctionTool[];
}): RealtimeSessionCreateRequest {
  return {
    type: "realtime",
    model: REALTIME_VOICE_MODEL,
    instructions: a.instructions,
    tools: a.tools,
    audio: {
      input: {
        transcription: { model: "gpt-4o-mini-transcribe" },
        noise_reduction: { type: "far_field" },
        // The server checks each user turn before asking for a reply, so the
        // model never answers on its own.
        turn_detection: {
          type: "semantic_vad",
          create_response: false,
          interrupt_response: true,
        },
      },
      output: { voice: "marin" },
    },
  };
}

/** The chat prompt plus the rules for talking instead of typing. */
export function buildVoiceInstructions(chatPrompt: string): string {
  return [
    chatPrompt,
    "",
    "VOICE CALL",
    "You are on a voice call with the user. Everything you say is spoken aloud.",
    "- Speak in short spoken sentences. Short, not bare: still use the user's own goals and numbers, and end with one next step or offer.",
    '- When a tool puts a card on screen, read the card back in a sentence and ask "Save it?".',
    "- Call `confirm_card` only when the user says yes in answer to that question.",
    `- For an allergy card, say "${VOICE_LINES.allergyOnScreen}" and never call \`confirm_card\`: the user saves it by tapping.`,
    `- If the user wants to add a family member, say "${VOICE_LINES.familyInChat}"`,
    "- Never read charts, comparisons or quick replies aloud.",
  ].join("\n");
}
