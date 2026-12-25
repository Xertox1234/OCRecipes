// server/services/recipe-finder/ask-follow-ups.ts
import { aiChat } from "../../lib/ai-client";
import { chatSentKinds } from "../../lib/ai-sent-kinds";
import { OPENAI_TIMEOUT_FAST_MS } from "../../lib/openai";
import {
  sanitizeContextField,
  SYSTEM_PROMPT_BOUNDARY,
} from "../../lib/ai-safety";
import { createServiceLogger, toError } from "../../lib/logger";
import { transcriptJson, TRANSCRIPT_IS_DATA } from "./prompt-transcript";
import {
  clarifyingQuestionSchema,
  type ClarifyingQuestion,
  type RecipeDetails,
} from "@shared/schemas/recipe-finder";

const log = createServiceLogger("recipe-finder-follow-ups");

/** Defensive filter: the app already asks these on the adjust card. */
const ALREADY_ASKED = /\ballerg|\bservings?\b|\bspic|\bhow long\b|\btime\b/i;

/** The adjust card's followUps cap (recipeAdjustBlockSchema). */
const MAX_FOLLOW_UPS = 2;

/** 0–2 dish-specific follow-up questions. Never throws; [] on any failure. */
export async function askDishFollowUps(
  dish: string,
  details: RecipeDetails,
  transcript: { role: "user" | "assistant"; content: string }[],
): Promise<ClarifyingQuestion[]> {
  try {
    // sanitizeContextField (inside transcriptJson) also strips zero-width/bidi chars.
    const convo = transcriptJson(transcript, 6);
    const detailLines = [
      details.servings ? `Servings: ${details.servings}` : null,
      details.spice ? `Spice: ${details.spice}` : null,
      details.time ? `Time: ${details.time}` : null,
      details.ingredients.length
        ? `Ingredients mentioned: ${details.ingredients
            .map((i) => sanitizeContextField(i, 60))
            .join(", ")}`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    const response = await aiChat(
      "finder-dish-follow-ups",
      {
        temperature: 0,
        max_completion_tokens: 250,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `The user wants a recipe for the dish named in the user message. Ask 0–2 short multiple-choice questions ONLY about choices that change the recipe and that the conversation leaves open (e.g. protein choice, cooking method, using an ingredient they mentioned). Never ask about allergies, servings, spice level or cooking time — the app already asks those. If nothing is open, return {"questions": []}. Return JSON: {"questions": [{"question": string (max 12 words), "options": [2-4 short answers, max 4 words each]}]}

${SYSTEM_PROMPT_BOUNDARY}`,
          },
          {
            role: "user",
            content: `Dish: ${sanitizeContextField(dish, 80)}\n\n${TRANSCRIPT_IS_DATA}\n${convo}\n\nDetails so far:\n${detailLines || "(none)"}`,
          },
        ],
      },
      {
        timeout: OPENAI_TIMEOUT_FAST_MS,
        logged: { sent: chatSentKinds(transcript.length) },
      },
    );
    const content = response.choices[0]?.message?.content;
    if (!content) return [];
    const json: unknown = JSON.parse(content);
    const raw =
      json && typeof json === "object" && "questions" in json
        ? (json as { questions: unknown }).questions
        : undefined;
    if (!Array.isArray(raw)) return [];
    // Per item, so one malformed question drops only itself, not the batch.
    // A repeat is dropped too: validateAdjustAnswers takes one answer per
    // question, and the client answers each listed question.
    const valid: ClarifyingQuestion[] = [];
    for (const item of raw) {
      const parsed = clarifyingQuestionSchema.safeParse(item);
      if (
        parsed.success &&
        !ALREADY_ASKED.test(parsed.data.question) &&
        !valid.some((v) => v.question === parsed.data.question)
      ) {
        valid.push(parsed.data);
      }
    }
    return valid.slice(0, MAX_FOLLOW_UPS);
  } catch (error) {
    log.warn({ err: toError(error) }, "askDishFollowUps failed; no follow-ups");
    return [];
  }
}
