import { KIT_SPRINGS } from "@/constants/kit-motion";

/** The shortest opening, in seconds since the app took over from the still picture. */
export const OPENING = {
  writeStart: 0.08,
  writeEnd: 0.56,
  /** One round of writing, over and over until the app is ready. */
  loop: 0.6,
  dropStart: 0.7,
  dropEnd: 0.98,
  growStart: 1.06,
  growEnd: 1.41,
  homeStart: 1.26,
  homeEnd: 1.56,
} as const;

const FIRST_LEAVE = OPENING.writeStart + OPENING.loop;

/** Each 0 to 1. */
export type OpeningFrame = {
  /** How much of each line is written. */
  topLine: number;
  secondLine: number;
  /** How far each line has fallen into the bowl. */
  topDrop: number;
  secondDrop: number;
  /** How far the bowl is pushed down. */
  dip: number;
  /** From the bowl's own size to the whole page. */
  grow: number;
  /** The page showing through. */
  fade: number;
};

/** How far `t` is from `from` to `to`: 0 before, 1 after. */
export function progress(t: number, from: number, to: number): number {
  "worklet";
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

function smooth(t: number): number {
  "worklet";
  return t * t * (3 - 2 * t);
}

/** When the writing may stop: the end of the round that is under way at `readyAt`. */
export function leaveAt(readyAt: number): number {
  "worklet";
  const { writeStart, loop } = OPENING;
  const rounds = Math.ceil((readyAt - writeStart) / loop - 1e-6);
  return writeStart + loop * Math.max(1, rounds);
}

// The bowl is knocked down and comes back on the kit's settle spring.
const { damping, stiffness } = KIT_SPRINGS.settle as {
  damping: number;
  stiffness: number;
};
const DECAY = damping / 2;
const SWING = Math.sqrt(stiffness - DECAY * DECAY);
const PEAK_AT = Math.atan2(SWING, DECAY) / SWING;
const PEAK = Math.exp(-DECAY * PEAK_AT) * Math.sin(SWING * PEAK_AT);

function knock(sinceHit: number): number {
  "worklet";
  if (sinceHit <= 0) return 0;
  return (Math.exp(-DECAY * sinceHit) * Math.sin(SWING * sinceHit)) / PEAK;
}

/** The picture `t` seconds in. `leave` is `Infinity` until the app is ready. */
export function openingFrame(t: number, leave: number): OpeningFrame {
  "worklet";
  const { writeStart, loop } = OPENING;
  const writing = t > writeStart && t < leave;
  const round = writing ? (t - writeStart) % loop : 0;
  // Each line is wiped, then written again.
  const topLine =
    1 - smooth(progress(round, 0, 0.08)) + smooth(progress(round, 0.1, 0.32));
  const secondLine =
    1 - smooth(progress(round, 0, 0.06)) + smooth(progress(round, 0.28, 0.48));

  // The table's moments, moved to wherever this opening leaves.
  const s = t - leave + FIRST_LEAVE;
  const secondLands = OPENING.dropEnd - 0.12;
  const grow = progress(s, OPENING.growStart, OPENING.growEnd);
  return {
    topLine: Math.min(1, Math.max(0, topLine)),
    secondLine: Math.min(1, Math.max(0, secondLine)),
    topDrop: progress(s, OPENING.dropStart + 0.1, OPENING.dropEnd),
    secondDrop: progress(s, OPENING.dropStart, secondLands),
    dip: Math.min(
      1,
      Math.max(
        0,
        0.5 * knock(s - secondLands) + 0.75 * knock(s - OPENING.dropEnd),
      ),
    ),
    grow: grow * grow * grow,
    fade: progress(s, OPENING.homeStart, OPENING.homeEnd),
  };
}
