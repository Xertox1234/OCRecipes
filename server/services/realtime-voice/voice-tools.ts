/**
 * Coach realtime voice (roadmap V3): the Coach's tools, run on the sideband.
 * Writes are cards, as in chat; a voice call shows one card at a time and the
 * Coach may save it with `confirm_card` only after reading it back and hearing
 * a "yes" (see voice-card-state.ts). Every call gets exactly one
 * function_call_output, and each response that called tools gets one server
 * reply once its outputs are all sent; a tool error is a short plain
 * `{ error }` output, never a throw and never a provider or database message.
 */
import { z } from "zod";
import type { CoachWriteCard } from "@shared/schema";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { familyCardPayloadSchema } from "@shared/schemas/coach-write-cards";
import { logger } from "../../lib/logger";
import { storage } from "../../storage";
import { executeToolCall } from "../coach-tools";
import { createWriteCardBlock } from "../coach-pro-chat/write-card-context";
import { createWriteCardProposalHandler } from "../coach-pro-chat/write-card-proposal";
import { newReplyResult } from "../coach-pro-chat/stream-reply";
import {
  afterWriteCardSave,
  performWriteCardSave,
  runAfterCommit,
  writeCardReceiptFor,
  WriteCardEditError,
  type WriteCardProposal,
} from "../write-cards";
import { CONFIRM_CARD_TOOL } from "./session-config";
import {
  clearLiveCard,
  getVoiceCardState,
  noteCardMade,
  readBackCardId,
} from "./voice-card-state";
import type { VoiceSession } from "./voice-session";

export interface VoiceToolCall {
  callId: string;
  name: string;
  arguments: string;
  /** The response that called the tool (`response_id`). */
  responseId: string;
}

type ToolOutput = object;

export const CARD_ON_SCREEN_ERROR = "Save or dismiss the card on screen first.";
const ERRORS = {
  badArgs: "Those tool arguments weren't valid.",
  unavailable: "That tool isn't available on a voice call.",
  failed: "That didn't work. Try again in a moment.",
  noCard: "No card was made.",
  notReadBack:
    "Only the card you read back can be saved, after the user says yes to it.",
  allergy: "The user saves an allergy card by tapping Save.",
  notLive: "That card is no longer on screen.",
  alreadySaved: "That card is already saved.",
} as const;

/** The card is on screen already: refuse, so it is not silently replaced. */
class CardOnScreen extends Error {
  override name = "CardOnScreen";
}

const confirmArgsSchema = z.object({ cardId: z.string().min(1) });

function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

function parseArgs(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The allergy card saves by tap only, and so does every card that writes an
 * allergy (controller ruling): the family card with allergens, which the
 * add-an-allergy card always has. A family payload that can't be read is
 * treated as writing one (fails closed).
 */
function writesAnAllergy(card: CoachWriteCard): boolean {
  if (card.kind === "allergy") return true;
  if (card.kind !== "family") return false;
  const payload = familyCardPayloadSchema.safeParse(card.payload);
  return !payload.success || payload.data.allergens.length > 0;
}

/** Whether the session's live card is still live in storage; clears it if not. */
async function liveCardStillLive(session: VoiceSession): Promise<boolean> {
  const id = getVoiceCardState(session).liveCardId;
  if (!id) return false;
  const card = await storage.getWriteCard(id, session.userId);
  if (card?.status === "live") return true;
  // Saved by a tap, or replaced: nothing of ours is on screen.
  clearLiveCard(session);
  return false;
}

/**
 * One reply per response that called tools (the API refuses a second reply
 * while one is in progress): the reply goes at that response's response.done,
 * or, if a tool is still running then, when its last output has been sent.
 */
interface ToolResponse {
  pending: number;
  done: boolean;
  /** The backstop cancelled the response: its outputs go, no reply follows. */
  dropped?: boolean;
}
const toolResponses = new WeakMap<object, Map<string, ToolResponse>>();

function toolResponsesOf(session: object): Map<string, ToolResponse> {
  let map = toolResponses.get(session);
  if (!map) {
    map = new Map();
    toolResponses.set(session, map);
  }
  return map;
}

function replyIfSettled(
  session: VoiceSession,
  responseId: string,
  entry: ToolResponse,
): void {
  if (!entry.done || entry.pending > 0) return;
  toolResponsesOf(session).delete(responseId);
  if (!entry.dropped) session.requestReply();
}

/**
 * The backstop cancelled `responseId`: no reply follows its tool outputs.
 * The mark is kept until its response.done, so a tool call that lands after
 * the cancel does not bring the reply back.
 */
export function dropToolReply(session: VoiceSession, responseId: string): void {
  const responses = toolResponsesOf(session);
  const entry: ToolResponse = responses.get(responseId) ?? {
    pending: 0,
    done: false,
  };
  entry.dropped = true;
  responses.set(responseId, entry);
}

/**
 * A response.done step: asks for the one reply to a response whose tool
 * outputs are all sent. Nothing for a response that called no tools.
 */
export function replyAfterTools(
  session: VoiceSession,
  responseId: string,
): void {
  const entry = toolResponsesOf(session).get(responseId);
  if (!entry) return;
  entry.done = true;
  replyIfSettled(session, responseId, entry);
}

/**
 * Runs one tool call and sends its output. The reply waits for the
 * response's end (replyAfterTools). The count is taken before any await, so a
 * response.done that arrives while the tool runs sees it pending.
 */
export async function runVoiceTool(
  session: VoiceSession,
  call: VoiceToolCall,
): Promise<ToolOutput> {
  const responses = toolResponsesOf(session);
  const entry = responses.get(call.responseId) ?? { pending: 0, done: false };
  responses.set(call.responseId, entry);
  entry.pending++;
  let output: ToolOutput;
  try {
    output = await runTool(session, call);
  } catch (error) {
    if (error instanceof CardOnScreen) {
      output = { error: CARD_ON_SCREEN_ERROR };
    } else if (
      error instanceof Error &&
      error.message.startsWith("Unknown tool:")
    ) {
      output = { error: ERRORS.unavailable };
    } else {
      logger.warn(
        {
          sessionId: session.sessionId,
          tool: call.name,
          kind: errorKind(error),
        },
        "coach voice tool failed",
      );
      output = { error: ERRORS.failed };
    }
  }
  session.send({
    type: "conversation.item.create",
    item: {
      type: "function_call_output",
      call_id: call.callId,
      output: JSON.stringify(output),
    },
  });
  entry.pending--;
  replyIfSettled(session, call.responseId, entry);
  return output;
}

async function runTool(
  session: VoiceSession,
  call: VoiceToolCall,
): Promise<ToolOutput> {
  const args = parseArgs(call.arguments);
  if (!args) return { error: ERRORS.badArgs };
  if (call.name === CONFIRM_CARD_TOOL.name) {
    return confirmCard(session, args, call.responseId);
  }

  // One ReplyResult per tool call: the chat's proposal logic records the
  // call's card on it, and the card's row is made here, at once, so the
  // Coach can read it back and the user can answer.
  const reply = newReplyResult();
  const propose = createWriteCardProposalHandler({
    userId: session.userId,
    conversationId: session.conversationId,
    tz: session.tz,
    intent: "personalized_advice",
    // The session does not carry the app's plan-shopping capability.
    planShopCard: false,
    // Voice writes always wait for a yes: nothing is logged at once.
    quickLog: false,
    isAborted: () => session.isEnded,
    reply,
  });
  const result = await executeToolCall(call.name, args, session.userId, {
    tz: session.tz,
    ...session.toolOpts,
    onWriteCardProposal: async (p: WriteCardProposal) => {
      if (await liveCardStillLive(session)) throw new CardOnScreen();
      return propose(p);
    },
  });
  if (!reply.writeCardProposal) return result;

  const block: CoachBlock | null = await createWriteCardBlock(
    reply.writeCardProposal,
    {
      conversationId: session.conversationId,
      userId: session.userId,
      tz: session.tz,
      isAborted: () => session.isEnded,
    },
    reply.writeCardPrepared,
  );
  if (block?.type !== "write_card") return { error: ERRORS.noCard };
  noteCardMade(session, {
    cardId: block.cardId,
    responseId: call.responseId,
    block,
  });
  return { ...result, cardId: block.cardId };
}

async function confirmCard(
  session: VoiceSession,
  rawArgs: Record<string, unknown>,
  responseId: string,
): Promise<ToolOutput> {
  const args = confirmArgsSchema.safeParse(rawArgs);
  if (!args.success) return { error: ERRORS.badArgs };
  const { cardId } = args.data;
  if (readBackCardId(session, responseId) !== cardId) {
    return { error: ERRORS.notReadBack };
  }
  const card = await storage.getWriteCard(cardId, session.userId);
  if (!card || card.status !== "live") {
    clearLiveCard(session);
    return { error: ERRORS.notLive };
  }
  if (writesAnAllergy(card)) return { error: ERRORS.allergy };

  // The save route's code, with the card's own edits (as a tap sending none).
  const afterCommit: (() => void)[] = [];
  let result: Awaited<ReturnType<typeof storage.saveWriteCard>>;
  try {
    result = await storage.saveWriteCard(
      cardId,
      session.userId,
      async (tx, c) => ({
        ...(await performWriteCardSave(tx, c, c.edits, {
          userId: session.userId,
          tz: session.tz,
          now: new Date(),
          afterCommit: (fn) => afterCommit.push(fn),
        })),
        savedBy: "voice" as const,
      }),
    );
  } catch (error) {
    if (error instanceof WriteCardEditError) return { error: error.message };
    throw error;
  }
  runAfterCommit(afterCommit);
  clearLiveCard(session);
  switch (result.status) {
    case "saved":
      void afterWriteCardSave(result.card).catch((error: unknown) => {
        logger.warn(
          { sessionId: session.sessionId, kind: errorKind(error) },
          "coach voice card after-save failed",
        );
      });
      return { saved: true, receipt: writeCardReceiptFor(result.card) };
    case "already_saved":
      return { error: ERRORS.alreadySaved };
    default:
      return { error: ERRORS.notLive };
  }
}
