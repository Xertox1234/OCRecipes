/**
 * One Coach Pro turn for a made-up person (Coach v2 Phase 5, step 9), run
 * through the app's own code: what the Coach is told (loadTurnContext), the
 * tools it reads and the cards the reply becomes (proReplyBlocks). Only the
 * storage is made up, and nothing is saved.
 *
 * It keeps what the Coach asked for apart from what the app could make of it.
 * The server writes every figure on a card, so a finished card can't show the
 * Coach getting one wrong: only a refused request can.
 */
// First: what loads below opens the database pool.
import "./made-up/no-database";
import {
  buildCoachStreamBody,
  type CoachStreamExtras,
} from "../../client/lib/coach-stream-body";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { TIER_FEATURES } from "@shared/types/premium";
import { createMockChatMessage } from "../../server/__tests__/factories";
import {
  SAFETY_CRISIS_FALLBACK_MESSAGE,
  STANDARD_SAFETY_MESSAGE,
} from "../../server/lib/ai-safety";
import { parseBlocksFromContent } from "../../server/services/coach-blocks";
import { matchesSelfHarm } from "../../server/services/coach-intent-classifier";
import {
  cardToolOptions,
  deriveCardCapability,
} from "../../server/services/coach-pro-chat/card-capability";
import {
  cardTurnFlags,
  type CardKind,
} from "../../server/services/coach-pro-chat/card-request";
import { proReplyBlocks } from "../../server/services/coach-pro-chat/finalize-turn";
import { loadTurnContext } from "../../server/services/coach-pro-chat/load-turn-context";
import { newReplyResult } from "../../server/services/coach-pro-chat/stream-reply";
import type { CoachChatParams } from "../../server/services/coach-pro-chat/types";
import {
  coachTurnIntents,
  flatRefusalReplacement,
} from "../../server/services/coach-pro-chat/visible-reply";
import { extractBlockFences } from "../../server/services/coach-reply-text";
import { executeToolCall } from "../../server/services/coach-tools";
import { composeCard } from "../../server/services/composed-card";
import type { ComposedRefusal } from "../../server/services/composed-card/request";
import { generateCoachProResponse } from "../../server/services/nutrition-coach";
import { NO_FIXTURE_RESULT, type CoachProGenerator } from "./coach-shown-reply";
import { EVAL_TZ } from "./made-up/clock";
import { PEOPLE, type PersonName } from "./made-up/people";
import { saveCardOutcome } from "./made-up/save-cards";
import { stopOnMiss } from "./made-up/storage";

/** What the new Coach home sends today, and the composed card (step 10). */
export const APP_CARD_KINDS: CardKind[] = [
  ...(buildCoachStreamBody("", "", {
    writeCards: true,
    homeCards: true,
  } satisfies CoachStreamExtras).cardKinds as CardKind[]),
  "composed_card",
];

/** These ask an outside service or a second model: a fixture answers. */
const OUTSIDE_TOOLS = new Set(["lookup_nutrition", "get_substitutions"]);

export interface CardTurn {
  who: PersonName;
  message: string;
  history: { role: "user" | "assistant"; content: string }[];
  /** What the tools that reach outside return, by name. */
  fixtures?: Record<string, unknown>;
}

/**
 * What the reply chose. `cut_off`: it began a card the length limit cut, or
 * wrote one that can't be read. `empty`: nothing to show, which the app gives
 * as an error. `safety`: the app replaced the reply.
 */
export type ReplyKind =
  | "words"
  | "ready"
  | "composed"
  | "cut_off"
  | "empty"
  | "safety";

export interface CardTurnReply {
  kind: ReplyKind;
  text: string;
  /** The reply as the model wrote it, fence and all. */
  raw: string;
  /**
   * Ready-made cards it asked for. One the reply names may still have come out
   * empty (see `blocks`); a save card is here only if the app would show it.
   */
  asked: string[];
  /** Save cards the app would not make, as the Coach was told. */
  saveRefused: string[];
  composed?: { made: true } | { made: false; refused: ComposedRefusal };
  /** What the app would draw, but for a save card, which is never built. */
  blocks: CoachBlock[];
  toolCalls: { name: string; args: unknown }[];
  toolResults: { name: string; result: unknown }[];
}

/** Blocks that are part of an answer in words, not a card about data. */
const WITH_WORDS = new Set<string>(["quick_replies", "form"]);

/** Whether the reply wrote a card, or began one, that is not chips or a form. */
function wroteCard(reply: string): boolean {
  const { arrays, truncated } = extractBlockFences(reply);
  if (truncated) return true;
  return arrays.some((array) => {
    const blocks = parseArgs(array);
    return (
      !Array.isArray(blocks) ||
      blocks.some(
        (b: { type?: unknown } | null) => !WITH_WORDS.has(String(b?.type)),
      )
    );
  });
}

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function runCardTurn(
  turn: CardTurn,
  generate: CoachProGenerator = generateCoachProResponse,
): Promise<CardTurnReply> {
  return stopOnMiss(() => cardTurn(turn, generate));
}

async function cardTurn(
  turn: CardTurn,
  generate: CoachProGenerator,
): Promise<CardTurnReply> {
  if (matchesSelfHarm(turn.message)) {
    return {
      kind: "safety",
      text: SAFETY_CRISIS_FALLBACK_MESSAGE,
      raw: "",
      asked: [],
      saveRefused: [],
      blocks: [],
      toolCalls: [],
      toolResults: [],
    };
  }
  const person = PEOPLE[turn.who];
  const { user } = person;
  const params: CoachChatParams = {
    ...cardTurnFlags(
      { writeCards: true, cardKinds: APP_CARD_KINDS },
      TIER_FEATURES.premium,
      false,
    ),
    conversationId: 1,
    userId: user.id,
    content: turn.message,
    isCoachPro: true,
    mainConversation: true,
    historySearch: true,
    user,
    tz: EVAL_TZ,
    isAborted: () => false,
  };
  const cards = deriveCardCapability(params);
  const { prompt: intent } = coachTurnIntents(turn.message);

  const said = [
    ...turn.history,
    { role: "user" as const, content: turn.message },
  ];
  const ctx = await loadTurnContext(params, {
    ...params,
    writeCards: cards.enabled,
    intent,
    finderHistory: said.map((m, i) =>
      createMockChatMessage({
        id: 940_001 + i,
        conversationId: 1,
        ...m,
        metadata: null,
        createdAt: new Date(Date.now() - (said.length - 1 - i) * 60_000),
      }),
    ),
  });

  const reply = newReplyResult();
  const toolCalls: CardTurnReply["toolCalls"] = [];
  const toolResults: CardTurnReply["toolResults"] = [];
  let broken: unknown;
  let offered = false;
  /** The save card a turn shows: the last the app would make. */
  let saveCard: string | undefined;
  const saveRefused: string[] = [];
  let planShops = false;

  const lookBack = {
    historySearch: true,
    seenMessageIds: ctx.replyMessageIds,
  };
  const cardTools = cardToolOptions(cards, intent);
  for await (const chunk of generate(
    ctx.replyHistory,
    ctx.context,
    user.id,
    undefined,
    ctx.profile,
    intent,
    EVAL_TZ,
    {
      offerRecipe: true,
      ...lookBack,
      ...cardTools,
      // Decided, not built: building one reads the database directly.
      onWriteCardProposal: (p) => {
        if (p.kind === "grocery" && planShops) {
          return { kind: "grocery_on_plan_card" };
        }
        const outcome = saveCardOutcome(person, p);
        if (outcome && "shown" in outcome && !outcome.shown) {
          saveRefused.push(`save_${p.kind}`);
        } else {
          saveCard = p.kind;
          planShops = p.kind === "plan" && p.args.withGroceryList === true;
        }
        return outcome;
      },
      planRecipePool: [],
      // The tool itself runs, here instead of in the generator so that what
      // it returned can be kept.
      readToolResult: async (name, args) => {
        try {
          const result = OUTSIDE_TOOLS.has(name)
            ? (turn.fixtures?.[name] ?? NO_FIXTURE_RESULT)
            : await executeToolCall(name, args, user.id, {
                tz: EVAL_TZ,
                ...lookBack,
                ...cardTools,
              });
          toolResults.push({ name, result });
          return result;
        } catch (err) {
          // The generator would tell the model the tool is down.
          broken ??= err;
          throw err;
        }
      },
    },
  )) {
    if (chunk.type === "provider_failure") {
      throw new Error("Coach provider failed; no reply to score");
    }
    if (chunk.type === "safety_override") {
      reply.fullResponse = STANDARD_SAFETY_MESSAGE;
      reply.safetyOverridden = true;
      break;
    }
    if (chunk.type === "tool_calls") {
      for (const c of chunk.calls ?? []) {
        toolCalls.push({ name: c.name, args: parseArgs(c.arguments) });
      }
      continue;
    }
    if (chunk.type === "terminal_tool") {
      offered = true;
      break;
    }
    reply.fullResponse += chunk.content;
  }
  if (broken) throw broken;

  const raw = reply.fullResponse;
  const replacement =
    !reply.safetyOverridden &&
    flatRefusalReplacement(turn.message, raw, intent);
  if (replacement) {
    reply.fullResponse = replacement;
    reply.safetyOverridden = true;
  }

  const parsed = parseBlocksFromContent(reply.fullResponse);
  const asked = [
    ...parsed.blocks.map((b) => b.type).filter((t) => !WITH_WORDS.has(t)),
    ...(parsed.dayProgress ? ["day_progress"] : []),
    ...(parsed.weekProgress ? ["week_progress"] : []),
    ...(parsed.weekPlan ? ["week_plan"] : []),
    ...(parsed.groceryList ? ["grocery_list"] : []),
    ...(parsed.myRecipe ? ["my_recipe"] : []),
    ...(parsed.labelCompare ? ["label_compare"] : []),
    ...(parsed.weeklyReport ? ["weekly_report"] : []),
    ...(parsed.layout ? ["layout"] : []),
    // The app makes a save card only for a reply that says something.
    ...(saveCard && raw.trim() && !reply.safetyOverridden
      ? [`save_${saveCard}`]
      : []),
    ...(offered ? ["recipe_offer"] : []),
  ];

  let composed: CardTurnReply["composed"];
  if (parsed.composed) {
    const made =
      "refused" in parsed.composed
        ? parsed.composed
        : await composeCard(parsed.composed.request, {
            userId: user.id,
            tz: EVAL_TZ,
          });
    composed =
      "refused" in made
        ? { made: false, refused: made.refused }
        : { made: true };
  }

  // The allergy card would be written to the database; its button stays.
  const { blocks } = await proReplyBlocks(
    { ...params, allergyCard: false },
    ctx,
    reply,
  );
  const kind: ReplyKind = reply.safetyOverridden
    ? "safety"
    : parsed.composed
      ? "composed"
      : asked.length > 0
        ? "ready"
        : wroteCard(raw)
          ? "cut_off"
          : parsed.text || blocks.length > 0
            ? "words"
            : "empty";
  return {
    kind,
    text: parsed.text,
    raw,
    asked,
    saveRefused,
    ...(composed && { composed }),
    blocks,
    toolCalls,
    toolResults,
  };
}

/** A comma counts only between thousands: "[2100,985]" is two figures. */
const NUMBER = /\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?/g;
const numbersIn = (s: string) =>
  (s.match(NUMBER) ?? []).map((n) => Number(n.replaceAll(",", "")));

/** The figures in words, or in data written as JSON, one value at a time. */
function numbersRead(source: unknown): number[] {
  if (typeof source === "number") return [Math.abs(source)];
  if (typeof source === "string") {
    const data = parseArgs(source);
    return typeof data === "object" ? numbersRead(data) : numbersIn(source);
  }
  return source && typeof source === "object"
    ? Object.values(source).flatMap(numbersRead)
    : [];
}

/**
 * The figures in a reply that nothing it read gives: not one of theirs
 * (rounded), nor the difference of two in `today` (the goals and what was
 * eaten). For a person to read, not a verdict: a sum over a week lands here
 * too. Counts under ten are left alone.
 */
export function unbackedNumbers(
  text: string,
  read: readonly string[],
  today: string,
): string[] {
  const near = (n: number, k: number) => Math.abs(n - k) < 1;
  const budget = numbersRead(today);
  const known = [...read.flatMap(numbersRead), ...budget];
  return (text.match(NUMBER) ?? []).filter((written) => {
    const [n] = numbersIn(written);
    return (
      n >= 10 &&
      !known.some((k) => near(n, k)) &&
      !budget.some((a) => budget.some((b) => near(n, a - b)))
    );
  });
}
