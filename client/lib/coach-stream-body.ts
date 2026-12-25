import type { FinderAction } from "@shared/schemas/recipe-finder";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import type { BriefForm } from "@shared/lib/opening-brief";
import type { CardTap } from "@shared/schemas/coach-card-taps";

export interface CoachStreamExtras {
  warmUpId?: string | null;
  screenContext?: string;
  finderAction?: FinderAction;
  /** First send from a new chat that showed the opening brief. */
  openingBrief?: BriefForm;
  /** Coach write cards (spec 2026-11-09): this app can show them. */
  writeCards?: boolean;
  /** Sent from the new Coach home, which draws HOME_CARD_KINDS as well. */
  homeCards?: boolean;
  /** The live card on screen and the user's edits to it. */
  liveCard?: { cardId: string; edits: WriteCardEdits };
  /**
   * Regenerate: the saved question this send replaces. The server removes
   * that exchange itself, in the same step that admits the resend.
   */
  regenerateOf?: number;
  /**
   * What the user tapped on cards since their last message (Coach roadmap
   * C2): pointers to a saved message's card and one of its controls.
   */
  cardTaps?: CardTap[];
}

/**
 * Card kinds this build can draw beyond the first three (spec 2026-11-16).
 * The server gives Coach a card's tool only when its kind is listed, so a
 * build without the card is never told one is on screen. "quick_log" (Coach
 * roadmap T2): this build shows a food card that arrives already logged,
 * with Undo, so a small typed log is applied at once. "day_progress" (T3):
 * this build draws the day card that re-reads its numbers. "week_progress"
 * (T3): the seven-day card that does the same. "more_charts" (T4): this
 * build draws ring, sparkline and heatmap charts. "label_compare" (T4): two
 * scanned products side by side. "weekly_report" (A3): the user's weekly
 * report as a card that opens the full report. "reminders" (A3): a card that
 * switches the Coach Reminders types on and off. "family" (A3): a card that
 * adds one family member the user named. "layout_panel" (C5): the Coach's
 * panel of server-filled pieces for a review of a stretch of days.
 * "family_allergy" (A4): the family card that adds allergies to someone
 * already in the family. "scan_button": a reply's card can open the chat's
 * barcode scanner.
 */
export const EXTRA_CARD_KINDS = [
  "pantry",
  "goals",
  "allergy",
  "plan_shop",
  "quick_log",
  "day_progress",
  "week_progress",
  "more_charts",
  "label_compare",
  "weekly_report",
  "reminders",
  "family",
  "layout_panel",
  "family_allergy",
  "scan_button",
] as const;

/**
 * Kinds only the new Coach home draws (Coach v2 Phase 4). Today's Coach and
 * the voice call share EXTRA_CARD_KINDS and must not name these. "day_log":
 * the day card with its meals; the server sends it in place of day_progress.
 * "week_plan": the meals planned for today and the next six days, which open
 * into the full week. "grocery_list": one saved list, to tick and to open in
 * full. "my_recipe": one of the user's own recipes, to read and to cook.
 * "composed_card": a card the Coach puts together itself (Phase 5).
 */
const HOME_CARD_KINDS = [
  "day_log",
  "week_plan",
  "grocery_list",
  "my_recipe",
  "composed_card",
] as const;

/** The POST body for a coach message; unset extras are left out. */
export function buildCoachStreamBody(
  content: string,
  turnKey: string,
  extras?: CoachStreamExtras,
): Record<string, unknown> {
  const body: Record<string, unknown> = { content, turnKey };
  if (extras?.warmUpId) body.warmUpId = extras.warmUpId;
  if (extras?.screenContext) body.screenContext = extras.screenContext;
  if (extras?.finderAction) body.finderAction = extras.finderAction;
  if (extras?.openingBrief) body.openingBrief = extras.openingBrief;
  if (extras?.writeCards) {
    body.writeCards = true;
    body.cardKinds = [
      ...EXTRA_CARD_KINDS,
      ...(extras.homeCards ? HOME_CARD_KINDS : []),
    ];
  }
  if (extras?.liveCard) body.liveCard = extras.liveCard;
  if (extras?.regenerateOf) body.regenerateOf = extras.regenerateOf;
  if (extras?.cardTaps?.length) body.cardTaps = extras.cardTaps;
  return body;
}
