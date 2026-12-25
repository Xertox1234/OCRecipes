import type { CoachIntent } from "../coach-intent-classifier";
import type { CardTurnFlags } from "./card-request";
import type { CoachChatParams } from "./types";

/** The card kinds the app can opt into beyond the always-on write cards. */
export type OptionalCardKind =
  | "pantry"
  | "goals"
  | "reminders"
  | "family"
  | "family_allergy";

/**
 * What cards this turn may show (audit 2026-11-24, L132). Derived once per
 * turn from the request and the tier, then handed to every stage, so no stage
 * re-derives which cards are on.
 */
export interface CardCapability {
  /** Coach Pro and the app can draw write cards at all. */
  enabled: boolean;
  /** The optional kinds on this turn (empty when not enabled). */
  kinds: ReadonlySet<OptionalCardKind>;
  /** The app can draw the plan card's shopping section (A1). */
  planShop: boolean;
  /** A small typed food log is applied at once, with Undo (T2). */
  quickLog: boolean;
  dayProgress: boolean;
  weekProgress: boolean;
  weekPlan: boolean;
  groceryList: boolean;
  myRecipe: boolean;
  moreCharts: boolean;
  labelCompare: boolean;
  weeklyReport: boolean;
  layoutPanel: boolean;
  composedCard: boolean;
  /** A card can open the chat's barcode scanner. */
  scanButton: boolean;
}

/** Write cards ride on Coach Pro's blocks; the free tier never gets them. */
export function deriveCardCapability(
  params: CardTurnFlags & Pick<CoachChatParams, "isCoachPro">,
): CardCapability {
  const enabled = !!params.writeCards && params.isCoachPro;
  const on = (flag?: boolean) => enabled && !!flag;
  const kinds = new Set<OptionalCardKind>();
  if (on(params.pantryCard)) kinds.add("pantry");
  if (on(params.goalsCard)) kinds.add("goals");
  if (on(params.remindersCard)) kinds.add("reminders");
  if (on(params.familyCard)) kinds.add("family");
  if (on(params.familyAllergyCard)) kinds.add("family_allergy");
  return {
    enabled,
    kinds,
    planShop: on(params.planShopCard),
    quickLog: on(params.quickLog),
    dayProgress: on(params.dayProgressCard),
    weekProgress: on(params.weekProgressCard),
    weekPlan: on(params.weekPlanCard),
    groceryList: on(params.groceryListCard),
    myRecipe: on(params.myRecipeCard),
    moreCharts: on(params.moreCharts),
    labelCompare: on(params.labelCompareCard),
    weeklyReport: on(params.weeklyReportCard),
    layoutPanel: on(params.layoutPanelCard),
    composedCard: on(params.composedCard),
    scanButton: on(params.scanButton),
  };
}

/**
 * The tool options this turn's capability allows. The pantry card is on for
 * the whole turn; the goals, reminders and family cards (both forms) are not
 * on a safety turn, where the Coach is refusing, not setting things.
 */
export function cardToolOptions(
  cap: CardCapability,
  intent: CoachIntent,
): {
  writeCards?: true;
  pantryCard?: true;
  goalsCard?: true;
  remindersCard?: true;
  familyCard?: true;
  familyAllergyCard?: true;
} {
  if (!cap.enabled) return {};
  const calm = intent !== "safety_refusal";
  return {
    writeCards: true,
    ...(cap.kinds.has("pantry") && { pantryCard: true as const }),
    ...(cap.kinds.has("goals") && calm && { goalsCard: true as const }),
    ...(cap.kinds.has("reminders") && calm && { remindersCard: true as const }),
    ...(cap.kinds.has("family") && calm && { familyCard: true as const }),
    ...(cap.kinds.has("family_allergy") &&
      calm && { familyAllergyCard: true as const }),
  };
}
