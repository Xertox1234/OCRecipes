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
import {
  buildGoalsPayload,
  buildRemindersPayload,
  buildFamilyPayload,
  buildWriteCardPayload,
  describeGoals,
  describeReminders,
  describeFamily,
  FamilyCardRefused,
  pantryRowLine,
  planGroceryCard,
  planPantryCard,
  WriteCardEditError,
  type WriteCardOutcome,
  type WriteCardProposal,
} from "../write-cards";
import type {
  FoodCardPayload,
  WriteCardBlock,
  WriteCardPayload,
} from "@shared/schemas/coach-write-cards";
import { isSmallFoodLog } from "../write-cards/food";
import { storage } from "../../storage";
import { logFoodAtOnce, withdrawFoodLoggedAtOnce } from "./write-card-context";
import { createServiceLogger, toError } from "../../lib/logger";
import type { TurnContext } from "./load-turn-context";
import type { CoachChatEvent, CoachChatParams } from "./types";

const log = createServiceLogger("coach-pro-chat");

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
  writeCards: boolean;
  pantryCard: boolean;
  goalsCard: boolean;
  /** The app can draw the reminders card (A3). */
  remindersCard?: boolean;
  /** The app can draw the family card and the plan has family profiles (A3). */
  familyCard?: boolean;
  /** The app can draw the plan card's shopping section (A1). */
  planShopCard: boolean;
  /** A small typed food log is applied at once, with Undo (T2). */
  quickLog?: boolean;
}

function emptyReply(): ReplyResult {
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
  const reply = emptyReply();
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
  const { params, turn, intent, offerOn, writeCards, pantryCard, goalsCard } =
    a;
  const { planShopCard } = a;
  const { userId, isAborted, abortSignal } = params;
  /** Characters of visible text already sent to the client. */
  let sent = 0;

  /**
   * Coach roadmap T2: whether this food card is logged at once. An app that
   * shows it, a small log, one a turn, not on a turn the safety rules
   * refuse, a client still here, and a turn not already answered (a replayed
   * turn key would log the food twice).
   */
  const mayLogAtOnce = async (payload: FoodCardPayload) =>
    !!a.quickLog &&
    intent !== "safety_refusal" &&
    reply.loggedAtOnce === null &&
    isSmallFoodLog(payload) &&
    !isAborted() &&
    !(
      params.turnKey &&
      (await storage.getChatMessageByTurnKey(
        params.conversationId,
        params.turnKey,
      ))
    );

  for await (const chunk of generateCoachProResponse(
    turn.messageHistory,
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
      // Only in write-card mode, so the options are unchanged without it.
      ...(writeCards && {
        writeCards: true,
        // A turn shows at most one card: the last write tool call wins.
        onWriteCardProposal: async (
          p: WriteCardProposal,
        ): Promise<void | WriteCardOutcome> => {
          if (p.kind === "goals") {
            // Worked out now, so the reply never points at a card for goals
            // the user already has. With no card, an earlier proposal stays.
            try {
              const payload = await buildGoalsPayload(p.args, userId);
              reply.writeCardProposal = p;
              reply.writeCardPrepared = payload;
              return {
                kind: "goals",
                shown: true,
                rows: describeGoals(payload, {}),
              };
            } catch (err) {
              if (err instanceof WriteCardEditError) {
                return { kind: "goals", shown: false, rows: "" };
              }
              throw err;
            }
          }
          if (p.kind === "reminders") {
            // As the goals card: worked out now, so the reply never points
            // at a card for reminders already set that way.
            try {
              const payload = await buildRemindersPayload(p.args, userId);
              reply.writeCardProposal = p;
              reply.writeCardPrepared = payload;
              return {
                kind: "reminders",
                shown: true,
                rows: describeReminders(payload, {}),
              };
            } catch (err) {
              if (err instanceof WriteCardEditError) {
                return { kind: "reminders", shown: false, rows: "" };
              }
              throw err;
            }
          }
          if (p.kind === "family") {
            // Worked out now, so the model hears why no card was made (the
            // family is full, the allergies need consent, or the name is
            // taken) without ever seeing a stored profile.
            try {
              const payload = await buildFamilyPayload(p.args, userId);
              reply.writeCardProposal = p;
              reply.writeCardPrepared = payload;
              return {
                kind: "family",
                shown: true,
                rows: describeFamily(payload, {}),
              };
            } catch (err) {
              if (err instanceof FamilyCardRefused) {
                return {
                  kind: "family",
                  shown: false,
                  rows: "",
                  refused: err.reason,
                };
              }
              throw err;
            }
          }
          if (p.kind === "plan" || p.kind === "food") {
            // Worked out now (audit 2026-11-24, M11), so the tool result says
            // which meals the card shows, or that there is no card: a recipe
            // id the model invented, or one unsafe for the user's allergies,
            // is dropped by the builder.
            //
            // A plan the user wanted a grocery list for is one card for the
            // whole job (A1): it plans the meals and adds their shopping. An
            // app that cannot draw that gets the plan card alone, and the
            // model is told so.
            const proposal: WriteCardProposal =
              p.kind === "plan" && p.args.withGroceryList
                ? { ...p, shopping: planShopCard }
                : p;
            const groceryList =
              p.kind === "plan" && p.args.withGroceryList
                ? ({
                    groceryList: planShopCard ? "on_card" : "not_on_card",
                  } as const)
                : {};
            try {
              const payload = await buildWriteCardPayload(proposal, {
                userId,
                tz: turn.tz,
                now: new Date(),
              });
              if (
                p.kind === "food" &&
                (await mayLogAtOnce(payload as FoodCardPayload))
              ) {
                // Coach roadmap T2: logged now, so the tool result says
                // only what has happened. An earlier proposal stays the
                // turn's card waiting on Save.
                const logged = await logFoodAtOnce(payload as FoodCardPayload, {
                  conversationId: params.conversationId,
                  userId,
                  tz: turn.tz,
                });
                if (logged) {
                  reply.loggedAtOnce = logged;
                  return { kind: "food", shown: true, loggedAtOnce: true };
                }
              }
              reply.writeCardProposal = proposal;
              reply.writeCardPrepared = payload;
              if (p.kind === "food") return { kind: "food", shown: true };
              const rows = "rows" in payload ? payload.rows : [];
              return {
                kind: "plan",
                shown: true,
                meals: rows.flatMap((row) =>
                  "plannedDate" in row
                    ? [
                        `${row.plannedDate} ${row.mealType}: ${row.recipe.title}`,
                      ]
                    : [],
                ),
                dropped: p.args.rows.length - rows.length,
                ...groceryList,
              };
            } catch (err) {
              if (err instanceof WriteCardEditError) {
                // No card for this request; an earlier proposal stays. The
                // builder refused on purpose, so this is a warning.
                log.warn(
                  { err: toError(err), kind: p.kind },
                  "coach write card not built",
                );
                return p.kind === "food"
                  ? { kind: "food", shown: false }
                  : { kind: "plan", shown: false, dropped: p.args.rows.length };
              }
              // A read failed: build it at the end of the turn, as before.
              log.warn(
                { err: toError(err), kind: p.kind },
                "coach write card not planned",
              );
              reply.writeCardProposal = proposal;
              reply.writeCardPrepared = null;
              return p.kind === "plan" && p.args.withGroceryList
                ? { kind: "plan", ...groceryList }
                : undefined;
            }
          }
          if (
            p.kind === "grocery" &&
            reply.writeCardProposal?.kind === "plan" &&
            reply.writeCardProposal.shopping
          ) {
            // The plan card already holds this shopping; a grocery card
            // would replace it and drop the meals.
            return { kind: "grocery_on_plan_card" };
          }
          if (p.kind !== "grocery" && p.kind !== "pantry") {
            reply.writeCardProposal = p;
            reply.writeCardPrepared = null;
            return;
          }
          // These two are worked out now, so the tool result can say what
          // the card shows. With no card to show, an earlier proposal from
          // this turn stays.
          try {
            if (p.kind === "pantry") {
              const plan = await planPantryCard(p.args, userId);
              if (!plan.payload) {
                return {
                  kind: "pantry",
                  shown: false,
                  rows: [],
                  dropped: plan.dropped,
                };
              }
              reply.writeCardProposal = p;
              reply.writeCardPrepared = plan.payload;
              return {
                kind: "pantry",
                shown: true,
                rows: plan.payload.rows.map(pantryRowLine),
                dropped: plan.dropped,
              };
            }
            const plan = await planGroceryCard(p.args, userId);
            if (!plan.payload) {
              return { kind: "grocery", shown: false, leftOff: plan.leftOff };
            }
            reply.writeCardProposal = p;
            reply.writeCardPrepared = plan.payload;
            return {
              kind: "grocery",
              shown: true,
              leftOff: plan.leftOff,
              unticked: plan.unticked,
            };
          } catch (err) {
            // Build it at the end of the turn instead, as before.
            log.warn(
              { err: toError(err), kind: p.kind },
              "coach write card not planned",
            );
            reply.writeCardProposal = p;
            reply.writeCardPrepared = null;
          }
        },
        planRecipePool: [],
        // Only when the app can draw the pantry card and the plan has the
        // pantry: otherwise the model never gets update_pantry.
        ...(pantryCard && { pantryCard: true }),
        // Not on a safety turn: the Coach is refusing, not setting goals.
        ...(goalsCard && intent !== "safety_refusal" && { goalsCard: true }),
        // Likewise the reminders card (A3).
        ...(a.remindersCard &&
          intent !== "safety_refusal" && { remindersCard: true }),
        ...(a.familyCard &&
          intent !== "safety_refusal" && { familyCard: true }),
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
        const step = toolStep(call, { writeCards });
        reply.trailEntries.push(step.trail);
        // step first: a new client queues it and then ignores the plain
        // status, so the line never flickers between the two labels.
        yield { type: "step", label: step.label };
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
  const reply = emptyReply();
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
  const reply = emptyReply();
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
