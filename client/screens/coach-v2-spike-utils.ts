/**
 * Pure helpers for the dev-only Coach v2 phone test screen
 * (`CoachV2SpikeScreen`). Throwaway spike code for the build plan's two open
 * questions: which list keeps a 5,000-message chat smooth (FlashList v2 or
 * LegendList), and whether the preview-to-full-view morph holds frame rate.
 *
 * The frame helpers run inside Reanimated worklets on the UI thread, so they
 * carry the "worklet" directive and stay free of closures.
 */

export type SpikeRowKind = "day" | "user" | "coach" | "receipt" | "card";

export interface SpikeRow {
  id: string;
  kind: SpikeRowKind;
  /** Days before today; 0 is today. */
  day: number;
  text: string;
  kcal?: number;
}

const USER_LINES = [
  "What should I have for lunch?",
  "Logged my oatmeal",
  "Can you make a smoothie with spinach and mango?",
  "How much protein did I get yesterday?",
  "Swap the rice for something lighter",
  "Add eggs to my grocery list",
  "Is this granola bar any good?",
  "Plan dinners for the week, kids hate mushrooms",
];

const COACH_LINES = [
  "Nice start. You have about 1,350 kcal left today and you are light on protein, so lean into the chicken tonight.",
  "Here is a quick one: blend the mango, a handful of spinach, half a banana and Greek yogurt. Thick, bright and about 290 kcal.",
  "Yesterday you hit 96 g of protein, close to your 110 g goal.",
  "Cauliflower rice keeps the texture and cuts about 180 kcal per cup.",
  "Done. Eggs are on your list under Dairy.",
  "That bar is mostly oats and honey. Fine as a snack, but it has 14 g of added sugar.",
];

const FOODS = [
  "Yogurt bowl",
  "Chicken wrap",
  "Salmon and greens",
  "Mango smoothie",
  "Turkey chili",
  "Avocado toast",
  "Pad thai",
  "Lentil soup",
];

/** Small fast seeded PRNG so every phone sees the same chat. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}

/**
 * A deterministic chat history of `count` rows, oldest first, ending today.
 * Each day opens with a divider and mixes user bubbles, Coach replies, sand
 * cards and one-line receipts, so row heights vary the way the real chat will.
 */
export function seedChatRows(count: number, seed = 42): SpikeRow[] {
  const rand = mulberry32(seed);
  const dayLengths: number[] = [];
  let total = 0;
  while (total < count) {
    const len = 12 + Math.floor(rand() * 29); // 12..40 rows a day
    dayLengths.push(len);
    total += len;
  }

  const rows: SpikeRow[] = [];
  dayLengths.forEach((len, chunk) => {
    const day = dayLengths.length - 1 - chunk;
    for (let i = 0; i < len && rows.length < count; i++) {
      const id = `r${rows.length}`;
      if (i === 0) {
        rows.push({ id, kind: "day", day, text: "" });
        continue;
      }
      const roll = rand();
      if (roll < 0.3) {
        rows.push({ id, kind: "user", day, text: pick(rand, USER_LINES) });
      } else if (roll < 0.6) {
        rows.push({ id, kind: "coach", day, text: pick(rand, COACH_LINES) });
      } else {
        const kind: SpikeRowKind = roll < 0.8 ? "card" : "receipt";
        rows.push({
          id,
          kind,
          day,
          text: pick(rand, FOODS),
          kcal: 120 + Math.floor(rand() * 780),
        });
      }
    }
  });
  return rows;
}

/** Snaps a typical frame time (ms) to 60, 90 or 120 Hz. */
export function snapRefreshRate(medianFrameMs: number): 60 | 90 | 120 {
  "worklet";
  if (!Number.isFinite(medianFrameMs) || medianFrameMs <= 0) return 60;
  const hz = 1000 / medianFrameMs;
  if (hz >= 105) return 120;
  if (hz >= 75) return 90;
  return 60;
}

export interface FrameStats {
  frames: number;
  totalMs: number;
  dropped: number;
  worstMs: number;
}

export const EMPTY_FRAME_STATS: FrameStats = {
  frames: 0,
  totalMs: 0,
  dropped: 0,
  worstMs: 0,
};

/** Adds one frame. A frame over 1.5x the budget counts as dropped. */
export function addFrame(
  stats: FrameStats,
  deltaMs: number,
  budgetMs: number,
): FrameStats {
  "worklet";
  return {
    frames: stats.frames + 1,
    totalMs: stats.totalMs + deltaMs,
    dropped: stats.dropped + (deltaMs > budgetMs * 1.5 ? 1 : 0),
    worstMs: Math.max(stats.worstMs, deltaMs),
  };
}

export type FrameVerdict = "smooth" | "ok" | "janky" | "no data";

export interface FrameSummary {
  fps: number;
  droppedPct: number;
  worstMs: number;
  verdict: FrameVerdict;
}

/**
 * Smooth: under 1% dropped and no hitch of 100 ms or more.
 * Janky: 5% or more dropped, or one freeze of 200 ms or more.
 */
export function summarizeFrames(stats: FrameStats): FrameSummary {
  if (stats.frames === 0 || stats.totalMs <= 0) {
    return { fps: 0, droppedPct: 0, worstMs: 0, verdict: "no data" };
  }
  const fps = Math.round(stats.frames / (stats.totalMs / 1000));
  const droppedPct = Math.round((stats.dropped / stats.frames) * 1000) / 10;
  const worstMs = Math.round(stats.worstMs);
  let verdict: FrameVerdict = "ok";
  if (droppedPct >= 5 || worstMs >= 200) verdict = "janky";
  else if (droppedPct < 1 && worstMs < 100) verdict = "smooth";
  return { fps, droppedPct, worstMs, verdict };
}

export interface MorphRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

/** Linear blend of two rects; t may overshoot 1 when a spring does. */
export function lerpRect(from: MorphRect, to: MorphRect, t: number): MorphRect {
  "worklet";
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    width: from.width + (to.width - from.width) * t,
    height: from.height + (to.height - from.height) * t,
    radius: from.radius + (to.radius - from.radius) * t,
  };
}
