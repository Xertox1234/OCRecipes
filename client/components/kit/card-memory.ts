/*
 * What is open on a card, what of it was seen, and what was picked there.
 * Kept here and not in the card: the chat's list unmounts a row it scrolls
 * past, and a save card closed by hand would come back without its Save.
 *
 * In memory only, by card key; ids and numbers, no text. Cleared at sign-out.
 */
import { useRef, useState } from "react";

import { nextOpen, type OpenAction, type OpenState } from "./expand-card-utils";

export interface CardOpen extends OpenState {
  seen: readonly string[];
  /** A card's own choices, such as the recipe's servings. */
  picked: Readonly<Record<string, number>>;
}

/** How a card is the first time it is drawn. */
export type CardStart = "row" | "headings" | { part: string };

const cards = new Map<string, CardOpen>();

/** The next person on this phone starts with every card as it came. */
export function clearCardMemory(): void {
  cards.clear();
}

const asItCame = (start: CardStart): CardOpen => ({
  rowOpen: start !== "row",
  partId: typeof start === "object" ? start.part : null,
  seen: [],
  picked: {},
});

/** Without a key, only this mount remembers. */
export function useCardOpen(cardKey: string | undefined, start: CardStart) {
  const [open, setOpen] = useState<CardOpen>(
    () =>
      (cardKey === undefined ? undefined : cards.get(cardKey)) ??
      asItCame(start),
  );
  // Until the first press here nothing moves: a card that is open is just there.
  const [touched, setTouched] = useState(false);
  // Two changes in one step must not lose the first, and neither may two
  // parts of one card, each with this hook.
  const latest = useRef(open);
  const now = () =>
    (cardKey === undefined ? undefined : cards.get(cardKey)) ?? latest.current;
  const change = (next: Partial<CardOpen>) => {
    latest.current = { ...now(), ...next };
    if (cardKey !== undefined) cards.set(cardKey, latest.current);
    setOpen(latest.current);
  };
  return {
    open,
    touched,
    press: (action: OpenAction) => {
      setTouched(true);
      change(nextOpen(now(), action));
    },
    see: (id: string) => {
      if (now().seen.includes(id)) return;
      change({ seen: [...now().seen, id] });
    },
    pick: (id: string, value: number) =>
      change({ picked: { ...now().picked, [id]: value } }),
  };
}
