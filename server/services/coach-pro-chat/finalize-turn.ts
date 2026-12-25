import type { CoachIntent } from "../coach-intent-classifier";
import { EmptyCoachReplyError } from "./empty-reply";
import { storage } from "../../storage";
import { fireAndForget } from "../../lib/fire-and-forget";
import { filterUnbackedBlocks } from "../coach-reply-block-filters";
import { dropCommitmentCards, parseBlocksFromContent } from "../coach-blocks";
import { buildTrail } from "../coach-step-labels";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import {
  createWriteCardBlock,
  withdrawFoodLoggedAtOnce,
} from "./write-card-context";
import { deliverOfferToolCall, persistCoachReply } from "./offer-delivery";
import { extractAndStoreNotebook } from "./notebook";
import type { TurnContext } from "./load-turn-context";
import type { ReplyResult } from "./stream-reply";
import type { CoachChatEvent, CoachChatParams } from "./types";
import { buildComposedCardBlock } from "../composed-card";
import { buildDayLogBlock } from "../day-log";
import { buildDayProgressBlock } from "../day-progress";
import { buildGroceryListBlock } from "../grocery-list-card";
import { buildMyRecipeBlock } from "../my-recipe-card";
import { buildWeekPlanBlock } from "../week-plan";
import { buildWeekProgressBlock } from "../week-progress";
import { dropMoreCharts } from "../more-charts";
import { buildLabelCompareBlock } from "../label-compare";
import { buildWeeklyReportBlock } from "../weekly-report-card";
import { buildLayoutPanelBlock } from "../layout-panel";
import { createServiceLogger, toError } from "../../lib/logger";

const log = createServiceLogger("coach-pro-chat");

interface ReplyBlocks {
  textContent: string;
  blocks: CoachBlock[];
  wroteCard: boolean;
  /** The food logged at once during the turn leads the blocks (T2). */
  loggedShown: boolean;
}

/** The free tier's reply is plain text: no blocks, no card, no trail. */
function freeReplyBlocks(reply: ReplyResult): ReplyBlocks {
  return {
    textContent: reply.fullResponse,
    blocks: [],
    wroteCard: false,
    loggedShown: false,
  };
}

/**
 * Coach roadmap T3: a progress card the reply asked for (the day's or the
 * week's), placed before its quick replies. One that can't be read is left
 * off; the reply still says how it is going. A build that returns null had
 * nothing to show, which is not a failure: no card, and nothing logged.
 */
async function withProgressCard(
  blocks: CoachBlock[],
  build: () => Promise<CoachBlock | null>,
  what:
    | "Day progress"
    | "Week progress"
    | "Week plan"
    | "Grocery list"
    | "My recipe"
    | "Label compare"
    | "Weekly report"
    | "Layout panel"
    | "Composed",
): Promise<CoachBlock[]> {
  let card: CoachBlock | null;
  try {
    card = await build();
  } catch (err) {
    log.warn({ err: toError(err) }, `${what} card could not be built`);
    return blocks;
  }
  if (!card) return blocks;
  const at = blocks.findIndex((b) => b.type === "quick_replies");
  return at === -1
    ? [...blocks, card]
    : [...blocks.slice(0, at), card, ...blocks.slice(at)];
}

/**
 * The allergy card step (Coach roadmap T1), shared by the chat and a voice
 * call: the first "Add X to your allergies" action card becomes an allergy
 * write card, placed last. `card` is null, and the blocks are unchanged, when
 * there is no such action card or no card can be built (no health-data
 * consent on record: the profile screen asks for it). The caller decides
 * whether the turn may have the card at all.
 */
export async function allergyCardFromBlocks(
  blocks: CoachBlock[],
  ctx: {
    conversationId: number;
    userId: string;
    tz: string;
    isAborted?: () => boolean;
  },
): Promise<{ blocks: CoachBlock[]; card: CoachBlock | null }> {
  const allergyAt = blocks.findIndex(
    (b) => b.type === "action_card" && b.action.type === "add_allergy",
  );
  const allergyBlock = blocks[allergyAt];
  if (
    allergyBlock?.type !== "action_card" ||
    allergyBlock.action.type !== "add_allergy"
  ) {
    return { blocks, card: null };
  }
  const card = await createWriteCardBlock(
    { kind: "allergy", args: { allergen: allergyBlock.action.allergen } },
    ctx,
  );
  if (!card) return { blocks, card: null };
  return { blocks: [...blocks.filter((_, i) => i !== allergyAt), card], card };
}

/**
 * Coach Pro: parse blocks, build the write card, lead with the trail. The card
 * eval calls it too, so it scores the cards a user would see.
 */
export async function proReplyBlocks(
  params: CoachChatParams,
  turn: TurnContext,
  reply: ReplyResult,
): Promise<ReplyBlocks> {
  const { conversationId, userId, isAborted } = params;
  const { fullResponse } = reply;
  let blocks: CoachBlock[] = [];
  let textContent = fullResponse;
  if (fullResponse) {
    const parsedBlocks = parseBlocksFromContent(fullResponse);
    textContent = parsedBlocks.text;
    // R1: a reply may cite only confirmed entries the prompt was given.
    blocks = filterUnbackedBlocks(
      parsedBlocks.blocks,
      turn.notebookEntries,
      turn.context.dietaryProfile.allergies.map((a) => a.name),
    );
    // Coach's notes are paused: accepting a commitment card would save
    // nothing, so a card the model wrote anyway never reaches the screen.
    if (turn.context.notesPaused) blocks = dropCommitmentCards(blocks);
    // Coach roadmap T4: an app that did not say it draws the newer chart
    // kinds would drop them, leaving the reply pointing at nothing.
    if (!(params.writeCards && params.moreCharts)) {
      blocks = dropMoreCharts(blocks);
    }
    // Only for an app that declared the card (its prompt offered it), and
    // not under a safety message that replaced the reply.
    const cardsShown =
      params.writeCards && !reply.safetyOverridden && !isAborted();
    // Coach v2 Phase 5: the card the reply composed. First, so that it stands
    // in for a panel or week card asked for beside it only when it was made.
    const { composed } = parsedBlocks;
    if (cardsShown && composed && params.composedCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildComposedCardBlock(composed, { userId, tz: turn.tz }),
        "Composed",
      );
    }
    const composedShown = blocks.some((b) => b.type === "composed_card");
    const { dayProgress } = parsedBlocks;
    if (cardsShown && dayProgress && params.dayProgressCard) {
      const buildDay = params.dayLogCard
        ? buildDayLogBlock
        : buildDayProgressBlock;
      blocks = await withProgressCard(
        blocks,
        () =>
          buildDay(dayProgress, {
            userId,
            tz: turn.tz,
            user: params.user,
          }),
        "Day progress",
      );
    }
    // Coach roadmap C5: one card per reply, and a panel the app can draw is
    // the richer answer, so it replaces a week card asked for beside it.
    const panelShown = Boolean(parsedBlocks.layout && params.layoutPanelCard);
    // After the day card, so a reply with both reads today, then the week.
    if (
      cardsShown &&
      parsedBlocks.weekProgress &&
      params.weekProgressCard &&
      !panelShown &&
      !composedShown
    ) {
      blocks = await withProgressCard(
        blocks,
        () =>
          buildWeekProgressBlock({ userId, tz: turn.tz, user: params.user }),
        "Week progress",
      );
    }
    // Coach v2 Phase 4: the meals planned for the next seven days.
    if (cardsShown && parsedBlocks.weekPlan && params.weekPlanCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildWeekPlanBlock({ userId, tz: turn.tz }),
        "Week plan",
      );
    }
    // Coach v2 Phase 4: the list the reply named, read for this user.
    const { groceryList } = parsedBlocks;
    if (cardsShown && groceryList && params.groceryListCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildGroceryListBlock(groceryList, userId),
        "Grocery list",
      );
    }
    // Coach v2 Phase 4: the user's own recipe the reply named.
    const { myRecipe } = parsedBlocks;
    if (cardsShown && myRecipe && params.myRecipeCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildMyRecipeBlock(myRecipe, userId),
        "My recipe",
      );
    }
    // Coach roadmap T4: the two scans the reply named, read for this user.
    const { labelCompare } = parsedBlocks;
    if (cardsShown && labelCompare && params.labelCompareCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildLabelCompareBlock(labelCompare, userId),
        "Label compare",
      );
    }
    // Coach roadmap A3: the weekly report the reply named, read for this user.
    const { weeklyReport } = parsedBlocks;
    if (cardsShown && weeklyReport && params.weeklyReportCard) {
      blocks = await withProgressCard(
        blocks,
        () => buildWeeklyReportBlock(weeklyReport, userId),
        "Weekly report",
      );
    }
    // Coach roadmap C5: the panel the reply laid out, read for this user.
    const { layout } = parsedBlocks;
    if (cardsShown && layout && params.layoutPanelCard && !composedShown) {
      blocks = await withProgressCard(
        blocks,
        () => buildLayoutPanelBlock(layout, { userId, tz: turn.tz }),
        "Layout panel",
      );
    }
  }

  // The write card is built (and its row created) only for a client still
  // here: the row locks the previous live card, which an abandoned turn must
  // not do. A reply the safety check replaced carries no card either: the
  // card would sit under the safety message, offering what it withdrew.
  let wroteCard = false;
  let loggedShown = false;
  // Coach roadmap T2: a food logged at once during the turn leads its cards.
  // A reply that will never show it (the client left, the safety message
  // replaced it, it came back empty) has it withdrawn instead.
  if (reply.loggedAtOnce) {
    if (fullResponse && !reply.safetyOverridden && !isAborted()) {
      blocks = [...blocks, reply.loggedAtOnce];
      wroteCard = true;
      loggedShown = true;
    } else {
      await withdrawFoodLoggedAtOnce(reply.loggedAtOnce, userId);
    }
  }
  if (
    reply.writeCardProposal &&
    fullResponse &&
    !reply.safetyOverridden &&
    !isAborted()
  ) {
    const card = await createWriteCardBlock(
      reply.writeCardProposal,
      { conversationId, userId, tz: turn.tz, isAborted },
      reply.writeCardPrepared,
    );
    if (card) {
      blocks = [...blocks, card];
      wroteCard = true;
    }
  }

  // The allergy card (Coach roadmap T1) has no tool: for an app that can draw
  // it, the Coach's "Add X to your allergies" action card becomes a card the
  // user saves in the chat. The action card stays when the turn already has
  // a card (a conversation holds one live card) or none can be built.
  if (
    params.allergyCard &&
    params.writeCards &&
    params.isCoachPro &&
    !reply.writeCardProposal &&
    !reply.safetyOverridden &&
    !isAborted()
  ) {
    const allergy = await allergyCardFromBlocks(blocks, {
      conversationId,
      userId,
      tz: turn.tz,
      isAborted,
    });
    if (allergy.card) {
      blocks = allergy.blocks;
      wroteCard = true;
    }
  }

  // The trail leads the reply's blocks, so it sits right under the text and
  // above any card. A safety override replaced the reply: no trail for it.
  const trail = buildTrail(reply.trailEntries);
  if (!reply.safetyOverridden && trail.length > 0) {
    blocks = [{ type: "checked_trail", items: trail }, ...blocks];
  }
  return { textContent, blocks, wroteCard, loggedShown };
}

/**
 * Everything after the stream: blocks, the offer tool call, persistence, the
 * cache write, auto-title, the final blocks event and notebook extraction.
 */
export async function* finalizeTurn(
  params: CoachChatParams,
  turn: TurnContext,
  reply: ReplyResult,
  intent: CoachIntent,
): AsyncGenerator<CoachChatEvent> {
  const { conversationId, userId, content, turnKey, isCoachPro, isAborted } =
    params;
  const { fullResponse } = reply;

  const { textContent, blocks, wroteCard, loggedShown } = isCoachPro
    ? await proReplyBlocks(params, turn, reply)
    : freeReplyBlocks(reply);

  const maybeAutoTitle = () => {
    // The main conversation keeps its own title (Coach v2).
    if (!isAborted() && turn.turnCount <= 1 && !params.mainConversation) {
      const shortTitle =
        content.slice(0, 50) + (content.length > 50 ? "..." : "");
      fireAndForget(
        "coach-chat-auto-title",
        storage.updateChatConversationTitle(conversationId, userId, shortTitle),
      );
    }
  };

  // ── offer_recipe (offer flag on) — save BEFORE yield, then return ──
  if (reply.offerToolArgs !== null && params.finder) {
    const handled = yield* deliverOfferToolCall({
      params,
      finder: params.finder,
      rawArgs: reply.offerToolArgs,
      history: turn.history,
      leadText: textContent.trim(),
      leadBlocks: blocks,
      maybeAutoTitle,
    });
    if (handled) return;
  }

  // Nothing a user can see came back. A client that already left is settled
  // by the route's disconnect path instead.
  if (!isAborted() && !textContent.trim() && blocks.length === 0) {
    throw new EmptyCoachReplyError();
  }

  if (fullResponse && !isAborted()) {
    try {
      await persistCoachReply(
        conversationId,
        userId,
        turnKey,
        textContent,
        blocks.length > 0 ? { blocks } : null,
      );
    } catch (err) {
      // No saved message will show the food logged at once: withdraw it, and
      // let the error reach the caller as before.
      if (loggedShown && reply.loggedAtOnce) {
        await withdrawFoodLoggedAtOnce(reply.loggedAtOnce, userId);
      }
      throw err;
    }
  } else if (loggedShown && reply.loggedAtOnce) {
    // The client left after the card was placed: the route's abort path
    // saves only the partial text, so the card and its Undo would be lost.
    await withdrawFoodLoggedAtOnce(reply.loggedAtOnce, userId);
  }

  // Cache write after DB write (ordering fix: cache should only exist for persisted messages)
  if (turn.questionHash && fullResponse && !isAborted()) {
    fireAndForget(
      "coach-cache-response",
      storage.setCoachCachedResponse(
        userId,
        turn.questionHash,
        content,
        fullResponse,
      ),
    );
  }

  maybeAutoTitle();

  // Send blocks in the final event for Coach Pro
  if (!isAborted() && blocks.length > 0) {
    yield { type: "blocks", blocks };
  }

  // Fire-and-forget notebook extraction + archival for Coach Pro. On a turn
  // the safety router refused or the safety screen replaced, only the mood
  // nudge is taken: what the user asked for there ("my goal is 800 calories
  // a day") must not be saved as a goal and handed back to Coach later.
  if (isCoachPro && fullResponse && !isAborted()) {
    fireAndForget(
      "coach-notebook-extraction",
      extractAndStoreNotebook({
        messageHistory: turn.messageHistory,
        content,
        textContent,
        userId,
        conversationId,
        today: turn.today,
        tz: turn.tz,
        wroteCard,
        moodOnly: intent === "safety_refusal" || reply.safetyOverridden,
      }),
    );
  }
}
