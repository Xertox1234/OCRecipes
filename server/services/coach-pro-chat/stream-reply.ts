import { streamVisibleText } from "../coach-reply-text";
import {
  generateCoachResponse,
  generateCoachProResponse,
  SAFETY_OVERRIDE_SENTINEL,
  PROVIDER_FAILURE_SENTINEL,
} from "../nutrition-coach";
import { CoachProviderFailureError } from "./empty-reply";
import type { CoachIntent } from "../coach-intent-classifier";
import { plainStatusLabel, toolStep } from "../coach-step-labels";
import { STANDARD_SAFETY_MESSAGE } from "../../lib/ai-safety";
import { flatRefusalReplacement, freeReplyShownText } from "./visible-reply";
import type {
  WriteCardBlock,
  WriteCardPayload,
} from "@shared/schemas/coach-write-cards";
import type { WriteCardProposal } from "../write-cards";
import { withdrawFoodLoggedAtOnce } from "./write-card-context";
import { createWriteCardProposalHandler } from "./write-card-proposal";
import { cardToolOptions, type CardCapability } from "./card-capability";
import type { TurnContext } from "./load-turn-context";
import type { CoachChatEvent, CoachChatParams } from "./types";

/** What the reply stage hands to finalize — plain data. */
export interface ReplyResult {
  fullResponse: string;
  safetyOverridden: boolean;
  /** Raw `offer_recipe` args when the model ended the turn with the offer. */
  offerToolArgs: string | null;
  writeCardProposal: WriteCardProposal | null;
  /** The grocery/pantry card's payload, worked out during its tool call. */
  writeCardPrepared: WriteCardPayload | null;
  /**
   * Coach roadmap T2: the food logged at once during a tool call (at most one
   * a turn). It stays logged whatever card the turn ends on.
   */
  loggedAtOnce: WriteCardBlock | null;
  /** Show-the-work: what this turn looked up, for the "Checked:" trail. */
  trailEntries: (string | null)[];
}

interface StreamArgs {
  params: CoachChatParams;
  turn: TurnContext;
  intent: CoachIntent;
  offerOn: boolean;
  /** The cards this turn may show, derived once at the top of the turn. */
  cards: CardCapability;
}

/** A turn's empty ReplyResult; a voice tool call starts from one too. */
export function newReplyResult(): ReplyResult {
  return {
    fullResponse: "",
    safetyOverridden: false,
    offerToolArgs: null,
    writeCardProposal: null,
    writeCardPrepared: null,
    loggedAtOnce: null,
    trailEntries: [],
  };
}

/** Sends a cached free-tier reply in 3 chunks with minimal delay. */
async function* replayCached(
  cachedResponse: string,
  isAborted: () => boolean,
): AsyncGenerator<CoachChatEvent, ReplyResult> {
  const reply = newReplyResult();
  const len = cachedResponse.length;
  const third = Math.ceil(len / 3);
  const chunks = [
    cachedResponse.slice(0, third),
    cachedResponse.slice(third, third * 2),
    cachedResponse.slice(third * 2),
  ].filter((c) => c.length > 0);
  for (let ci = 0; ci < chunks.length && !isAborted(); ci++) {
    reply.fullResponse += chunks[ci];
    yield { type: "content", content: chunks[ci] };
    if (ci < chunks.length - 1) {
      await new Promise((r) => setTimeout(r, 15));
    }
  }
  return reply;
}

async function* streamProReply(
  a: StreamArgs,
  /** Filled as the stream runs; the caller still holds it if the call throws. */
  reply: ReplyResult,
): AsyncGenerator<CoachChatEvent, ReplyResult> {
  const { params, turn, intent, offerOn, cards } = a;
  const { userId, isAborted, abortSignal } = params;
  /** Characters of visible text already sent to the client. */
  let sent = 0;

  for await (const chunk of generateCoachProResponse(
    turn.replyHistory,
    turn.context,
    userId,
    abortSignal,
    turn.profile,
    // Reuse the intent classified once at the top of the turn — skips a
    // redundant classifyIntent call inside the generator.
    intent,
    turn.tz,
    {
      offerRecipe: offerOn,
      // A4: a read tool, so it does not depend on write-card mode.
      ...(params.familyRead && { familyRead: true }),
      ...(params.historySearch && {
        historySearch: true,
        seenMessageIds: turn.searchExceptIds,
      }),
      // Only in write-card mode, so the options are unchanged without it.
      ...(cards.enabled && {
        ...cardToolOptions(cards, intent),
        // A turn shows at most one card: the last write tool call wins.
        onWriteCardProposal: createWriteCardProposalHandler({
          userId,
          conversationId: params.conversationId,
          turnKey: params.turnKey,
          tz: turn.tz,
          intent,
          planShopCard: cards.planShop,
          quickLog: cards.quickLog,
          isAborted,
          reply,
        }),
        planRecipePool: [],
      }),
    },
  )) {
    if (chunk.type === "provider_failure")
      throw new CoachProviderFailureError();
    // A later sentence failed the unsafe-advice check: replace everything
    // shown and save only the safety message (as the free tier does).
    if (chunk.type === "safety_override") {
      reply.fullResponse = STANDARD_SAFETY_MESSAGE;
      reply.safetyOverridden = true;
      if (!isAborted())
        yield { type: "safety_override", message: STANDARD_SAFETY_MESSAGE };
      break;
    }
    if (chunk.type === "tool_calls") {
      // Yielded immediately when the tools are detected, before they run —
      // surface the status event on the wire now instead of waiting for
      // the next content chunk.
      const calls =
        chunk.calls ??
        chunk.toolNames.map((name) => ({ name, arguments: "{}" }));
      for (const call of calls) {
        if (isAborted()) break;
        const step = toolStep(call, { writeCards: cards.enabled });
        reply.trailEntries.push(step.trail);
        // step first: a new client queues it and then ignores the plain
        // status, so the line never flickers between the two labels.
        yield { type: "step", label: step.label, tool: call.name };
        yield { type: "status", label: plainStatusLabel(call.name) };
      }
      if (isAborted()) break;
      continue;
    }
    // offer_recipe ends the generator; it is handled after the loop. A
    // client that already left gets nothing saved (as for plain text).
    if (chunk.type === "terminal_tool") {
      if (offerOn && !isAborted()) reply.offerToolArgs = chunk.args;
      break;
    }
    if (isAborted()) break;
    reply.fullResponse += chunk.content;
    // Only prose goes out: the card fence and the model's citation markup
    // are held back (cards arrive in the blocks event). The raw reply stays
    // in `fullResponse` for the parser.
    const visible = streamVisibleText(reply.fullResponse);
    if (visible.length > sent) {
      yield { type: "content", content: visible.slice(sent) };
      sent = visible.length;
    }
  }
  // The tail held back while more could follow (an unclosed citation opener,
  // a lone backtick) goes out now, so the shown text is the saved text.
  if (!reply.safetyOverridden && !isAborted()) {
    const tail = unsentTail(reply.fullResponse, sent);
    if (tail) yield { type: "content", content: tail };
  }
  return reply;
}

/** What of a finished reply's shown text has not been sent yet. */
function unsentTail(raw: string, sent: number): string {
  return streamVisibleText(raw, { finished: true }).slice(sent);
}

async function* streamFreeReply(
  a: StreamArgs,
): AsyncGenerator<CoachChatEvent, ReplyResult> {
  const { params, turn, intent } = a;
  const reply = newReplyResult();
  /** Characters of visible text already sent to the client. */
  let sent = 0;
  let overridden = false;
  for await (const chunk of generateCoachResponse(
    turn.messageHistory,
    turn.context,
    params.abortSignal,
    // Reuse the intent classified once at the top of the turn — skips a
    // redundant classifyIntent call inside the generator.
    intent,
    turn.tz,
  )) {
    if (params.isAborted()) break;
    if (chunk === PROVIDER_FAILURE_SENTINEL)
      throw new CoachProviderFailureError();
    if (chunk === SAFETY_OVERRIDE_SENTINEL) {
      reply.fullResponse = STANDARD_SAFETY_MESSAGE;
      overridden = true;
      yield { type: "safety_override", message: STANDARD_SAFETY_MESSAGE };
      break;
    }
    reply.fullResponse += chunk;
    const visible = streamVisibleText(reply.fullResponse);
    if (visible.length > sent) {
      yield { type: "content", content: visible.slice(sent) };
      sent = visible.length;
    }
  }
  // As for Coach Pro: flush the tail held back while more could follow.
  if (!overridden && !params.isAborted()) {
    const tail = unsentTail(reply.fullResponse, sent);
    if (tail) yield { type: "content", content: tail };
  }
  // Saved and cached as it was shown: without the model's citation markup,
  // and without a card fence the free tier never asked for. The safety
  // message has neither.
  reply.fullResponse = freeReplyShownText(reply.fullResponse);
  return reply;
}

/**
 * Coach roadmap T2: a food logged at once on a turn whose model call then
 * fails (a provider error mid-stream) never reaches finalizeTurn, so the user
 * would see only the error while the food stays logged with no card. It is
 * withdrawn before the error goes on.
 */
async function* streamProWithdrawingOnFailure(
  a: StreamArgs,
): AsyncGenerator<CoachChatEvent, ReplyResult> {
  const reply = newReplyResult();
  try {
    return yield* streamProReply(a, reply);
  } catch (err) {
    if (reply.loggedAtOnce) {
      await withdrawFoodLoggedAtOnce(reply.loggedAtOnce, a.params.userId);
    }
    throw err;
  }
}

/**
 * Streams the reply: the cached replay, else the tier's generator. Ends with
 * the safety re-scan, so it runs after the stream and before any persistence.
 */
export async function* streamReply(
  a: StreamArgs,
): AsyncGenerator<CoachChatEvent, ReplyResult> {
  const { params, turn, intent } = a;
  const { content, isCoachPro, isAborted } = params;

  const reply = turn.cachedResponse
    ? yield* replayCached(turn.cachedResponse, isAborted)
    : isCoachPro
      ? yield* streamProWithdrawingOnFailure(a)
      : yield* streamFreeReply(a);

  // The model itself sometimes answers a safety-sensitive turn (distress,
  // disordered eating) with only a bare refusal. Replace it like an unsafe
  // reply: the client swaps what it showed, and the supportive text is saved.
  const replacement =
    !reply.safetyOverridden && !isAborted()
      ? flatRefusalReplacement(content, reply.fullResponse, intent)
      : null;
  if (replacement) {
    reply.fullResponse = replacement;
    reply.safetyOverridden = true;
    yield { type: "safety_override", message: replacement };
  }
  return reply;
}
