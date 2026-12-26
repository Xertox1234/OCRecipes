/**
 * The recipe and remix loop of a chat turn, including the recipe-finder steps.
 * Moved from `./chat-turn`, whose dispatch table calls it. The import back is
 * type-only, so there is no runtime cycle.
 */
import { storage } from "../storage";
import { sanitizeContextField } from "../lib/ai-safety";
import { fireAndForget } from "../lib/fire-and-forget";
import {
  generateRecipeChatResponse,
  buildRecipeContext,
  buildRemixSystemPrompt,
} from "./recipe-chat";
import { remixConversationMetadataSchema } from "@shared/schemas/recipe-chat";
import { STANDARD_SAFETY_MESSAGE } from "./coach-pro-chat";
import {
  buildRecipeReply,
  emptyRecipeReply,
  foldRecipeEvent,
} from "./recipe-reply-tail";
import {
  prepareFinderTurn,
  executeFinderStep,
  finderStatusLabel,
  type GenerationMessages,
} from "./recipe-finder";
import type { TurnContext } from "./chat-turn";
import type { AiSentKind } from "@shared/lib/ai-sends";
import { photoSentKinds } from "../lib/ai-sent-kinds";

export async function streamRecipeTurn(ctx: TurnContext): Promise<void> {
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
  let finderAlsoHolds: AiSentKind[] | undefined;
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
      finderAlsoHolds = turn.alsoHolds;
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
    {
      systemPromptOverride: remixPromptOverride,
      allergenDetail: finderAllergenDetail,
      alsoHolds: finderAlsoHolds ?? photoSentKinds(history),
    },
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
