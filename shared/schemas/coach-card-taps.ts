import { z } from "zod";
import type { CoachBlock } from "./coach-blocks";

/*
 * What the user tapped on a Coach card (Coach roadmap C2, spec
 * docs/superpowers/specs/2026-12-04-coach-sees-its-cards-design.md, Part 2).
 *
 * A tap is a pointer: which message, which card in it, which control. It
 * carries no text. The server writes the sentence the Coach reads, from the
 * card it stored.
 */

/** The most taps one message carries. */
export const CARD_TAPS_MAX = 10;

/** The longest list read at all; the rest is ignored. */
const CARD_TAPS_READ_MAX = 50;

/**
 * The controls each card type offers. A save, an undo or an edit on a write
 * card, a recipe finder choice and an accepted commitment already go through
 * the server, so they are not taps.
 */
export const CARD_TAP_CONTROLS = {
  action_card: ["button"],
  suggestion_list: ["item"],
  recipe_card: ["view", "cook"],
  my_recipe: ["view", "cook"],
  meal_plan_card: ["add_plan"],
  weekly_report: ["open"],
  commitment_card: ["dismiss"],
} as const satisfies Partial<Record<CoachBlock["type"], readonly string[]>>;

export const CARD_TAP_CONTROL_NAMES = [
  "button",
  "item",
  "view",
  "cook",
  "add_plan",
  "open",
  "dismiss",
] as const;

export type CardTapControl = (typeof CARD_TAP_CONTROL_NAMES)[number];

export const cardTapSchema = z
  .object({
    messageId: z.number().int().positive(),
    blockIndex: z.number().int().min(0).max(49),
    control: z.enum(CARD_TAP_CONTROL_NAMES),
    itemIndex: z.number().int().min(0).max(49).optional(),
  })
  .strict();

export type CardTap = z.infer<typeof cardTapSchema>;

const sameTap = (a: CardTap, b: CardTap) =>
  a.messageId === b.messageId &&
  a.blockIndex === b.blockIndex &&
  a.control === b.control &&
  a.itemIndex === b.itemIndex;

/** `list` with `tap` as its newest entry: the same tap once, the oldest dropped. */
export function addCardTap(list: readonly CardTap[], tap: CardTap): CardTap[] {
  return [...list.filter((t) => !sameTap(t, tap)), tap].slice(-CARD_TAPS_MAX);
}

/**
 * The taps in a value of unknown shape (a request body, a stored row). An
 * entry that does not parse is left out, and so is anything that is not a
 * list: a bad tap never costs the user their message.
 */
export function parseCardTaps(raw: unknown): CardTap[] {
  if (!Array.isArray(raw)) return [];
  let taps: CardTap[] = [];
  for (const entry of raw.slice(0, CARD_TAPS_READ_MAX)) {
    const parsed = cardTapSchema.safeParse(entry);
    if (parsed.success) taps = addCardTap(taps, parsed.data);
  }
  return taps;
}

/** Whether a card of `blockType` offers `control`. */
export function controlFitsBlock(
  blockType: string,
  control: CardTapControl,
): boolean {
  if (!Object.hasOwn(CARD_TAP_CONTROLS, blockType)) return false;
  const offered: readonly string[] =
    CARD_TAP_CONTROLS[blockType as keyof typeof CARD_TAP_CONTROLS];
  return offered.includes(control);
}
