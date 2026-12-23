import type { CoachWriteCard } from "@shared/schema";
import { civilDateString } from "../../lib/civil-date";
import { WriteCardEditError } from "./errors";

/**
 * True once the local day a card was shown on is over (food: audit
 * 2026-11-24, L107; every kind: Coach v2 Phase 4). What a card offers was
 * worked out for that day. The row's creation time is the day it was shown;
 * nothing new is stored.
 */
export function dayOver(
  card: Pick<CoachWriteCard, "createdAt">,
  tz: string,
  now: Date,
): boolean {
  return civilDateString(card.createdAt, tz) < civilDateString(now, tz);
}

/** The card as it stands now: a live one from an earlier day has expired. */
export function closeIfDayOver(
  card: CoachWriteCard,
  tz: string,
  now: Date,
): CoachWriteCard {
  return card.status === "live" && dayOver(card, tz, now)
    ? { ...card, status: "expired" }
    : card;
}

/** Refuses to save a card from an earlier day. */
export function assertDayNotOver(
  card: CoachWriteCard,
  tz: string,
  now: Date,
): void {
  if (!dayOver(card, tz, now)) return;
  throw new WriteCardEditError(
    card.kind === "food"
      ? "This card is from an earlier day. Tell Coach what you ate to log it."
      : "This card is from an earlier day. Ask Coach again for a new one.",
  );
}
