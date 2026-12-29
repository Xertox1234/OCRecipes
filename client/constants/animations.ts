import {
  WithSpringConfig,
  WithTimingConfig,
  Easing,
  FadeInDown,
  FadeInUp,
} from "react-native-reanimated";

/**
 * Shared animation configurations for consistent UI interactions.
 */

/** Spring configuration for press feedback animations */
export const pressSpringConfig: WithSpringConfig = {
  damping: 15,
  mass: 0.3,
  stiffness: 150,
  overshootClamping: true,
  energyThreshold: 0.001,
};

/** Timing configuration for expand animations */
export const expandTimingConfig: WithTimingConfig = {
  duration: 300,
  easing: Easing.out(Easing.cubic),
};

/** Timing configuration for collapse animations */
export const collapseTimingConfig: WithTimingConfig = {
  duration: 250,
  easing: Easing.in(Easing.cubic),
};

/** Timing configuration for content reveal after expand */
export const contentRevealTimingConfig: WithTimingConfig = {
  duration: 200,
  easing: Easing.out(Easing.cubic),
};

/** Spring configuration for toast entry animation */
export const toastSpringConfig: WithSpringConfig = {
  damping: 20,
  mass: 0.4,
  stiffness: 200,
};

/** Timing configuration for toast exit animation */
export const toastExitTimingConfig: WithTimingConfig = {
  duration: 200,
  easing: Easing.in(Easing.cubic),
};

/** Timing configuration for input focus transitions (border color, floating label) */
export const focusTimingConfig: WithTimingConfig = {
  duration: 160,
  easing: Easing.out(Easing.cubic),
};

/** Timing for a Chip's selected-state colour fade (background, border, text) */
export const chipSelectTimingConfig: WithTimingConfig = {
  duration: 180,
  easing: Easing.out(Easing.cubic),
};

/** Pixels threshold to trigger swipe action */
export const swipeActionThreshold = 80;

/** Milliseconds between mini-FAB stagger appearances */
export const speedDialStaggerDelay = 50;

/** Milliseconds between list rows as they slide in on screen open */
export const listStaggerStep = 50;

/**
 * Rows past this index slide in at the same delay as this one, so a long
 * list never leaves a row waiting (10 × 50ms = at most half a second).
 */
export const listStaggerMaxIndex = 10;

/** Milliseconds each list row takes to slide in */
export const listEntranceDuration = 300;

/**
 * `entering` for row `index` of a list: rows slide in one after another,
 * capped at `listStaggerMaxIndex`. None under reduced motion — the row
 * simply appears.
 */
export function listEntrance(index: number, reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeInDown.delay(
    Math.min(index, listStaggerMaxIndex) * listStaggerStep,
  ).duration(listEntranceDuration);
}

/** Pixels threshold to trigger date strip week change */
export const dateStripSwipeThreshold = 50;

/** Spring configuration for the date strip settling back after a swipe */
export const dateStripSnapBackSpringConfig: WithSpringConfig = {
  damping: 20,
  mass: 1,
  stiffness: 200,
};

/** Spring parameters for banner entrances (toast, offline banner), applied
 *  through a layout-animation builder's `.damping()` / `.stiffness()` /
 *  `.mass()`. */
export const bannerEntrySpring = {
  damping: 20,
  mass: 1,
  stiffness: 200,
} as const;

/** Spring parameters for the speed-dial mini-FAB entrances (builder API). */
export const speedDialEntrySpring = {
  damping: 16,
  mass: 1,
  stiffness: 180,
} as const;

/** Spring for the step pill's check overshooting and settling back (damping
 *  ratio 0.57, ~11% overshoot, visibly settled by ~530ms). `energyThreshold`
 *  fires the return-to-1 callback at the visible settle, not seconds later. */
export const stepCheckSpringConfig: WithSpringConfig = {
  damping: 18,
  mass: 1,
  stiffness: 250,
  energyThreshold: 0.001,
};

/** Spring for the scan reticle corners settling after the lock snap (same
 *  ratio and speed as the step check) */
export const reticleSettleSpringConfig: WithSpringConfig = {
  damping: 18,
  mass: 1,
  stiffness: 250,
};

/** The scan frame closing on a held barcode and following it: settles in
 *  about 300 ms with no overshoot, so it lands before the barcode locks. */
export const reticleHugSpringConfig: WithSpringConfig = {
  damping: 32,
  mass: 1,
  stiffness: 260,
};

/** A message you just sent settling into place: a short fade with a small
 *  rise on a strong ease-out — present, not a swoop across the screen. */
export const chatSentEntrance = {
  duration: 250,
  /** Starting offset below the resting position, in points. */
  rise: 6,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
} as const;

/** Milliseconds for a Coach reply's text to fade in beside its avatar dot.
 *  Only the text fades: the dot stays where the thinking dot was, so the
 *  reply takes over in place rather than arriving from off-screen. */
export const chatReplyTextFadeMs = 200;

/** Milliseconds for the chat's "jump to latest" button to fade in or out
 *  as the user scrolls away from, or back to, the newest message. */
export const jumpToLatestFadeMs = 200;

/** A finished Coach reply's cards and quick-reply chips arriving under its
 *  text: each fades in with a small rise, one beat after the one before,
 *  so they read as following the reply rather than landing as one slab.
 *  Same rise and ease as `chatSentEntrance`, a little quicker. */
export const chatBlockEntrance = {
  duration: 200,
  /** Starting offset below the resting position, in points. */
  rise: 6,
  /** Milliseconds between one item starting and the next. */
  staggerMs: 45,
  easing: chatSentEntrance.easing,
} as const;

/** `entering` for one Coach card or chip, `delayMs` into the sequence
 *  (see `client/components/coach/blocks/index.tsx`). Callers gate
 *  it on reduced motion, where the item simply appears. */
export function chatBlockRiseEntrance(delayMs: number) {
  return FadeInUp.duration(chatBlockEntrance.duration)
    .delay(delayMs)
    .easing(chatBlockEntrance.easing)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: chatBlockEntrance.rise }],
    });
}

/** What the Coach's line opens into: the outline of the card to come
 *  (roadmap C4; `client/components/coach/OneLine.tsx`). base: the padding and
 *  the line itself. words: at the phone's normal text size. picture: what
 *  stands beside the words. A row is exact; the others are near each size's
 *  cards as seen on the iOS simulator (2026-12-29: chart 152, goals 183, the
 *  day's progress 206, the week's panel 246). */
export const pendingCardOutline = {
  row: { base: 26, words: 44, picture: 0 },
  pictureRow: { base: 26, words: 44, picture: 60 },
  ringRow: { base: 26, words: 44, picture: 52 },
  medium: { base: 26, words: 124, picture: 0 },
  tall: { base: 26, words: 184, picture: 0 },
} as const;

/** The one line of a Coach exchange (`client/components/coach/OneLine.tsx`,
 *  `CardLanding.tsx`). restMs: the first words have surely pushed it down by
 *  then. color*: its own colour until it is seen to open, then the card's
 *  outline. landMs: the card fading in over that outline. */
export const oneLineMotion = {
  restMs: 500,
  colorDelayMs: 350,
  colorMs: 700,
  landMs: 200,
} as const;

/** How a streamed Coach reply is revealed (see
 *  `client/components/coach/stream-reveal-utils.ts`): whole words at a calm
 *  base speed — about 10–12 words a second, a conversational pace rather
 *  than a pasted block — speeding up in proportion to a large backlog so a
 *  long reply never trails far behind the network. The single place to tune
 *  how fast the Coach "talks". */
export const coachRevealPacing = {
  baseCharsPerSec: 60,
  catchUpMs: 1500,
  tailFlushMs: 120,
} as const;

/** How long each of Coach's steps ("Looking up beef burger…") stays on its
 *  line (`client/components/coach/step-pacing-utils.ts`). Owner rule: never
 *  skip a step, never let one flash past unread. */
export const coachStepPacing = {
  minStepMs: 1000,
} as const;

/** Spring parameters for the chat send button popping in as typing starts
 *  (builder API). */
export const sendButtonEntrySpring = {
  damping: 14,
  mass: 1,
  stiffness: 260,
} as const;

/** Milliseconds for a used quick-reply row to fade out */
export const quickRepliesExitDuration = 180;

/** Timing for one half of a typing-dot pulse (fade up, or fade back down) */
export const typingDotPulseTimingConfig: WithTimingConfig = {
  duration: 400,
  easing: Easing.inOut(Easing.ease),
};

/** Milliseconds between successive typing dots starting their pulse */
export const typingDotStaggerDelay = 150;

/** Spring configuration for success pop animations (favourite, confirm) —
 *  allows overshoot for a snappy bounce feel */
export const successPopConfig: WithSpringConfig = {
  damping: 12,
  mass: 0.3,
  stiffness: 200,
  overshootClamping: false,
};

/** The "?" help sheet sliding up and dropping away: critically damped, so no
 *  bounce (apple duration=0.45 bounce=0 via crafting-ui springs.mjs). */
export const helpSheetSpringConfig: WithSpringConfig = {
  damping: 27.93,
  mass: 1,
  stiffness: 195,
  overshootClamping: true,
};

/** Tips carousel page swipe: the page settles from the finger's release
 *  velocity, critically damped (apple duration=0.5 bounce=0 via springs.mjs).
 *  Calm: it is a welcome screen seen once. */
export const tipsPageSpringConfig: WithSpringConfig = {
  damping: 25.13,
  mass: 1,
  stiffness: 157.9,
};

/** A Coach write card's tick drawing itself once the card has folded to its
 *  receipt. It starts late so the eye follows the fold first, then the tick. */
export const savedTickDrawDelayMs = 140;
export const savedTickDrawTimingConfig: WithTimingConfig = {
  duration: 260,
  easing: Easing.out(Easing.cubic),
};

/** The one success-colour flash on a write card's edge at Save: up fast,
 *  away slowly. Colour only, so it never overshoots. */
export const savedFlashInTimingConfig: WithTimingConfig = {
  duration: 120,
  easing: Easing.out(Easing.cubic),
};
export const savedFlashOutTimingConfig: WithTimingConfig = {
  duration: 480,
  easing: Easing.in(Easing.cubic),
};

/** Tips carousel pages crossfading under reduced motion */
export const tipsPageFadeTimingConfig: WithTimingConfig = {
  duration: 200,
};
