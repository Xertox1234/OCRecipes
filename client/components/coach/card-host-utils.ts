/**
 * Coach v2 card host (Phase 2, PR 5): the cards of the newest Coach reply
 * are drawn in full; older ones fold into a one-line receipt that opens the
 * card again on tap. One-time controls (quick replies, forms) are dropped
 * from older replies: they belong to a moment that has passed.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import { splitFinderText } from "@shared/lib/finder-fallback-text";
import {
  isFinderBlockType,
  type FinderBlock,
} from "@shared/schemas/recipe-finder";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { ReceiptParts } from "@/components/kit/receipt-utils";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import type { TimelineRow } from "./timeline-utils";
import {
  isPhotoTurnText,
  latestLiveWriteCard,
  lockOlderWriteCards,
  readOnlyWriteCards,
} from "./coach-chat-utils";

const WRITE_CARD_NAMES: Record<string, string> = {
  food: "Food",
  grocery: "Grocery",
  plan: "Meal plan",
  pantry: "Pantry",
  goals: "Goals",
  allergy: "Allergy",
  reminders: "Reminders",
  family: "Family",
};

const WRITE_CARD_SAVED: Record<string, string> = {
  food: "Logged food",
  grocery: "Added to groceries",
  plan: "Added to the plan",
  pantry: "Updated the pantry",
  goals: "Updated goals",
  allergy: "Updated allergies",
  reminders: "Set reminders",
  family: "Updated the family",
};

const BLOCK_NAMES: Record<string, string> = {
  action_card: "Suggestion",
  commitment_card: "Commitment",
  day_progress: "Day progress",
  day_log: "Day log",
  week_plan: "Week plan",
  grocery_list: "Grocery list",
  week_progress: "Week progress",
  inline_chart: "Chart",
  label_compare: "Label comparison",
  layout_panel: "Summary",
  meal_plan_card: "Meal plan",
  recipe_offer: "Recipe idea",
  recipe_results: "Recipes found",
  recipe_adjust: "Recipe changes",
  recipe_questions: "Recipe questions",
  suggestion_list: "Suggestions",
  weekly_report: "Weekly report",
  checked_trail: "What I checked",
};

/** The receipt line a folded card shows. */
export function blockReceipt(block: CoachBlock): ReceiptParts {
  const b = block as { type: string } & Record<string, unknown>;
  if (b.type === "recipe_card") {
    const r = b.recipe as { title: string; calories: number };
    return {
      action: "Recipe",
      subject: r.title,
      detail: `${Math.round(r.calories)} kcal`,
      spokenDetail: `${Math.round(r.calories)} calories`,
    };
  }
  if (b.type === "my_recipe") {
    const r = b.recipe as { title: string; calories: number | null };
    return {
      action: "Recipe",
      subject: r.title,
      ...(r.calories !== null && {
        detail: `${r.calories} kcal`,
        spokenDetail: `${r.calories} calories`,
      }),
    };
  }
  // The Coach gave this one its own title.
  if (b.type === "composed_card") return { action: String(b.title) };
  if (b.type === "write_card") {
    const kind = String(b.kind);
    // A meal photo's card is an estimate (Coach v2 meal estimate).
    const fromPhoto =
      (b.payload as { fromPhoto?: boolean } | undefined)?.fromPhoto === true;
    const name = fromPhoto
      ? "Food estimate"
      : (WRITE_CARD_NAMES[kind] ?? "Card");
    switch (b.status) {
      case "saved":
        return { action: WRITE_CARD_SAVED[kind] ?? `${name} saved` };
      case "replaced":
        return { action: `${name} card, replaced by a newer one` };
      case "expired":
        return { action: `${name} card, expired` };
      default:
        return { action: `${name} card, not saved` };
    }
  }
  if (b.type === "recipe_results" && Array.isArray(b.items)) {
    const n = b.items.length;
    if (n === 0) return { action: "No recipes found" };
    return {
      action:
        b.source === "inspired"
          ? `${n} idea${n === 1 ? "" : "s"}`
          : `${n} recipe${n === 1 ? "" : "s"} found`,
    };
  }
  if (b.type === "recipe_offer") {
    const dish = (b.flow as { dish?: string } | undefined)?.dish;
    return { action: "Recipe idea", ...(dish && { subject: dish }) };
  }
  if (b.type === "meal_plan_card" && typeof b.title === "string") {
    return { action: "Meal plan", subject: b.title };
  }
  return { action: BLOCK_NAMES[b.type] ?? "Card" };
}

/** A save card with nothing left to do: it is drawn as one line already. */
export function isClosedSaveCard(block: CoachBlock): boolean {
  return (
    block.type === "write_card" &&
    (block.status === "expired" || block.status === "replaced")
  );
}

/**
 * A write card that draws itself as one line on an older reply. A saved one
 * too: a receipt in its place would cut off the flash and take Undo away.
 */
export function drawsOwnLine(block: CoachBlock): boolean {
  return block.type === "write_card" && block.status !== "live";
}

/**
 * The reply asked for something: its last words, or a form. Not just any quick
 * replies: the Coach adds those to nearly every reply, as suggestions
 * (`pickedAnswer`).
 */
function asksUser(content: string, metadata: unknown): boolean {
  // Only an emoji or a closing mark may follow the question mark.
  if (/\?[^\p{L}\p{N}]*$/u.test(content)) return true;
  const blocks = (metadata as { blocks?: unknown } | null | undefined)?.blocks;
  return (
    Array.isArray(blocks) &&
    blocks.some((b: { type?: string } | null) => b?.type === "form")
  );
}

/** "Lunch", "About 2 cups"; a longer button is a request of its own. */
const ANSWER_WORDS = 3;

/** The user's words are a short button of the reply before: an answer to it. */
function pickedAnswer(words: string, replyMetadata: unknown): boolean {
  const said = words.trim();
  if (said.split(/\s+/).length > ANSWER_WORDS) return false;
  const blocks = (replyMetadata as { blocks?: unknown } | null | undefined)
    ?.blocks;
  if (!Array.isArray(blocks)) return false;
  return blocks.some(
    (b: { type?: string; options?: { message?: string }[] } | null) =>
      b?.type === "quick_replies" &&
      Array.isArray(b.options) &&
      b.options.some((o) => o?.message?.trim() === said),
  );
}

/**
 * What "Ask again" sends, by the reply it is under: the question that reply
 * answered. A photo can't be sent again as words, and a reply whose question
 * is on a page not loaded yet has none. Nor has one that followed the user's
 * answer to the Coach the same day: "Breakfast" alone would spend a message
 * and ask for nothing.
 */
export function askAgainTexts(
  rows: readonly TimelineRow[],
): ReadonlyMap<number, string> {
  const texts = new Map<number, string>();
  let question: string | null = null;
  let asked = false;
  // The reply just before, on the same day.
  let before: unknown = null;
  for (const row of rows) {
    if (row.kind !== "message") {
      asked = false;
      before = null;
      continue;
    }
    const { id, role, content, metadata } = row.message;
    if (role === "user") {
      question =
        content.trim() &&
        !asked &&
        !isPhotoTurnText(content) &&
        !pickedAnswer(content, before)
          ? content
          : null;
    } else if (role === "assistant") {
      asked = asksUser(content, metadata);
      before = metadata;
      if (question !== null) texts.set(id, question);
      question = null;
    }
  }
  return texts;
}

const ONE_TIME = new Set(["quick_replies", "form"]);

/** The notes a reply used are named under it, not drawn as a card. */
export function isCard(block: CoachBlock): boolean {
  return block.type !== "memory_refs";
}

/** The notes (by id) a reply used, or null. */
export function rememberedNotes(
  blocks: readonly CoachBlock[],
): readonly number[] | null {
  for (const b of blocks) if (b.type === "memory_refs") return b.ids;
  return null;
}

/** Kept (as a receipt) once its reply is no longer the newest. */
export function shownWhenFolded(block: CoachBlock): boolean {
  return isCard(block) && !ONE_TIME.has(block.type);
}

/** The newest Coach reply in the timeline: its cards stay open. */
export function latestAssistantId(rows: readonly TimelineRow[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.kind === "message" && row.message.role === "assistant") {
      return row.message.id;
    }
  }
  return null;
}

/** The reply the chat ends on: null once anything was said after it. */
export function closingReplyId(rows: readonly TimelineRow[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.kind !== "message") continue;
    return row.message.role === "assistant" ? row.message.id : null;
  }
  return null;
}

export function hasFinderCard(blocks: readonly CoachBlock[]): boolean {
  return blocks.some((b) => isFinderBlockType(b.type));
}

/**
 * A reply's text, parted into what its bubble says and what is left to its
 * cards. With a recipe search card the saved text repeats that card in words,
 * for apps that can't draw it: only the Coach's own words stay in the bubble.
 */
export function replyText(
  content: string,
  blocks: readonly CoachBlock[],
): { bubble: string; card: string } {
  for (const block of blocks) {
    if (!isFinderBlockType(block.type)) continue;
    const { lead, card } = splitFinderText(content, block as FinderBlock);
    return { bubble: lead, card };
  }
  return { bubble: content, card: content };
}

/**
 * Phase 3, PR 1: the cards each reply shows in the timeline, with write cards
 * locked the way today's Coach locks them: a live card stays live until a
 * newer write card replaces it, whatever replies come between
 * (`lockOlderWriteCards`). Without Coach Pro every write card is read-only
 * (owner ruling 2026-11-30). `raw` is in timeline order, oldest first.
 */
export function timelineCards(
  raw: ReadonlyMap<number, CoachBlock[]>,
  isCoachPro: boolean,
): Map<number, CoachBlock[]> {
  const ids = [...raw.keys()];
  const lists = ids.map((id) => raw.get(id)!);
  const locked = isCoachPro
    ? lockOlderWriteCards(lists)
    : readOnlyWriteCards(lists);
  return new Map(ids.map((id, i) => [id, locked[i]]));
}

/**
 * The cards in a stretch of the past, all read-only: that is also so for a
 * live one so far back that the newest messages loaded don't hold it.
 */
export function pastCards(
  raw: ReadonlyMap<number, CoachBlock[]>,
  isCoachPro: boolean,
): Map<number, CoachBlock[]> {
  const closed = [...raw].map(([id, blocks]): [number, CoachBlock[]] => [
    id,
    blocks.map((b) =>
      b.type === "write_card" && b.status === "live"
        ? { ...b, status: "expired" as const }
        : b,
    ),
  ]);
  return timelineCards(new Map(closed), isCoachPro);
}

/**
 * The live write card across the timeline (null: none) and the user's edits
 * to it, sent with the next message so the Coach answers about the card as
 * it stands.
 */
export function liveCard(
  cards: ReadonlyMap<number, CoachBlock[]>,
  edits: Readonly<Record<string, WriteCardEdits>>,
): {
  cardId: string;
  edits?: WriteCardEdits;
} | null {
  const live = latestLiveWriteCard([...cards.values()]);
  if (!live) return null;
  const cardEdits = edits[live.cardId];
  return cardEdits
    ? { cardId: live.cardId, edits: cardEdits }
    : { cardId: live.cardId };
}

/** What a reply's cards read from the screen's shared card state. */
interface CardState {
  messageId: number;
  blocks: readonly CoachBlock[];
  usedKeys: ReadonlySet<string>;
  cardEdits: Readonly<Record<string, WriteCardEdits>>;
}

/**
 * Whether one reply's cards would draw the same from two versions of the
 * screen's card state. Both objects are replaced whole on any tap, so the
 * host compares only its own part: its chips and asks (keys that start with
 * its message id) and the edits of its live write card (audit 2026-12-19,
 * M11).
 */
export function sameCardState(prev: CardState, next: CardState): boolean {
  if (prev.messageId !== next.messageId || prev.blocks !== next.blocks) {
    return false;
  }
  if (prev.usedKeys !== next.usedKeys) {
    const own = `${next.messageId}-`;
    const mine = (keys: ReadonlySet<string>) =>
      [...keys].filter((k) => k.startsWith(own));
    const before = mine(prev.usedKeys);
    const after = mine(next.usedKeys);
    if (
      before.length !== after.length ||
      after.some((k) => !prev.usedKeys.has(k))
    ) {
      return false;
    }
  }
  if (prev.cardEdits !== next.cardEdits) {
    for (const block of next.blocks) {
      if (block.type !== "write_card" || block.status !== "live") continue;
      if (prev.cardEdits[block.cardId] !== next.cardEdits[block.cardId]) {
        return false;
      }
    }
  }
  return true;
}
