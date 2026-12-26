/**
 * The drawings the line can make. Each is one stroke in a 100 by 58 box, and
 * each is turned into the same number of points, so any drawing can become
 * any other. A new one must be a single stroke, readable at 40 by 25.
 */
export const LINE_SHAPES = {
  flat: "M4 30H96",
  jar: "M40 15V7H60V15H40C33 18 32 21 32 26V46C32 51 34 53 38 53H62C66 53 68 51 68 46V26C68 21 67 18 60 15",
  basket: "M34 24L50 5L66 24H88L79 52H21L12 24H66",
  pan: "M2 24H36C36 40 42 47 54 47H72C84 47 90 40 90 24H36",
  bowl: "M52 3C43 8 61 12 52 19C49 22 50 25 52 27H86C86 43 71 52 50 52C29 52 14 43 14 27H52",
  receipt: "M58 19H41H32V5H68V52L62 46L56 52L50 46L44 52L38 46L32 52V30H54",
  arrow: "M14 30H84L62 8L84 30L62 52",
  tick: "M28 31L44 47L74 13",
} as const;

export type LineShape = keyof typeof LINE_SHAPES;

export const LINE_BOX = { width: 100, height: 58 } as const;
export const LINE_POINTS = 96;

/** How long a point takes to travel, and how far behind its neighbour. */
const TRAVEL_MS = 200;
const STAGGER_MS = 2.8;
/** From the first point leaving to the last one arriving. */
export const LINE_CHANGE_MS = Math.ceil(
  TRAVEL_MS + STAGGER_MS * (LINE_POINTS - 1),
);

/** How much of the line the running piece covers. */
const PIECE = 0.26;
const CURVE_STEPS = 24;

/** Evenly spaced points along a stroke: x0, y0, x1, y1… */
export function samplePath(d: string): number[] {
  // First the stroke as short straight lines.
  const line: [number, number][] = [];
  let x = 0;
  let y = 0;
  const go = (nx: number, ny: number) => {
    x = nx;
    y = ny;
    line.push([x, y]);
  };
  for (const [, command, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    switch (command) {
      case "M":
      case "L":
        for (let i = 0; i < n.length; i += 2) go(n[i], n[i + 1]);
        break;
      case "H":
        for (const nx of n) go(nx, y);
        break;
      case "V":
        for (const ny of n) go(x, ny);
        break;
      case "C":
        for (let i = 0; i < n.length; i += 6) {
          const [x0, y0] = [x, y];
          const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
          for (let s = 1; s <= CURVE_STEPS; s++) {
            const t = s / CURVE_STEPS;
            const u = 1 - t;
            const a = u * u * u;
            const b = 3 * u * u * t;
            const c = 3 * u * t * t;
            const e = t * t * t;
            go(
              a * x0 + b * x1 + c * x2 + e * x3,
              a * y0 + b * y1 + c * y2 + e * y3,
            );
          }
        }
        break;
      default:
        throw new Error(`samplePath can't read "${command}"`);
    }
  }

  // Then walk along them, putting down a point at every equal distance.
  const lengths = line
    .slice(1)
    .map(([bx, by], i) => Math.hypot(bx - line[i][0], by - line[i][1]));
  const gap = lengths.reduce((sum, l) => sum + l, 0) / (LINE_POINTS - 1);
  const points: number[] = [];
  let part = 0;
  let before = 0;
  for (let i = 0; i < LINE_POINTS - 1; i++) {
    const at = i * gap;
    while (part < lengths.length - 1 && before + lengths[part] < at) {
      before += lengths[part];
      part++;
    }
    const t = lengths[part] > 0 ? (at - before) / lengths[part] : 0;
    const [ax, ay] = line[part];
    const [bx, by] = line[part + 1];
    points.push(ax + (bx - ax) * t, ay + (by - ay) * t);
  }
  points.push(...line[line.length - 1]);
  return points;
}

const sampled = new Map<LineShape, number[]>();

/** A drawing's points, worked out once. */
export function shapePoints(shape: LineShape): number[] {
  let points = sampled.get(shape);
  if (!points) {
    points = samplePath(LINE_SHAPES[shape]);
    sampled.set(shape, points);
  }
  return points;
}

/**
 * How far point `index` has travelled to its new place, 0 to 1, `ms` after
 * the change began. Each leaves just after the one before, so the line whips
 * across instead of melting.
 */
export function shapeWeight(ms: number, index: number): number {
  "worklet";
  const t = Math.min(1, Math.max(0, (ms - STAGGER_MS * index) / TRAVEL_MS));
  return t * t * (3 - 2 * t);
}

/** The points part of the way from one drawing to the next. */
export function pointsBetween(
  from: number[],
  to: number[],
  ms: number,
): number[] {
  "worklet";
  return to.map((end, i) => {
    const start = from[i];
    return start + (end - start) * shapeWeight(ms, i >> 1);
  });
}

function round(n: number): number {
  "worklet";
  return Math.round(n * 100) / 100;
}

/** A path through all of the points. */
export function lineThrough(points: number[]): string {
  "worklet";
  let d = `M${round(points[0])} ${round(points[1])}`;
  for (let i = 2; i < points.length; i += 2) {
    d += `L${round(points[i])} ${round(points[i + 1])}`;
  }
  return d;
}

/** The part of the line from `start` to `end`, both counted in points. */
function stretch(points: number[], start: number, end: number): string {
  "worklet";
  const at = (p: number) => {
    const i = Math.min(Math.floor(p), LINE_POINTS - 2);
    const t = p - i;
    const x = points[i * 2] + (points[i * 2 + 2] - points[i * 2]) * t;
    const y = points[i * 2 + 1] + (points[i * 2 + 3] - points[i * 2 + 1]) * t;
    return `${round(x)} ${round(y)}`;
  };
  let d = `M${at(start)}`;
  for (let i = Math.floor(start) + 1; i < end; i++) d += `L${at(i)}`;
  return `${d}L${at(end)}`;
}

/**
 * The piece that runs along the line while something is working. `lap` is
 * where its back end is, 0 to 1; past the end it comes on again at the start.
 */
export function pieceOf(points: number[], lap: number): string {
  "worklet";
  const last = LINE_POINTS - 1;
  const start = lap * last;
  const end = start + PIECE * last;
  if (end <= last) return stretch(points, start, end);
  return stretch(points, start, last) + stretch(points, 0, end - last);
}
