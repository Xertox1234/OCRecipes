/**
 * Chat turn engine for POST /api/chat/conversations/:id/messages: the
 * coach loop, the per-type dispatch table and the coach-disconnect
 * settle (the recipe/remix loop is in `./chat-turn-recipe`). SSE framing lives in `../lib/sse` (one owner).
 * Never import `routes/chat` from here (circular-import rule,
 * docs/rules/architecture.md).
 */
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { storage } from "../storage";
import type { ReplacedExchange } from "../storage/chat-quota";
import {
  CoachProviderFailureError,
  EmptyCoachReplyError,
} from "./coach-pro-chat/empty-reply";
import type { AuthenticatedRequest } from "../middleware/auth";
import { parseTimezone } from "../lib/civil-date";
import { SseSink, openSse } from "../lib/sse";
import type { PremiumFeatures } from "@shared/types/premium";
import {
  getAiCallContext,
  openTurnAiCallContext,
  type AiCallContext,
} from "../lib/ai-call-context";
import { withAiMetadata } from "../lib/ai-call-metadata";
import { streamRecipeTurn } from "./chat-turn-recipe";
import { logger, toError } from "../lib/logger";
import { handleCoachChat, STANDARD_SAFETY_MESSAGE } from "./coach-pro-chat";
import { isMainCoachConversation } from "@shared/lib/main-coach-conversation";
import {
  cardTurnFlags,
  readFamilyPlanningEnabled,
  readLookingBackAllowed,
  type CardRequest,
} from "./coach-pro-chat/card-request";
import {
  containsUnsafeCoachAdvice,
  sanitizeSingleLineField,
} from "../lib/ai-safety";
import { dropCommitmentCards, parseBlocksFromContent } from "./coach-blocks";
import { filterUnbackedBlocks } from "./coach-reply-block-filters";
import type { ChatConversation, ChatMessage } from "@shared/schema";
import type { finderActionSchema } from "@shared/schemas/recipe-finder";
import type { z } from "zod";
import type { FinderInput } from "./recipe-finder";

export type ConversationType = "coach" | "recipe" | "remix";
export type TurnFeatures = PremiumFeatures;
type TurnUser = NonNullable<Awaited<ReturnType<typeof storage.getUser>>>;

/** Everything the route resolved before the stream opens. */
export interface TurnInput {
  req: AuthenticatedRequest;
  res: Response;
  conversationId: number;
  conversation: ChatConversation;
  conversationType: ConversationType;
  features: TurnFeatures;
  user: TurnUser;
  sanitizedContent: string;
  body: {
    /** The message as sent; only the safety checks read it (L102). */
    content: string;
    screenContext?: string;
    warmUpId?: string;
    turnKey?: string;
    regenerateOf?: number;
    /** Coach write cards (spec 2026-11-09) and the kinds the app draws. */
    writeCards?: CardRequest["writeCards"];
    cardKinds?: CardRequest["cardKinds"];
    liveCard?: { cardId: string; edits: Record<string, unknown> };
  };
  userMessage: ChatMessage;
  finderEnabled: boolean;
  offerEnabled: boolean;
  finderAction: z.infer<typeof finderActionSchema> | undefined;
  finderHistory: ChatMessage[];
  recipeFinderInput: FinderInput | null;
}

/** Per-turn mutable state; read `aborted` through it, never copy (coach polls it). */
export interface TurnState {
  aborted: boolean;
  clientDisconnected: boolean;
  responseBytes: number;
  /** Coach path: the content actually delivered to the client. */
  streamedContent: string;
}

export interface TurnContext extends TurnInput {
  state: TurnState;
  sink: SseSink;
  abortController: AbortController;
  /** Lets the settle phase tell whether the service already saved the reply. */
  coachTurnKey: string;
  /**
   * Coach v2 step 1: the coach turn's record-only AI call context. Made here,
   * not in handleCoachChat, because the stopped-turn save runs after the
   * generator and must still read the turn's calls.
   */
  aiCallContext: AiCallContext;
}

/** What differs per conversation type — the single dispatch table. */
export const CONVERSATION_CONFIG: Record<
  ConversationType,
  {
    featureKey: "recipeGeneration" | "aiCoach";
    featureLabel: string;
    dailyLimit: (f: TurnFeatures) => number;
    limitMessage: (f: TurnFeatures) => string;
    stream: (ctx: TurnContext) => Promise<void>;
  }
> = {
  coach: {
    featureKey: "aiCoach",
    featureLabel: "AI Coach",
    dailyLimit: (f) =>
      f.coachPro ? f.coachProDailyMessages : f.dailyCoachMessages,
    limitMessage: (f) =>
      f.coachPro
        ? "Daily Coach Pro message limit reached"
        : "Daily chat message limit reached",
    stream: streamCoachTurn,
  },
  recipe: {
    featureKey: "recipeGeneration",
    featureLabel: "Recipe Generation",
    dailyLimit: (f) => f.dailyRecipeGenerations,
    limitMessage: () => "Daily recipe generation limit reached",
    stream: streamRecipeTurn,
  },
  remix: {
    featureKey: "recipeGeneration",
    featureLabel: "Recipe Remix",
    dailyLimit: (f) => f.dailyRecipeGenerations,
    limitMessage: () => "Daily recipe generation limit reached",
    stream: streamRecipeTurn,
  },
};

/**
 * Open the SSE stream and run the turn: stream via the type's loop, report
 * errors, settle a coach disconnect, end the response.
 */
export async function runTurn(input: TurnInput): Promise<void> {
  const { res, conversationId: id } = input;
  openSse(res);

  // Client disconnect aborts the model stream via this controller (M8).
  // Listen on `res`, not `req`: express.json() already consumed the body, so
  // the request's "close" fired before this line. `!res.writableFinished`
  // separates a dropped client from our own res.end(). Coach path only: a
  // recipe/remix partial is half a JSON recipe, so that path keeps finishing
  // and saving after a disconnect rather than burning quota for nothing.
  const isCoachPath = input.conversationType === "coach";
  const abortController = new AbortController();
  const state: TurnState = {
    aborted: false,
    clientDisconnected: false,
    responseBytes: 0,
    streamedContent: "",
  };
  res.on("close", () => {
    if (res.writableFinished || !isCoachPath) return;
    state.clientDisconnected = true;
    state.aborted = true;
    abortController.abort();
  });

  const sink = new SseSink(res, id, state, abortController);
  // pino-http's genReqId always returns a UUID string (request-context.ts).
  const requestId = String(input.req.id);
  const ctx: TurnContext = {
    ...input,
    state,
    sink,
    abortController,
    coachTurnKey: input.body.turnKey ?? randomUUID(),
    // An eval or smoke run's open context is the one the service records
    // into, so the stopped-turn save must read that same object.
    aiCallContext: getAiCallContext() ?? openTurnAiCallContext(requestId),
  };

  // A failed Regenerate has ended: its question is gone, so nothing may be
  // saved as its answer, even if the app leaves now.
  let endedAsFailed = false;
  try {
    await CONVERSATION_CONFIG[input.conversationType].stream(ctx);

    if (!state.aborted) {
      // Before the app hears it is over: it re-reads the chat then.
      await settleReplaced(ctx);
      // Coach v2 step 1: the id the reply's metadata.ai is saved under, so a
      // bug report can name the turn.
      sink.send(isCoachPath ? { done: true, requestId } : { done: true });
    }
  } catch (error) {
    // A client disconnect aborts the model stream, which throws —
    // the expected exit, so log it at debug rather than error.
    if (state.clientDisconnected) {
      logger.debug(
        { err: toError(error) },
        "chat stream ended by client disconnect",
      );
    } else if (
      error instanceof EmptyCoachReplyError ||
      error instanceof CoachProviderFailureError
    ) {
      // Nothing was delivered, so the message and its daily-limit claim go
      // back (paid finder claims on the row stay, as in the disconnect
      // refund). warn, not error: an empty reply is the provider answering
      // with nothing, and a provider failure was already logged at error by
      // the generator (audit 2026-11-24, L47 and M13).
      logger.warn(
        { conversationId: input.conversationId },
        error instanceof EmptyCoachReplyError
          ? "coach reply was empty"
          : "coach provider failed",
      );
      // Before the error goes out: the app re-reads the chat when it gets it.
      try {
        await storage.refundUndeliveredMessage(
          ctx.userMessage.id,
          input.req.userId,
        );
      } catch (err) {
        logger.error(
          { err: toError(err) },
          "failed to refund an undelivered coach reply",
        );
      }
    } else {
      logger.error({ err: toError(error) }, "chat streaming error");
    }
    if (!state.aborted) endedAsFailed = await settleReplaced(ctx);
    if (!state.aborted)
      sink.sendIfOpen({ error: "Failed to generate response" });
  } finally {
    sink.dispose();
  }

  if (!endedAsFailed) {
    await settleAbortedCoachTurn(ctx);
    // Last, once a stopped turn's partial answer is saved or refunded.
    if (state.aborted) await settleReplaced(ctx);
  }
  res.end();
}

/** Regenerate: the exchange this turn replaces. */
function replacedExchange({
  body,
  userMessage,
}: TurnInput): ReplacedExchange | undefined {
  return body.regenerateOf === undefined
    ? undefined
    : { from: body.regenerateOf, before: userMessage.id };
}

/**
 * Ends a Regenerate (`settleRegenerate`). A failure leaves both exchanges in
 * the chat, which loses nothing. True when there was one to end, and it did.
 */
async function settleReplaced(ctx: TurnContext): Promise<boolean> {
  const replaced = replacedExchange(ctx);
  if (!replaced) return false;
  try {
    await storage.settleRegenerate(
      ctx.req.userId,
      ctx.conversationId,
      replaced,
      ctx.coachTurnKey,
    );
    return true;
  } catch (err) {
    logger.error(
      { err: toError(err), conversationId: ctx.conversationId },
      "failed to settle a regenerated coach turn",
    );
    return false;
  }
}

async function streamCoachTurn(ctx: TurnContext): Promise<void> {
  const {
    req,
    conversationId: id,
    features,
    user,
    sanitizedContent,
    userMessage,
    finderEnabled,
    finderAction,
    state,
    sink,
    abortController,
    coachTurnKey,
  } = ctx;

  const [familyPlanningEnabled, historySearch] = await Promise.all([
    readFamilyPlanningEnabled(req.userId, features),
    readLookingBackAllowed(req.userId, features),
  ]);

  for await (const event of handleCoachChat({
    aiCallContext: ctx.aiCallContext,
    conversationId: id,
    userId: req.userId,
    content: sanitizedContent,
    safetyText: ctx.body.content,
    mainConversation: isMainCoachConversation(ctx.conversation),
    screenContext: ctx.body.screenContext,
    warmUpId: ctx.body.warmUpId,
    replaced: replacedExchange(ctx),
    ...cardTurnFlags(ctx.body, features, familyPlanningEnabled),
    historySearch,
    liveCard: ctx.body.liveCard,
    turnKey: coachTurnKey,
    isCoachPro: !!features.coachPro,
    user: {
      dailyCalorieGoal: user.dailyCalorieGoal,
      dailyProteinGoal: user.dailyProteinGoal,
      dailyCarbsGoal: user.dailyCarbsGoal,
      dailyFatGoal: user.dailyFatGoal,
      weight: user.weight,
      goalWeight: user.goalWeight,
      measurementUnit: user.measurementUnit,
    },
    tz: parseTimezone(req.headers["x-timezone"]),
    isAborted: () => state.aborted,
    abortSignal: abortController.signal,
    finder:
      finderEnabled && features.coachPro
        ? {
            action: finderAction,
            userMessageId: userMessage.id,
            features: {
              catalogSave: features.catalogSave,
              recipeGeneration: features.recipeGeneration,
              dailyRecipeGenerations: features.dailyRecipeGenerations,
            },
          }
        : undefined,
  })) {
    if (state.aborted) break;
    const eventJson = JSON.stringify(
      event.type === "content"
        ? { content: event.content }
        : event.type === "status"
          ? { status: event.label }
          : event.type === "step"
            ? { step: event.label }
            : event.type === "safety_override"
              ? { safety_override: event.message }
              : { blocks: event.blocks },
    );
    if (sink.exceedsCap(eventJson)) break;
    if (event.type === "content") state.streamedContent += event.content;
    // The override replaces what the client shows, as it does the service's
    // own fullResponse. Defensive: a delivered override must never count as
    // "nothing streamed" (refund) if a close ever lands before the save.
    else if (event.type === "safety_override")
      state.streamedContent = event.message;
    sink.sendRaw(eventJson);
  }
}

/**
 * H6 — the turn stopped mid-answer (the client left, the SSE timeout fired or
 * the size cap tripped). The user message is already quota-counted,
 * so refund it (nothing streamed) or keep what they paid for as the assistant
 * reply (something streamed) — refunding delivered content would let a client
 * read an answer and abort just before `done` to get the message free.
 */
async function settleAbortedCoachTurn(ctx: TurnContext): Promise<void> {
  const { req, conversationId: id, features, userMessage, coachTurnKey } = ctx;
  const { streamedContent } = ctx.state;
  // Any coach abort, not only a disconnect: the SSE timeout and the size cap
  // end the response themselves, and finalizeTurn skips an aborted turn, so
  // without this the answer the user saw was never saved (audit 2026-11-24,
  // L43). Recipe/remix turns keep their own handling.
  if (!ctx.state.aborted || ctx.conversationType !== "coach") return;
  try {
    // Skip if the service's own write landed before the close did.
    const alreadyPersisted = await storage.getChatMessageByTurnKey(
      id,
      coachTurnKey,
    );
    if (alreadyPersisted) return;
    const parsedPartial = features.coachPro
      ? parseBlocksFromContent(streamedContent)
      : { text: streamedContent.trim(), blocks: [] };
    // The stream sends prose only (no fence), and the parser drops a
    // half-written fence itself.
    const strippedText = parsedPartial.text;
    // Free-tier deltas stream BEFORE the service's end-of-response
    // safety check, so a partial cut mid-stream was never vetted.
    const partialText = containsUnsafeCoachAdvice(strippedText)
      ? STANDARD_SAFETY_MESSAGE
      : strippedText;
    // The same card filters as a finished turn (audit 2026-11-24 R68), read
    // only when there are cards to filter.
    let blocks = parsedPartial.blocks;
    if (blocks.length > 0) {
      const [notebookEntries, profile] = await Promise.all([
        storage.getActiveNotebookEntries(req.userId),
        storage.getUserProfile(req.userId),
      ]);
      blocks = filterUnbackedBlocks(
        blocks,
        notebookEntries,
        // As the coach context reads them (coach-context-builder).
        (profile?.allergies ?? [])
          .filter((a) => a?.name)
          .map((a) => sanitizeSingleLineField(a.name, 100)),
      );
    }
    // Coach's notes are paused: a commitment card would save nothing.
    if (
      blocks.some((b) => b.type === "commitment_card") &&
      (await storage.areCoachNotesPaused(req.userId))
    ) {
      blocks = dropCommitmentCards(blocks);
    }
    if (!partialText && blocks.length === 0) {
      // Nothing reached the user: the message and its daily-limit claim
      // go, which hands the slot back. Paid recipe-finder claims on the
      // row stay, so this refund never hands a paid slot back (#1151).
      await storage.refundUndeliveredMessage(userMessage.id, req.userId);
    } else {
      // Never cached, titled, or notebook-extracted — a partial. It still
      // carries the calls that made it (Coach v2 step 1).
      await storage.createChatMessage(
        id,
        req.userId,
        "assistant",
        partialText,
        withAiMetadata(
          blocks.length > 0 ? { blocks } : null,
          ctx.aiCallContext,
        ),
        coachTurnKey,
      );
    }
  } catch (error) {
    logger.error(
      { err: toError(error) },
      "failed to settle aborted coach turn",
    );
  }
}
