/**
 * The card capability an app declares on a Coach request, and the turn flags
 * the server derives from it. Shared by the chat send route and the Coach
 * voice call route (V3), so a new card kind reaches both at once.
 */
import { z } from "zod";
import { allowsLookingBack } from "@shared/lib/ai-sharing";
import type { PremiumFeatures } from "@shared/types/premium";
import { storage } from "../../storage";
import { logger, toError } from "../../lib/logger";
import type { CoachChatParams } from "./types";

/**
 * Card kinds beyond the first three that an app can declare (spec
 * 2026-11-16). The list's own length caps the array, so a new kind can't
 * leave the cap a step behind.
 */
export const CARD_KINDS = [
  "pantry",
  "goals",
  "allergy",
  "plan_shop",
  "quick_log",
  "day_progress",
  "day_log",
  "week_progress",
  "week_plan",
  "grocery_list",
  "my_recipe",
  "more_charts",
  "label_compare",
  "weekly_report",
  "layout_panel",
  "composed_card",
  "reminders",
  "family",
  "family_allergy",
  "scan_button",
] as const;

export type CardKind = (typeof CARD_KINDS)[number];

/** The request body fields that declare what cards the app can draw. */
export const cardRequestShape = {
  // Coach write cards (spec 2026-11-09): the app can show them.
  writeCards: z.literal(true).optional(),
  // Card kinds added after the first three (spec 2026-11-16). An app
  // that cannot draw a kind does not list it, and the coach is then
  // never given the tool that makes that card.
  cardKinds: z.array(z.enum(CARD_KINDS)).max(CARD_KINDS.length).optional(),
};

export interface CardRequest {
  writeCards?: true;
  cardKinds?: CardKind[];
}

/**
 * The user's family-planning switch. Only a plan with family profiles can
 * have it on, so the read is skipped otherwise. A failed read turns family
 * planning off for this turn (get_family and add_family_allergy are simply
 * not offered); the request still goes through.
 */
export async function readFamilyPlanningEnabled(
  userId: string,
  features: Pick<PremiumFeatures, "familyProfiles">,
): Promise<boolean> {
  if (!features.familyProfiles) return false;
  try {
    return !!(await storage.getUserProfile(userId))?.familyPlanningEnabled;
  } catch (err) {
    logger.warn(
      { err: toError(err) },
      "family planning switch read failed; off for this turn",
    );
    return false;
  }
}

/**
 * Whether the user's AI permission covers looking back at earlier messages and
 * meals. A failed read leaves it off for this turn. Typed chat only: a voice
 * call goes to another company, which the privacy page doesn't say gets this.
 */
export async function readLookingBackAllowed(
  userId: string,
  features: Pick<PremiumFeatures, "coachPro">,
): Promise<boolean> {
  if (!features.coachPro) return false;
  try {
    const status = await storage.getAiSharingStatus(userId);
    return !!status && allowsLookingBack(status);
  } catch (err) {
    logger.warn(
      { err: toError(err) },
      "AI permission read failed; no looking back this turn",
    );
    return false;
  }
}

export type CardTurnFlags = Pick<
  CoachChatParams,
  | "writeCards"
  | "pantryCard"
  | "goalsCard"
  | "remindersCard"
  | "familyCard"
  | "familyAllergyCard"
  | "familyRead"
  | "allergyCard"
  | "planShopCard"
  | "quickLog"
  | "dayProgressCard"
  | "dayLogCard"
  | "weekProgressCard"
  | "weekPlanCard"
  | "groceryListCard"
  | "myRecipeCard"
  | "moreCharts"
  | "labelCompareCard"
  | "weeklyReportCard"
  | "layoutPanelCard"
  | "composedCard"
  | "scanButton"
>;

/** The turn's card flags from what the app declared and the user's plan. */
export function cardTurnFlags(
  body: CardRequest,
  features: Pick<PremiumFeatures, "pantryTracking" | "familyProfiles">,
  familyPlanningEnabled: boolean,
): CardTurnFlags {
  const has = (kind: CardKind) => !!body.cardKinds?.includes(kind);
  return {
    writeCards: body.writeCards,
    // The pantry card needs an app that can draw it and a plan with the pantry.
    pantryCard: has("pantry") && !!features.pantryTracking,
    // The goals card needs only an app that can draw it.
    goalsCard: has("goals"),
    // Coach roadmap A3: the reminders card needs only an app that draws it.
    remindersCard: has("reminders"),
    // A3: the family card needs an app that draws it and a plan with family
    // profiles, as the Family screen's create does.
    familyCard: has("family") && !!features.familyProfiles,
    // A4: the add-an-allergy card needs an app that draws it, family
    // profiles on the plan and the user's family-planning switch on, as
    // get_family does.
    familyAllergyCard:
      has("family_allergy") &&
      !!features.familyProfiles &&
      familyPlanningEnabled,
    // A4: the Coach reads the family when the plan has family profiles and the
    // user's own family-planning switch is on, read per request.
    familyRead: !!features.familyProfiles && familyPlanningEnabled,
    allergyCard: has("allergy"),
    planShopCard: has("plan_shop"),
    // Coach roadmap T2: the app shows a food log applied at once, with Undo.
    quickLog: has("quick_log"),
    // Coach roadmap T3: the app draws a day progress card and keeps it current.
    // The day log answers the same request, so an app that draws only that one
    // still has the Coach told it can ask for the day.
    dayProgressCard: has("day_progress") || has("day_log"),
    // Coach v2 Phase 4: the app draws the day log, sent in its place.
    dayLogCard: has("day_log"),
    weekProgressCard: has("week_progress"),
    // Coach v2 Phase 4: the app draws the week of planned meals.
    weekPlanCard: has("week_plan"),
    // Coach v2 Phase 4: the app draws one of the user's grocery lists.
    groceryListCard: has("grocery_list"),
    // Coach v2 Phase 4: the app draws one of the user's own recipes.
    myRecipeCard: has("my_recipe"),
    // Coach roadmap T4: the app draws ring, sparkline and heatmap charts.
    moreCharts: has("more_charts"),
    // T4: the app draws two scanned products side by side.
    labelCompareCard: has("label_compare"),
    // Coach roadmap A3: the app draws the weekly report card.
    weeklyReportCard: has("weekly_report"),
    // Coach roadmap C5: the app draws the layout panel.
    layoutPanelCard: has("layout_panel"),
    // Coach v2 Phase 5: the app draws a card the Coach composed.
    composedCard: has("composed_card"),
    // The app can open the chat's barcode scanner from a card.
    scanButton: has("scan_button"),
  };
}
