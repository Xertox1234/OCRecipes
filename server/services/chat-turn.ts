/**
 * Chat turn engine for POST /api/chat/conversations/:id/messages: the
 * recipe/remix and coach loops, the per-type dispatch table and the
 * coach-disconnect settle. SSE framing lives in `../lib/sse` (one owner).
 * Never import `routes/chat` from here (circular-import rule,
 * docs/rules/architecture.md).
 */
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { storage } from "../storage";
import {
  CoachProviderFailureError,
  EmptyCoachReplyError,
} from "./coach-pro-chat/empty-reply";
import type { AuthenticatedRequest } from "../middleware/auth";
import { parseTimezone } from "../lib/civil-date";
import { SseSink, openSse } from "../lib/sse";
import type { PremiumFeatures } from "@shared/types/premium";
import { fireAndForget } from "../lib/fire-and-forget";
import {
  generateRecipeChatResponse,
  buildRecipeContext,
  buildRemixSystemPrompt,
} from "./recipe-chat";
import { remixConversationMetadataSchema } from "@shared/schemas/recipe-chat";
import { logger, toError } from "../lib/logger";
import { handleCoachChat, STANDARD_SAFETY_MESSAGE } from "./coach-pro-chat";
import {
  sanitizeContextField,
  containsUnsafeCoachAdvice,
  sanitizeSingleLineField,
} from "../lib/ai-safety";
import {
  buildRecipeReply,
  emptyRecipeReply,
  foldRecipeEvent,
} from "./recipe-reply-tail";
import { dropCommitmentCards, parseBlocksFromContent } from "./coach-blocks";
import { filterUnbackedBlocks } from "./coach-reply-block-filters";
import type { ChatConversation, ChatMessage } from "@shared/schema";
import type { finderActionSchema } from "@shared/schemas/recipe-finder";
import type { z } from "zod";
import {
  prepareFinderTurn,
  executeFinderStep,
  finderStatusLabel,
  type FinderInput,
  type GenerationMessages,
} from "./recipe-finder";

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
    /** Coach write cards (spec 2026-11-09). */
    writeCards?: true;
    /** Card kinds beyond the first three that this app can draw. */
    cardKinds?: (
      | "pantry"
      | "goals"
      | "allergy"
      | "plan_shop"
      | "quick_log"
      | "day_progress"
      | "week_progress"
      | "more_charts"
      | "label_compare"
      | "weekly_report"
      | "layout_panel"
      | "reminders"
      | "family"
      | "family_allergy"
    )[];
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

interface TurnContext extends TurnInput {
  state: TurnState;
  sink: SseSink;
  abortController: AbortController;
  /** Lets the settle phase tell whether the service already saved the reply. */
  coachTurnKey: string;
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
  const ctx: TurnContext = {
    ...input,
    state,
    sink,
    abortController,
    coachTurnKey: input.body.turnKey ?? randomUUID(),
  };

  try {
    await CONVERSATION_CONFIG[input.conversationType].stream(ctx);

    if (!state.aborted) {
      sink.send({ done: true });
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
    if (!state.aborted)
      sink.sendIfOpen({ error: "Failed to generate response" });
  } finally {
    sink.dispose();
  }

  await settleAbortedCoachTurn(ctx);
  res.end();
}

async function streamRecipeTurn(ctx: TurnContext): Promise<void> {
  const {
    req,
    conversation,
    conversationId: id,
    conversationType,
    features,
    sanitizedContent,
    userMessage,
    offerEnabled,
    finderHistory,
    recipeFinderInput,
    state,
    sink,
  } = ctx;
  const isRemixChat = conversationType === "remix";

  // ─── RECIPE FINDER STEP (RecipeChef, flag on) ────────
  let finderGeneration: GenerationMessages | null = null;
  let finderAllergenDetail: "extended" | undefined;
  if (recipeFinderInput) {
    const finderProfile = await storage.getUserProfile(req.userId);
    const { step, latest } = prepareFinderTurn(
      finderHistory,
      recipeFinderInput,
      { offer: offerEnabled },
    );
    const label = finderStatusLabel(step);
    if (label) {
      sink.send({ status: label });
    }
    const turn = await executeFinderStep(step, {
      userId: req.userId,
      userMessageId: userMessage.id,
      history: finderHistory,
      profile: finderProfile,
      features,
      offer: offerEnabled,
      latest,
    });
    const autoTitle = () => {
      if (!finderHistory.some((m) => m.role === "user")) {
        fireAndForget(
          "recipe-finder-auto-title",
          storage.updateChatConversationTitle(
            id,
            req.userId,
            sanitizedContent.slice(0, 50),
          ),
        );
      }
    };
    if (turn.kind === "close" || turn.kind === "plain") {
      // Plain reply, no block: the user row stays and the turn is
      // answered. Streamed as content, like a normal chat reply.
      await storage.createChatMessage(
        id,
        req.userId,
        "assistant",
        turn.content,
      );
      sink.sendIfOpen({ content: turn.content });
      autoTitle();
    } else if (turn.kind === "message") {
      await storage.createChatMessage(
        id,
        req.userId,
        "assistant",
        turn.content,
        { metadataVersion: 1, finder: turn.block },
      );
      sink.sendIfOpen(
        // Only the offer carries its question text: the client
        // shows it in the pending bubble before the refetch.
        // Every other block's event stays {finder} alone.
        turn.block.type === "recipe_offer"
          ? { finder: turn.block, content: turn.content }
          : { finder: turn.block },
      );
      autoTitle();
    } else if (turn.kind === "ignored") {
      // e.g. Find ideas on an inspired-ideas list — nothing to
      // answer, so don't leave a dangling user bubble.
      await storage.deleteChatMessage(userMessage.id, req.userId);
    } else if (turn.kind === "generate") {
      finderGeneration = turn.messages;
      finderAllergenDetail = turn.allergenDetail;
      // A round-1 search that found nothing falls through to
      // Generate: update the thinking bubble.
      if (step.kind !== "generate") {
        sink.send({ status: "Creating your recipe…" });
      }
    }
  }

  if (recipeFinderInput && !finderGeneration) return;

  const remixSourceId = isRemixChat
    ? remixConversationMetadataSchema.safeParse(conversation.metadata)?.data
        ?.sourceRecipeId
    : undefined;

  const [profile, history, sourceRecipe] = await Promise.all([
    storage.getUserProfile(req.userId),
    storage.getChatMessages(id, 10, req.userId),
    remixSourceId
      ? storage.getCommunityRecipe(remixSourceId, req.userId)
      : undefined,
  ]);

  // A finder Generate sends only the refined request (spec §3.1).
  const contextMessages = finderGeneration ?? buildRecipeContext(history);

  // For remix, build a specialized system prompt with the original recipe
  let remixPromptOverride: string | undefined;
  if (isRemixChat && sourceRecipe) {
    remixPromptOverride = buildRemixSystemPrompt(
      {
        title: sourceRecipe.title,
        ingredients: sourceRecipe.ingredients ?? [],
        instructions: sourceRecipe.instructions,
        dietTags: sourceRecipe.dietTags ?? [],
        description: sourceRecipe.description,
        difficulty: sourceRecipe.difficulty,
        timeEstimate: sourceRecipe.timeEstimate,
        servings: sourceRecipe.servings,
      },
      profile,
    );
  }

  const reply = emptyRecipeReply();

  const sanitizedScreenContext = ctx.body.screenContext
    ? sanitizeContextField(ctx.body.screenContext, 200)
    : undefined;

  for await (const event of generateRecipeChatResponse(
    contextMessages,
    profile,
    sanitizedScreenContext,
    remixPromptOverride || finderAllergenDetail
      ? {
          ...(remixPromptOverride
            ? { systemPromptOverride: remixPromptOverride }
            : {}),
          ...(finderAllergenDetail
            ? { allergenDetail: finderAllergenDetail }
            : {}),
        }
      : undefined,
  )) {
    // `aborted` flips here only via the byte cap or the SSE timeout — a
    // client disconnect never sets it on this path.
    if (state.aborted) break;

    const eventJson = JSON.stringify(event);
    if (sink.exceedsCap(eventJson)) break;

    if ("done" in event && event.done) {
      // Terminal event — handled after loop
    } else if (foldRecipeEvent(reply, event)) {
      sink.sendRaw(eventJson);
    } else if ("imageUnavailable" in event && event.imageUnavailable) {
      sink.sendRaw(eventJson);
    }
  }

  // Output safety screen (same check the coach runs). Recipe chat streams
  // progressively, so a hit can only REPLACE what was already shown: tell
  // the client to swap it out, and persist the standard message with no
  // recipe card or title. The card is checked as the decoded object the
  // client shows: the generator also accepts a bare JSON object with no
  // fence, which the text check cannot decode.
  const out = buildRecipeReply(reply, "Here's a recipe for you!");
  if (!state.aborted && out.unsafe) {
    sink.sendRaw(JSON.stringify({ safety_override: STANDARD_SAFETY_MESSAGE }));
    await storage.createChatMessage(
      id,
      req.userId,
      "assistant",
      STANDARD_SAFETY_MESSAGE,
      null,
    );
    return;
  }

  // Save the assistant message with the recipe in metadata. A disconnect
  // does not skip this (recipe/remix finish-and-save policy, P2-2026-09-24).
  if (!state.aborted && (reply.text || reply.recipe)) {
    await storage.createChatMessage(
      id,
      req.userId,
      "assistant",
      out.content,
      out.metadata,
    );
  }

  // Auto-title from the recipe name on the first exchange (fire-and-forget);
  // history.length is the count before this exchange. Same `aborted`
  // semantics as the persistence gate above.
  if (!state.aborted && reply.recipe && history.length <= 1) {
    fireAndForget(
      "recipe-chat-auto-title",
      storage.updateChatConversationTitle(id, req.userId, reply.recipe.title),
    );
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

  // Only a plan with family profiles can have the switch on, so skip the read
  // otherwise. A failed read turns family planning off for this turn
  // (get_family and add_family_allergy are simply not offered); the message
  // still goes through.
  let familyPlanningEnabled = false;
  if (features.familyProfiles) {
    try {
      familyPlanningEnabled = !!(await storage.getUserProfile(req.userId))
        ?.familyPlanningEnabled;
    } catch (err) {
      logger.warn(
        { err: toError(err) },
        "family planning switch read failed; off for this turn",
      );
    }
  }

  for await (const event of handleCoachChat({
    conversationId: id,
    userId: req.userId,
    content: sanitizedContent,
    safetyText: ctx.body.content,
    screenContext: ctx.body.screenContext,
    warmUpId: ctx.body.warmUpId,
    writeCards: ctx.body.writeCards,
    // The pantry card needs an app that can draw it and a plan with the pantry.
    pantryCard:
      !!ctx.body.cardKinds?.includes("pantry") && !!features.pantryTracking,
    // The goals card needs only an app that can draw it.
    goalsCard: !!ctx.body.cardKinds?.includes("goals"),
    // Coach roadmap A3: the reminders card needs only an app that draws it.
    remindersCard: !!ctx.body.cardKinds?.includes("reminders"),
    // A3: the family card needs an app that draws it and a plan with family
    // profiles, as the Family screen's create does.
    familyCard:
      !!ctx.body.cardKinds?.includes("family") && !!features.familyProfiles,
    // A4: the add-an-allergy card needs an app that draws it, family
    // profiles on the plan and the user's family-planning switch on (the
    // read above), as get_family does.
    familyAllergyCard:
      !!ctx.body.cardKinds?.includes("family_allergy") &&
      !!features.familyProfiles &&
      familyPlanningEnabled,
    // A4: the Coach reads the family when the plan has family profiles and the
    // user's own family-planning switch is on, read per request.
    familyRead: !!features.familyProfiles && familyPlanningEnabled,
    allergyCard: !!ctx.body.cardKinds?.includes("allergy"),
    planShopCard: !!ctx.body.cardKinds?.includes("plan_shop"),
    // Coach roadmap T2: the app shows a food log applied at once, with Undo.
    quickLog: !!ctx.body.cardKinds?.includes("quick_log"),
    // Coach roadmap T3: the app draws a day progress card and keeps it current.
    dayProgressCard: !!ctx.body.cardKinds?.includes("day_progress"),
    weekProgressCard: !!ctx.body.cardKinds?.includes("week_progress"),
    // Coach roadmap T4: the app draws ring, sparkline and heatmap charts.
    moreCharts: !!ctx.body.cardKinds?.includes("more_charts"),
    // T4: the app draws two scanned products side by side.
    labelCompareCard: !!ctx.body.cardKinds?.includes("label_compare"),
    // Coach roadmap A3: the app draws the weekly report card.
    weeklyReportCard: !!ctx.body.cardKinds?.includes("weekly_report"),
    // Coach roadmap C5: the app draws the layout panel.
    layoutPanelCard: !!ctx.body.cardKinds?.includes("layout_panel"),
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
      // Never cached, titled, or notebook-extracted — a partial.
      await storage.createChatMessage(
        id,
        req.userId,
        "assistant",
        partialText,
        blocks.length > 0 ? { blocks } : null,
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
