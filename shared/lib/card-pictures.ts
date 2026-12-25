/**
 * The card eval's pictures (Coach v2 Phase 5, step 9): what the picture
 * script hands to the development-only Card results screen, one at a time.
 */
import type { CoachBlock } from "../schemas/coach-blocks";

export const CARD_PICTURES_PORT = 3190;

export interface CardPicture {
  id: string;
  message: string;
  text: string;
  blocks: CoachBlock[];
  /** Said under the reply: why a card is missing, or that nothing came. */
  note: string | null;
}

/**
 * What the script answers: draw this, scrolled to here, or stop. `now` is the
 * eval's local date and time with no zone, so any device shows the eval's day.
 */
export type PictureStep =
  | { done: true }
  | { done: false; now: string; picture: CardPicture; y: number };

/** Kept of the last screen when a long reply takes several pictures. */
const OVERLAP = 80;

/** Where to scroll so that pictures `view` high cover `height`. */
export function scrollStops(height: number, view: number): number[] {
  const last = Math.max(0, Math.ceil(height - view));
  const step = Math.max(1, view - OVERLAP);
  const stops = [0];
  while (stops[stops.length - 1] < last)
    stops.push(Math.min(last, stops[stops.length - 1] + step));
  return stops;
}
