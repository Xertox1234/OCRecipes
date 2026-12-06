import {
  buildGoalsPayload,
  buildRemindersPayload,
  buildFamilyPayload,
  buildFamilyAllergyPayload,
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
import type { FoodCardPayload } from "@shared/schemas/coach-write-cards";
import { isSmallFoodLog } from "../write-cards/food";
import { storage } from "../../storage";
import { logFoodAtOnce } from "./write-card-context";
import { createServiceLogger, toError } from "../../lib/logger";
import type { CoachIntent } from "../coach-intent-classifier";
import type { ReplyResult } from "./stream-reply";

const log = createServiceLogger("coach-pro-chat");

/**
 * The per-kind proposal logic of a write-card turn (audit 2026-11-24, L128):
 * each write tool call is worked out here, as far as it can be during the
 * call, so the tool result says what the card shows. A turn shows at most one
 * card: the last proposal wins, and it is recorded on `reply`.
 */
export function createWriteCardProposalHandler(a: {
  userId: string;
  conversationId: number;
  turnKey?: string;
  tz: string;
  intent: CoachIntent;
  /** The app can draw the plan card's shopping section (A1). */
  planShopCard: boolean;
  /** A small typed food log is applied at once, with Undo (T2). */
  quickLog: boolean;
  isAborted: () => boolean;
  reply: ReplyResult;
}): (p: WriteCardProposal) => Promise<void | WriteCardOutcome> {
  const { userId, intent, planShopCard, isAborted, reply } = a;
  const params = { turnKey: a.turnKey, conversationId: a.conversationId };
  const turn = { tz: a.tz };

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

  return async (p: WriteCardProposal): Promise<void | WriteCardOutcome> => {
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
      // taken) without ever seeing a stored profile. The add-an-allergy
      // variant (A4) names someone get_family already listed.
      const existing = p.existing ? ({ existing: true } as const) : {};
      try {
        const payload = p.existing
          ? await buildFamilyAllergyPayload(p.args, userId)
          : await buildFamilyPayload(p.args, userId);
        reply.writeCardProposal = p;
        reply.writeCardPrepared = payload;
        return {
          kind: "family",
          shown: true,
          rows: describeFamily(payload, {}),
          ...existing,
        };
      } catch (err) {
        if (err instanceof FamilyCardRefused) {
          return {
            kind: "family",
            shown: false,
            rows: "",
            refused: err.reason,
            ...existing,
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
              ? [`${row.plannedDate} ${row.mealType}: ${row.recipe.title}`]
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
  };
}
