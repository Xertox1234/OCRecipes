// client/components/coach/card-surface-utils.ts
/**
 * Coach roadmap M1 (spec 2026-12-11-coach-card-sheet-and-pin-design.md): a
 * card can open full height in a sheet, and a living card can be pinned
 * above the message box, one at a time (owner ruling 2026-12-09). Decided in
 * the app from the card's type: nothing here reaches the server or the model.
 */
import type {
  CoachBlock,
  DayProgressBlock,
  WeekProgressBlock,
} from "@shared/schemas/coach-blocks";
import { dayProgressTitle } from "./blocks/day-progress-utils";
import { weekTitle } from "./blocks/week-progress-utils";
import { reportEyebrow } from "./blocks/weekly-report-card-utils";

export interface CardSurfaces {
  /** Has more to show than a bubble-width card: opens in the sheet. */
  open: boolean;
  /** Re-reads its numbers (roadmap T3), so a pinned copy stays true. */
  pin: boolean;
}

/** Living cards only: a pinned snapshot would go stale without saying so. */
const PINNABLE = new Set<CoachBlock["type"]>(["day_progress", "week_progress"]);

/**
 * Write cards, forms, quick replies and the recipe finder keep state with
 * the chat; drawing them a second time in the sheet is roadmap M2's work.
 */
const OPENABLE = new Set<CoachBlock["type"]>([
  ...PINNABLE,
  "meal_plan_card",
  "layout_panel",
  "weekly_report",
  "label_compare",
]);

export function cardSurfaces(block: CoachBlock): CardSurfaces {
  return { open: OPENABLE.has(block.type), pin: PINNABLE.has(block.type) };
}

export type PinnableBlock = DayProgressBlock | WeekProgressBlock;

export function isPinnable(block: CoachBlock): block is PinnableBlock {
  return PINNABLE.has(block.type);
}

/**
 * The card's name for its buttons, the sheet's title and announcements.
 * Carries the card's own title where it has one, so two cards in one chat
 * are not two identical buttons to a screen reader. `today` is the phone's
 * day (`useLocalToday`).
 */
export function cardName(block: CoachBlock, today: string): string {
  switch (block.type) {
    case "day_progress":
      return `Day totals, ${dayProgressTitle(block.date, today)}`;
    case "week_progress":
      return `Calories, ${weekTitle(block.endDate, today)}`;
    case "meal_plan_card":
      return `Meal plan: ${block.title}`;
    case "layout_panel":
      return block.title;
    case "weekly_report":
      return reportEyebrow(block);
    case "label_compare":
      return `Compare ${block.items[0].name} and ${block.items[1].name}`;
    default:
      return "Card";
  }
}

/** A saved card's identity: its message and its place in that message. */
export function pinKey(messageId: number, blockIndex: number): string {
  return `${messageId}-${blockIndex}`;
}

export interface PinnedCard {
  /** `pinKey(messageId, blockIndex)`. */
  key: string;
  messageId: number;
  blockIndex: number;
  conversationId: number;
  block: PinnableBlock;
}

export type PinAction =
  | { type: "pin"; card: PinnedCard }
  /** Pin, or unpin when this card is the one pinned (the card's Pin button). */
  | { type: "toggle"; card: PinnedCard }
  | { type: "unpin"; key: string }
  | { type: "conversation"; conversationId: number | null };

/** What the message row needs from the chat for Open and Pin. */
export interface CardSurfacesContext {
  onOpen: (messageId: number, blockIndex: number, block: CoachBlock) => void;
  onTogglePin: (
    messageId: number,
    blockIndex: number,
    block: CoachBlock,
  ) => void;
}

/** One pin at a time; a new pin replaces the old (owner ruling 2026-12-09). */
export function pinReducer(
  state: PinnedCard | null,
  action: PinAction,
): PinnedCard | null {
  switch (action.type) {
    case "pin":
      return action.card;
    case "toggle":
      return state?.key === action.card.key ? null : action.card;
    case "unpin":
      return state?.key === action.key ? null : state;
    case "conversation":
      return state && state.conversationId === action.conversationId
        ? state
        : null;
  }
}

/** "Today so far · 1,340 / 2,000 cal · Protein 92 / 140 g". */
export function pinnedDayLine(
  title: string,
  rows: readonly { label: string; text: string }[],
): string {
  const [calories, protein] = rows;
  return [title, calories?.text, protein && `Protein ${protein.text}`]
    .filter(Boolean)
    .join(" · ");
}

/** "Last 7 days · Average 1,850 cal over 5 days logged · goal 2,000". */
export function pinnedWeekLine(title: string, summary: string): string {
  return `${title} · ${summary}`;
}
