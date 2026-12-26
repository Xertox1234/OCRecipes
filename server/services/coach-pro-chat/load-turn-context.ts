import { withUsedButtons } from "../composed-card/used";
import { storage } from "../../storage";
import type { CoachContext } from "../coach-prompt";
import { assembleCoachContext } from "../coach-context-builder";
import { consumeWarmUp } from "../coach-warm-up";
import { dayNotesPrompt } from "../day-notes/day-notes-prompt";
import {
  getDayBucketInTz,
  hashCoachCacheContext,
  hashCoachCacheKey,
} from "../coach-cache-keys";
import { containsUnsafeCoachAdvice } from "../../lib/ai-safety";
import {
  truncateHistoryToBudget,
  DEFAULT_HISTORY_TOKEN_BUDGET,
} from "../../lib/chat-history-truncate";
import { isOpeningBriefMessage } from "@shared/lib/opening-brief";
import type { ChatMessage, CoachWriteCard } from "@shared/schema";
import type { CoachIntent } from "../coach-intent-classifier";
import { closeIfDayOver } from "../write-cards/day-over";
import { applyWriteCardContext } from "./write-card-context";
import { parseCardTaps } from "@shared/schemas/coach-card-taps";
import {
  cardLinesFor,
  cardTapLine,
  withCardRecords,
  withCardTapLines,
  writeCardIdsIn,
} from "./card-lines";
import { proOnly } from "./pro-only";
import type { CoachChatParams } from "./types";
import { createServiceLogger, toError } from "../../lib/logger";
import { recentWindow } from "./recent-window";

const log = createServiceLogger("coach-pro-chat");

export interface PromptMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

function isPromptRole(role: string): role is PromptMessage["role"] {
  return role === "user" || role === "assistant" || role === "system";
}

/** Everything the reply stage needs, read once at the top of the turn. */
export interface TurnContext {
  /** Turn-start instant. */
  today: Date;
  tz: string;
  profile: Awaited<ReturnType<typeof storage.getUserProfile>>;
  /** The DB history (includes this turn's user row). */
  history: ChatMessage[];
  notebookEntries: Awaited<ReturnType<typeof storage.getActiveNotebookEntries>>;
  context: CoachContext;
  messageHistory: PromptMessage[];
  /**
   * `messageHistory` plus the card records (Coach roadmap C1): what the
   * reply's model call reads. The notebook extractor keeps `messageHistory`,
   * so card text is never saved as a note. The same array on the free tier.
   */
  replyHistory: PromptMessage[];
  /**
   * What the look-back search leaves out: the saved messages `replyHistory`
   * holds, after trimming, and the exchange a Regenerate is replacing.
   */
  searchExceptIds: number[];
  /** Non-opening-brief rows in `history`; ≤ 1 means the first user turn. */
  turnCount: number;
  questionHash: string | null;
  /** A cached free-tier reply that passed the live safety screen, else null. */
  cachedResponse: string | null;
}

/**
 * Loads storage, builds the prompt context, applies the warm-up and token
 * budget, and checks the free-tier response cache. Coach Pro reads extra
 * domains; the free tier gets their empty values.
 */
export async function loadTurnContext(
  params: CoachChatParams,
  a: {
    writeCards: boolean;
    /** A small typed food log is applied at once (T2). */
    quickLog?: boolean;
    /** The app can draw a day progress card (T3). */
    dayProgressCard?: boolean;
    /** The app can draw a week progress card (T3). */
    weekProgressCard?: boolean;
    /** The app can draw the week plan card (Coach v2 Phase 4). */
    weekPlanCard?: boolean;
    /** The app can draw the grocery list card (Coach v2 Phase 4). */
    groceryListCard?: boolean;
    /** The app can draw the user's own recipe (Coach v2 Phase 4). */
    myRecipeCard?: boolean;
    /** The app draws ring, sparkline and heatmap charts (T4). */
    moreCharts?: boolean;
    /** The app can draw the label compare card (T4). */
    labelCompareCard?: boolean;
    /** The app can draw the weekly report card (A3). */
    weeklyReportCard?: boolean;
    /** The app can draw the layout panel (C5). */
    layoutPanelCard?: boolean;
    composedCard?: boolean;
    /** A card can open the chat's barcode scanner. */
    scanButton?: boolean;
    intent: CoachIntent;
    /** History the finder gate already read, if any. */
    finderHistory?: ChatMessage[];
  },
): Promise<TurnContext> {
  const {
    conversationId,
    userId,
    content,
    screenContext,
    warmUpId,
    isCoachPro,
    tz = "UTC",
    user,
    liveCard,
  } = params;

  const today = new Date();

  // For Coach Pro, also fetch 7 days of daily logs to derive meal patterns.
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  // 30-day window for the frequent-foods aggregate — stabler counts than 7d.
  const thirtyDaysAgo = new Date(today);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [
    profile,
    dailySummary,
    history,
    recentLogsForPatterns,
    notebookEntries,
    dueCommitments,
    frequentFoods,
    todayLogItems,
    dayNotes,
  ] = await Promise.all([
    storage.getUserProfile(userId),
    storage.getDailySummary(userId, today, tz),
    a.finderHistory ??
      storage.getChatMessages(conversationId, 20, userId, params.replaced),
    proOnly(
      isCoachPro,
      () => storage.getDailyLogsInRange(userId, sevenDaysAgo, today),
      [],
    ),
    proOnly(isCoachPro, () => storage.getActiveNotebookEntries(userId), []),
    proOnly(
      isCoachPro,
      () => storage.getCommitmentsWithDueFollowUp(userId),
      [],
    ),
    proOnly(
      isCoachPro,
      () => storage.getMostEatenFoods(userId, thirtyDaysAgo, today),
      [],
    ),
    // Both tiers: the names behind today's totals.
    storage.getDailyLogItems(userId, today, tz),
    // The new Coach's one chat, with a permission that names these notes.
    proOnly(
      isCoachPro && !!params.mainConversation && !!params.historySearch,
      () => readDayNotes(userId),
      undefined,
    ),
  ]);

  const context = assembleCoachContext({
    isCoachPro,
    user,
    tz,
    screenContext,
    profile,
    dailySummary,
    recentLogsForPatterns,
    notebookEntries,
    dueCommitments,
    frequentFoods,
    todayLogItems,
  });

  if (dayNotes) context.dayNotes = dayNotes;

  if (a.writeCards) {
    await applyWriteCardContext(context, {
      conversationId,
      userId,
      tz,
      now: today,
      liveCard,
      quickLog: a.quickLog,
      dayProgress: a.dayProgressCard,
      weekProgress: a.weekProgressCard,
      weekPlan: a.weekPlanCard,
      groceryList: a.groceryListCard,
      myRecipe: a.myRecipeCard,
      moreCharts: a.moreCharts,
      labelCompare: a.labelCompareCard,
      weeklyReport: a.weeklyReportCard,
      layoutPanel: a.layoutPanelCard,
      composedCard: a.composedCard,
      scanButton: a.scanButton,
    });
  }

  // role is a free text column: drop a row with any other value rather than
  // cast it into the model call (audit 2026-11-24, L48; same as warm-up).
  // `keptRows[i]` is the row behind `messageHistory[i]`, so the card records
  // below land on the reply that showed the cards.
  const keptRows: ChatMessage[] = [];
  // Coach v2 main conversation: only the current sitting goes to the model.
  // `history` itself stays whole (turn count, cache rules, auto-title).
  const promptRows = params.mainConversation ? recentWindow(history) : history;
  let messageHistory: PromptMessage[] = promptRows.flatMap((m) => {
    if (!isPromptRole(m.role)) {
      log.warn(
        { messageId: m.id, role: m.role },
        "coach turn: dropping history row with unexpected role",
      );
      return [];
    }
    keptRows.push(m);
    return [{ role: m.role, content: m.content }];
  });

  // Coach roadmap C1: what the reply's model call reads. The plain history
  // stays as it is for the notebook extractor.
  let replyHistory = isCoachPro
    ? await withStoredCardRecords(messageHistory, keptRows, {
        userId,
        tz,
        now: today,
        liveCardShown: a.writeCards,
      })
    : messageHistory;

  // ── Coach Pro: consume the warm-up, which frees the user's one slot ──
  // Its snapshot is never the prompt: it is the same 20 rows read above, but
  // taken before the send, so it misses rows written since (the opening
  // brief saved with this send, a photo reply, a turn that finished later),
  // and the read above happens on every turn anyway (audit 2026-11-24, L103).
  if (isCoachPro && warmUpId) {
    consumeWarmUp(userId, conversationId, warmUpId);
  }

  // ── Token-budget truncation ──
  // Drop oldest tool-result messages first, then oldest assistant messages,
  // to keep total history under the budget. The last user message is always
  // preserved.
  const untrimmed = replyHistory;
  const plainHistory = messageHistory;
  messageHistory = truncateHistoryToBudget(
    messageHistory,
    DEFAULT_HISTORY_TOKEN_BUDGET,
  );
  // The same array when no record was added (the free tier, a chat without
  // cards), so it is truncated once.
  replyHistory =
    replyHistory === plainHistory
      ? messageHistory
      : truncateHistoryToBudget(replyHistory, DEFAULT_HISTORY_TOKEN_BUDGET);

  // Trimming drops whole messages and keeps the rest as they are.
  const kept = new Set(replyHistory);
  const replyMessageIds = keptRows
    .filter((_, i) => kept.has(untrimmed[i]))
    .map((m) => m.id);
  const { replaced } = params;
  const replacedIds =
    replaced && params.historySearch
      ? (await storage.getChatMessages(conversationId, 20, userId))
          .map((m) => m.id)
          .filter((id) => id >= replaced.from && id < replaced.before)
      : [];

  // Check cache for predefined questions (no screenContext = universal answer).
  // Pro responses are excluded because they inject a per-user notebook and
  // reference tool-call results — caching them would serve stale context to
  // the same user (and the cache key is too coarse to distinguish Pro vs
  // non-Pro prompts across users). See H4 — 2026-04-18.
  // The saved opening brief (an assistant row written before the first user
  // message) doesn't make this a later turn — not for the free cache, not
  // for the auto-title below.
  const turnCount = history.filter((m) => !isOpeningBriefMessage(m)).length;
  const isCacheable = !screenContext && turnCount <= 1 && !isCoachPro;
  const questionHash = isCacheable
    ? hashCoachCacheKey(
        userId,
        content,
        isCoachPro,
        getDayBucketInTz(today, tz),
        hashCoachCacheContext(context, today, tz),
        a.intent,
      )
    : null;

  let cachedResponse: string | null = null;
  // Asked again: they have that answer. The new one then takes its place.
  if (questionHash && !params.replaced) {
    cachedResponse = await storage.getCoachCachedResponse(userId, questionHash);
  }

  // M6 (2026-04-18): Re-scan cached responses with the live output screen
  // (dietary and medical — the same check a fresh reply gets) before serving.
  // A response may have been cached before the safety filter existed, or
  // safety thresholds may have been tightened since it was stored. Discarding
  // the entry forces a fresh generation that goes through the live checks.
  if (cachedResponse && containsUnsafeCoachAdvice(cachedResponse)) {
    cachedResponse = null;
  }

  return {
    today,
    tz,
    profile,
    history,
    notebookEntries,
    context,
    messageHistory,
    replyHistory,
    searchExceptIds: [...replyMessageIds, ...replacedIds],
    turnCount,
    questionHash,
    cachedResponse,
  };
}

/** An extra: a failed read must not cost the user their reply. */
async function readDayNotes(userId: string): Promise<string | undefined> {
  try {
    return dayNotesPrompt(await storage.getDayNotesForCoach(userId));
  } catch (err) {
    log.warn({ err: toError(err) }, "coach turn: day notes read failed");
    return undefined;
  }
}

/**
 * `messageHistory` with each reply's card record added (card-lines.ts) and,
 * after a user message, what they tapped before sending it. It is
 * `messageHistory` itself when no reply in the window showed a card with a
 * line and no tap resolves. The write cards' rows are read with one query, and only when a card
 * in the window names one. If that read fails the turn goes on: the cards
 * then read "no longer available". If building the records throws, the turn
 * goes on with the plain history.
 */
async function withStoredCardRecords(
  messageHistory: PromptMessage[],
  rows: ChatMessage[],
  a: { userId: string; tz: string; now: Date; liveCardShown: boolean },
): Promise<PromptMessage[]> {
  const blocksOf = (m: ChatMessage): unknown =>
    m.role === "assistant" && typeof m.metadata === "object" && m.metadata
      ? (m.metadata as { blocks?: unknown }).blocks
      : undefined;

  const ids = [...new Set(rows.flatMap((m) => writeCardIdsIn(blocksOf(m))))];
  let cards: CoachWriteCard[] = [];
  if (ids.length > 0) {
    try {
      cards = await storage.getWriteCardsByIds(a.userId, ids);
    } catch (err) {
      log.warn(
        { err: toError(err) },
        "coach card record: write card read failed",
      );
    }
  }
  // What the buttons of a composed card saved, for that card's line.
  let marked = rows;
  try {
    marked = await withUsedButtons(rows, a.userId, a.tz, {
      now: a.now,
      exactDates: true,
    });
  } catch (err) {
    log.warn(
      { err: toError(err) },
      "coach card record: used buttons read failed",
    );
  }
  // The records are an extra: a stored row no code expects (an unknown card
  // kind, say) must not cost the user their reply.
  try {
    const byId = new Map(
      cards.map((c) => [c.id, closeIfDayOver(c, a.tz, a.now)]),
    );
    const lines = marked.map((m) =>
      cardLinesFor(blocksOf(m), byId, { liveCardShown: a.liveCardShown }),
    );
    // Coach roadmap C2: a tap is a pointer the app sent. It resolves only
    // against the replies read for this turn, which are this conversation's
    // and this user's, so a pointer to anything else adds nothing.
    const blocksByMessage = new Map(
      rows
        .filter((m) => m.role === "assistant")
        .map((m) => [m.id, blocksOf(m)]),
    );
    const tapLines = rows.map((m) =>
      m.role === "user" && typeof m.metadata === "object" && m.metadata
        ? cardTapLine(
            parseCardTaps((m.metadata as { cardTaps?: unknown }).cardTaps),
            blocksByMessage,
          )
        : null,
    );
    return withCardTapLines(
      lines.every((l) => l.length === 0)
        ? messageHistory
        : withCardRecords(messageHistory, lines),
      tapLines,
    );
  } catch (err) {
    log.warn({ err: toError(err) }, "coach card record: build failed");
    return messageHistory;
  }
}
