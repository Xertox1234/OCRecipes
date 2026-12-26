// server/services/recipe-finder/run-turn.ts
import { randomUUID } from "node:crypto";
import type { AiSentKind } from "@shared/lib/ai-sends";
import { photoSentKinds } from "../../lib/ai-sent-kinds";
import { replayedMessages } from "../recipe-chat";
import type { ChatMessage, UserProfile } from "@shared/schema";
import {
  INSPIRED_DAILY_CARD_CAP,
  SUGGESTION_TTL_MS,
} from "@shared/schemas/inspired-recipes";
import type { FinderBlock, FinderFlow } from "@shared/schemas/recipe-finder";
import type { PremiumFeatures } from "@shared/types/premium";
import { storage } from "../../storage";
import {
  containsUnsafeCoachAdviceInValue,
  STANDARD_SAFETY_MESSAGE,
} from "../../lib/ai-safety";
import { extractQuery, extractOfferDetails } from "./extract-query";
import { askDishFollowUps } from "./ask-follow-ups";
import { buildAdjustBlock, validateAdjustAnswers } from "./adjust";
import { buildOfferBlock } from "./offer";
import { findCommunity } from "./find-community";
import { CommunitySearchUnavailableError } from "./community-unavailable";
import { findInspired } from "./find-inspired";
import { askClarifying } from "./ask-clarifying";
import { getSpoonacularDailyCap, isOnlineCatalogConfigured } from "./config";
import { getLatestFinderBlock } from "./entry";
import { finderFallbackText } from "@shared/lib/finder-fallback-text";
import {
  gateRecipeGeneration,
  buildFinderGenerationMessages,
  type GenerationMessages,
} from "./generate";
import {
  planFinderStep,
  type PlanOptions,
  finderOutcome,
  blockedGenerateBlock,
  type FinderCtx,
  type FinderInput,
  type FinderStep,
  type FinderStepResult,
} from "./transition";

export type FinderFeatures = Pick<
  PremiumFeatures,
  "catalogSave" | "recipeGeneration" | "dailyRecipeGenerations"
>;

export interface FinderTurnContext {
  userId: string;
  /** This turn's user row — the Generate / Spoonacular claims mark it. */
  userMessageId: number;
  history: ChatMessage[];
  profile: UserProfile | null | undefined;
  features: FinderFeatures;
  nextFlowId?: () => string;
  /** RECIPE_OFFER_ENABLED; absent/false = today's behaviour exactly. */
  offer?: boolean;
  /** Latest stored finder block (from prepareFinderTurn); the adjust-answer check needs it. */
  latest?: FinderBlock | null;
}

export type FinderTurnResult =
  | { kind: "ignored" }
  | { kind: "message"; content: string; block: FinderBlock }
  | { kind: "close"; content: "No problem." }
  | { kind: "plain"; content: string }
  | {
      kind: "generate";
      request: string;
      messages: GenerationMessages;
      /** For the log: what `messages` holds from before this turn. */
      alsoHolds: AiSentKind[];
      allergenDetail?: "extended";
    };

export function prepareFinderTurn(
  history: ChatMessage[],
  input: FinderInput,
  opts?: PlanOptions,
): { latest: FinderBlock | null; step: FinderStep } {
  const latest = getLatestFinderBlock(history);
  return { latest, step: planFinderStep(latest, input, opts) };
}

function recentTranscript(history: ChatMessage[]) {
  return history
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-6)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));
}

async function adjustMessage(
  flow: FinderFlow,
  ctx: FinderTurnContext,
  nextFlowId: string,
): Promise<FinderTurnResult> {
  const followUps = await askDishFollowUps(
    flow.dish ?? flow.query.q,
    flow.details ?? { ingredients: [], fromConversation: false },
    recentTranscript(ctx.history),
  );
  const block = buildAdjustBlock({
    flow,
    profile: ctx.profile,
    followUps,
    nextFlowId,
  });
  return { kind: "message", block, content: finderFallbackText(block) };
}

/**
 * The model-written text a finder card shows: clarifying questions, dish
 * follow-ups, inspired ideas. Stored community recipes are other users'
 * text, not advice, and are left alone.
 */
function modelWrittenCardText(block: FinderBlock): unknown {
  switch (block.type) {
    case "recipe_questions":
      return block.questions;
    case "recipe_adjust":
      return block.followUps;
    case "recipe_results":
      return block.source === "inspired" ? block.items : null;
    default:
      return null;
  }
}

/**
 * One finder step, with the output screen on any card the model wrote. Both
 * Coach and RecipeChef save and show this result directly, so a hit becomes
 * the standard safety message with no card (audit 2026-11-24, L93).
 */
export async function executeFinderStep(
  step: FinderStep,
  ctx: FinderTurnContext,
): Promise<FinderTurnResult> {
  const turn = await executeFinderStepUnscreened(step, ctx);
  if (
    turn.kind === "message" &&
    containsUnsafeCoachAdviceInValue(modelWrittenCardText(turn.block))
  ) {
    return { kind: "plain", content: STANDARD_SAFETY_MESSAGE };
  }
  return turn;
}

async function executeFinderStepUnscreened(
  step: FinderStep,
  ctx: FinderTurnContext,
): Promise<FinderTurnResult> {
  if (step.kind === "ignore") return { kind: "ignored" };
  const finderCtx: FinderCtx = {
    onlineConfigured: isOnlineCatalogConfigured(),
    canSearchOnline: ctx.features.catalogSave,
    canGenerate: ctx.features.recipeGeneration,
    nextFlowId: (ctx.nextFlowId ?? randomUUID)(),
  };

  switch (step.kind) {
    case "close":
      return { kind: "close", content: "No problem." };
    case "offer_from_text": {
      const { dish, details } = await extractOfferDetails(
        step.text,
        ctx.history,
      );
      if (!dish) {
        return { kind: "plain", content: "Which dish did you have in mind?" };
      }
      const block = buildOfferBlock(dish, details, finderCtx.nextFlowId);
      return { kind: "message", block, content: finderFallbackText(block) };
    }
    case "build_adjust":
      return adjustMessage(step.flow, ctx, finderCtx.nextFlowId);
    case "generate_with_settings": {
      // Validate BEFORE claiming: a rejected answer must cost nothing.
      if (
        ctx.latest?.type !== "recipe_adjust" ||
        ctx.latest.flow.flowId !== step.flow.flowId ||
        !validateAdjustAnswers(ctx.latest, step.answers)
      ) {
        return { kind: "ignored" };
      }
      const gate = await gateRecipeGeneration({
        userId: ctx.userId,
        userMessageId: ctx.userMessageId,
        canGenerate: finderCtx.canGenerate,
        dailyLimit: ctx.features.dailyRecipeGenerations,
      });
      if (gate.status !== "allowed") {
        const block = blockedGenerateBlock(
          step.flow,
          gate.status === "limit_reached"
            ? "generate_limit"
            : "generate_premium",
          finderCtx,
        );
        return { kind: "message", block, content: finderFallbackText(block) };
      }
      return {
        kind: "generate",
        request: step.flow.request,
        allergenDetail: "extended",
        alsoHolds: [
          "earlier_messages",
          ...(step.flow.details?.fromConversation
            ? photoSentKinds(replayedMessages(ctx.history))
            : []),
        ],
        messages: buildFinderGenerationMessages({
          mode: "adjusted",
          dish: step.flow.dish ?? step.flow.query.q,
          request: step.flow.request,
          details: step.flow.details ?? {
            ingredients: [],
            fromConversation: false,
          },
          settings: step.settings,
          answers: step.answers,
          history: ctx.history,
        }),
      };
    }
    default:
      break;
  }

  let result: FinderStepResult = { kind: "none" };
  switch (step.kind) {
    case "search_community": {
      const query = await extractQuery(step.request, {
        dietType: ctx.profile?.dietType ?? null,
        // A flow's request keeps what the user asked for in earlier turns.
        holdsEarlier:
          !!ctx.latest && step.request.startsWith(ctx.latest.flow.request),
      });
      try {
        const items = await findCommunity(query, ctx.userId, step.excludeIds);
        result = { kind: "community", query, items };
      } catch (err) {
        if (!(err instanceof CommunitySearchUnavailableError)) throw err;
        result = { kind: "community", query, items: [], unavailable: true };
      }
      break;
    }
    case "search_online": {
      // Premium gates the step. The DB-backed cap only decides whether
      // Spoonacular titles inspire the listing; past it, the listing comes
      // from the request + profile alone (inspired spec §4.1).
      if (!finderCtx.canSearchOnline) {
        result = { kind: "online", result: { status: "unavailable" } };
        break;
      }
      // Daily card cap (cost guard) — checked before any paid call.
      const cardsToday = await storage.countInspiredSuggestionsSince(
        ctx.userId,
        new Date(Date.now() - SUGGESTION_TTL_MS),
      );
      if (cardsToday >= INSPIRED_DAILY_CARD_CAP) {
        result = { kind: "online", result: { status: "unavailable" } };
        break;
      }
      const useSpoonacular =
        finderCtx.onlineConfigured &&
        (await storage.claimSpoonacularSearch(
          ctx.userId,
          ctx.userMessageId,
          getSpoonacularDailyCap(),
        ));
      result = {
        kind: "online",
        result: await findInspired({
          userId: ctx.userId,
          request: step.flow.request,
          query: step.flow.query,
          profile: ctx.profile,
          useSpoonacular,
        }),
      };
      break;
    }
    case "ask_clarifying":
      result = {
        kind: "questions",
        questions: await askClarifying(
          step.flow.request,
          recentTranscript(ctx.history),
        ),
      };
      break;
    case "generate":
      break;
  }

  const outcome = finderOutcome(step, result, finderCtx, {
    offer: ctx.offer === true,
  });
  if (outcome.kind === "ignore") return { kind: "ignored" };
  if (outcome.kind === "build_adjust") {
    return adjustMessage(outcome.flow, ctx, finderCtx.nextFlowId);
  }
  if (outcome.kind === "message") {
    return {
      kind: "message",
      block: outcome.block,
      content: finderFallbackText(outcome.block),
    };
  }
  const gate = await gateRecipeGeneration({
    userId: ctx.userId,
    userMessageId: ctx.userMessageId,
    canGenerate: finderCtx.canGenerate,
    dailyLimit: ctx.features.dailyRecipeGenerations,
  });
  if (gate.status !== "allowed") {
    const block = blockedGenerateBlock(
      outcome.flow,
      gate.status === "limit_reached" ? "generate_limit" : "generate_premium",
      finderCtx,
    );
    return { kind: "message", block, content: finderFallbackText(block) };
  }
  return {
    kind: "generate",
    request: outcome.request,
    // Only a flow that was already open gets here.
    alsoHolds: ["earlier_messages"],
    messages: buildFinderGenerationMessages({
      mode: "fresh",
      request: outcome.request,
    }),
  };
}
