/**
 * Where a barcode is on screen, and whether it is in the viewfinder.
 *
 * Every rect here is in view points (the camera preview fills the screen).
 * The decoders report other spaces: iOS a normalised sensor box, Android the
 * pixels of the analysed image. The CameraView wrappers convert those once
 * and set `BarcodeResult.viewBounds`.
 */
import type { CameraOrientation } from "react-native-vision-camera";
import type { BarcodeResult } from "../types";

export const BARCODE_RETICLE = { width: 260, height: 160 } as const;

export interface ViewSize {
  width: number;
  height: number;
}

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A box as ML Kit reports it, in pixels of the upright analysed image. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far a code may poke past the frame before it stops counting as in it. */
const ENTER_MARGIN = 12;
/** The same for the code already held, so a small wobble keeps the hold. */
const STAY_MARGIN = 32;
/** Air between the code and the frame that hugs it. */
const HUG_PADDING = 12;
/** iOS can report a 1D code as a thin strip: never hug tighter than this. */
const MIN_HUG = 72;

/** The viewfinder at rest: centred in the view. */
export function getRestFrameRect(view: ViewSize): ViewRect {
  const { width, height } = BARCODE_RETICLE;
  return {
    x: (view.width - width) / 2,
    y: (view.height - height) / 2,
    width,
    height,
  };
}

/**
 * Whether bounds name a place on screen. One zero side still does: iOS can
 * report a 1D code as a line.
 */
export function isPlaced(bounds: ViewRect): boolean {
  return bounds.width > 0 || bounds.height > 0;
}

/** The smallest rect holding two opposite corners, in any order. */
export function rectFromCorners(
  a: { x: number; y: number },
  b: { x: number; y: number },
): ViewRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/**
 * Android: an ML Kit box to view points.
 *
 * `buffer` is the analysed stream's size in sensor (un-rotated) pixels. ML
 * Kit's box is in that image turned upright for how the PHONE is held
 * (`orientation`), while the app and its preview stay portrait, so the tilt
 * is undone first. The preview then covers the view, centred. The preview is
 * 4:3 (CameraX's default), and a 16:9 buffer is its middle: both show the full
 * long side, so on a screen wider than 9:16 the preview's width sets the scale.
 */
export function frameBoxToViewRect(
  box: PixelBox,
  buffer: ViewSize | undefined,
  orientation: CameraOrientation,
  view: ViewSize,
): ViewRect | undefined {
  if (!buffer || !(buffer.width > 0) || !(buffer.height > 0)) return undefined;
  if (!(view.width > 0) || !(view.height > 0)) return undefined;
  if (!(box.right > box.left) || !(box.bottom > box.top)) return undefined;

  // The buffer as the portrait preview shows it.
  const w = Math.min(buffer.width, buffer.height);
  const h = Math.max(buffer.width, buffer.height);

  const toPortrait = (u: number, v: number) => {
    switch (orientation) {
      case "up":
        return { x: u, y: v };
      case "down":
        return { x: w - u, y: h - v };
      // Top of the phone points left: along the image is down the screen.
      case "right":
        return { x: w - v, y: u };
      // Top of the phone points right: along the image is up the screen.
      case "left":
        return { x: v, y: h - u };
    }
  };

  const previewWidth = Math.max(w, (h * 3) / 4);
  const scale = Math.max(view.width / previewWidth, view.height / h);
  const toView = (p: { x: number; y: number }) => ({
    x: p.x * scale + (view.width - w * scale) / 2,
    y: p.y * scale + (view.height - h * scale) / 2,
  });
  return rectFromCorners(
    toView(toPortrait(box.left, box.top)),
    toView(toPortrait(box.right, box.bottom)),
  );
}

export type BarcodeFraming = "inside" | "outside" | "too-big";

/** Whether a code this size could sit inside the frame. */
function fitsFrame(code: ViewRect, frame: ViewRect, margin: number): boolean {
  return (
    code.width <= frame.width + 2 * margin &&
    code.height <= frame.height + 2 * margin
  );
}

function isWithin(code: ViewRect, frame: ViewRect, margin: number): boolean {
  return (
    code.x >= frame.x - margin &&
    code.y >= frame.y - margin &&
    code.x + code.width <= frame.x + frame.width + margin &&
    code.y + code.height <= frame.y + frame.height + margin
  );
}

/** The frame turned on its side about its middle. */
function turnFrame(frame: ViewRect): ViewRect {
  return {
    x: frame.x + (frame.width - frame.height) / 2,
    y: frame.y + (frame.height - frame.width) / 2,
    width: frame.height,
    height: frame.width,
  };
}

/**
 * Whether a code is in the frame. `held` is the code being held already.
 *
 * The frame is wide, as most barcodes are. A sideways code (taller than wide)
 * may also fill the frame turned on its side, as long as its middle is in the
 * frame the user sees; the frame then turns as it closes on the code.
 */
export function getBarcodeFraming(
  code: ViewRect,
  frame: ViewRect,
  held = false,
): BarcodeFraming {
  const margin = held ? STAY_MARGIN : ENTER_MARGIN;
  if (isWithin(code, frame, margin)) return "inside";
  if (code.height <= code.width) {
    return fitsFrame(code, frame, margin) ? "outside" : "too-big";
  }
  const turned = turnFrame(frame);
  if (!fitsFrame(code, turned, margin)) return "too-big";
  const midY = code.y + code.height / 2;
  const slack = held ? STAY_MARGIN : 0;
  const centred =
    midY >= frame.y - slack && midY <= frame.y + frame.height + slack;
  return centred && isWithin(code, turned, margin) ? "inside" : "outside";
}

/** The frame closed around a code: its centre and size. */
export function getHugTarget(code: ViewRect) {
  return {
    cx: code.x + code.width / 2,
    cy: code.y + code.height / 2,
    width: Math.max(code.width + 2 * HUG_PADDING, MIN_HUG),
    height: Math.max(code.height + 2 * HUG_PADDING, MIN_HUG),
  };
}

export interface BarcodeSighting {
  read: BarcodeResult;
  /** "unplaced": decoded, but its place on screen is not known. */
  framing: BarcodeFraming | "unplaced";
}

const RANK: Record<BarcodeSighting["framing"], number> = {
  inside: 0,
  outside: 1,
  "too-big": 1,
  unplaced: 2,
};

/**
 * The one code to act on among those a camera frame decoded: a framed code
 * before any other, the code already held before a new one, then the one
 * nearest the middle of the frame. Null when nothing was read. A box with no
 * size is no place, so the read comes back without it.
 */
export function pickBarcodeSighting(
  reads: BarcodeResult[],
  frame: ViewRect,
  heldCode: string | null,
): BarcodeSighting | null {
  const mid = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  let best: (BarcodeSighting & { score: number }) | null = null;
  for (const raw of reads) {
    if (!raw.data) continue;
    const at =
      raw.viewBounds && isPlaced(raw.viewBounds) ? raw.viewBounds : undefined;
    const read = at ? raw : { ...raw, viewBounds: undefined };
    const held = read.data === heldCode;
    const framing = at ? getBarcodeFraming(at, frame, held) : "unplaced";
    const score = held
      ? -1
      : at
        ? Math.hypot(at.x + at.width / 2 - mid.x, at.y + at.height / 2 - mid.y)
        : Infinity;
    if (
      !best ||
      RANK[framing] < RANK[best.framing] ||
      (RANK[framing] === RANK[best.framing] && score < best.score)
    ) {
      best = { read, framing, score };
    }
  }
  return best && { read: best.read, framing: best.framing };
}
