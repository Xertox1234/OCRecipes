/*
 * What is picked on the cards the Coach put together: which choice, and how
 * many people. Kept here and not in the card: the chat's list unmounts a row
 * it scrolls past, and the card would come back at its first choice.
 *
 * In memory only, by message id and card position; two numbers, no text.
 * Lost when the app closes, which is accepted.
 */
export interface ComposedPicks {
  choice: number;
  /** Null on a card with no counter. */
  people: number | null;
}

const picks = new Map<string, ComposedPicks>();

export const readComposedPicks = (cardKey: string | undefined) =>
  cardKey === undefined ? undefined : picks.get(cardKey);

export function keepComposedPicks(
  cardKey: string | undefined,
  now: ComposedPicks,
): void {
  if (cardKey !== undefined) picks.set(cardKey, now);
}
