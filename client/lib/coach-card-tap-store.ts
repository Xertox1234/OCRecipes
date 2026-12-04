import { addCardTap, type CardTap } from "@shared/schemas/coach-card-taps";

/*
 * What the user tapped on Coach cards since their last message (Coach
 * roadmap C2). Kept here and not in the chat screen: some taps close that
 * screen (the weekly report card returns to the tabs), and the tap must
 * still be there when the chat reopens.
 *
 * In memory only, at most CARD_TAPS_MAX pointers (message id, card position,
 * control name), no text. Lost when the app closes, which is accepted.
 */
let pending: CardTap[] = [];

export function recordCardTap(tap: CardTap): void {
  pending = addCardTap(pending, tap);
}

/**
 * Removes and returns the taps on the messages `isOpenMessage` accepts: the
 * open conversation's. Taps on other conversations' messages stay for them.
 */
export function takeCardTaps(
  isOpenMessage: (messageId: number) => boolean,
): CardTap[] {
  const taken = pending.filter((t) => isOpenMessage(t.messageId));
  pending = pending.filter((t) => !isOpenMessage(t.messageId));
  return taken;
}

export function clearCardTaps(): void {
  pending = [];
}
