import type { BarcodeResult } from "@/camera";
import { BARCODE_RETICLE } from "@/camera/components/ScanReticle-utils";

export interface ViewSize {
  width: number;
  height: number;
}

/**
 * Whether a decoded code is close enough to the middle of the camera frame to
 * count towards the lock, so a code at the edge (a shelf, a multipack) cannot
 * lock while the viewfinder is empty.
 *
 * Only a normalised (0..1) box is read, which is what iOS reports
 * (`ScannedObject.boundingBox`, camera space). Android reports frame pixels
 * with no frame size, and a missing box arrives as all zeros: neither can be
 * placed on screen, so those reads count, as before. So does any read made
 * before the view has a size. Failing open can only make the lock easier.
 *
 * The box centre is compared with the frame centre, which maps to the screen
 * centre under rotation, mirroring and the preview's centred cover crop. The
 * tolerance is the viewfinder's half-size over the view size: with a cover
 * crop never tighter than the viewfinder itself. The axis order of the iOS
 * box is not proven, so a centre that fits in either order counts.
 */
export function readCountsInViewfinder(
  bounds: BarcodeResult["bounds"],
  view: ViewSize,
): boolean {
  if (!bounds || view.width <= 0 || view.height <= 0) return true;
  const { x, y, width, height } = bounds;
  if (!(width > 0) || !(height > 0) || width > 1 || height > 1) return true;
  const dx = Math.abs(x + width / 2 - 0.5);
  const dy = Math.abs(y + height / 2 - 0.5);
  const halfW = BARCODE_RETICLE.width / 2;
  const halfH = BARCODE_RETICLE.height / 2;
  const upright = dx <= halfW / view.width && dy <= halfH / view.height;
  const swapped = dx <= halfH / view.height && dy <= halfW / view.width;
  return upright || swapped;
}

/**
 * Of the codes one frame decoded, the one to count: among those inside the
 * viewfinder, the one whose box centre is nearest the frame centre, so the
 * order the decoder lists them in does not matter. A code whose box cannot
 * be placed (Android pixels, no box) ranks after every placed one and keeps
 * its listed order, which is how those reads counted before.
 */
export function pickViewfinderRead(
  reads: BarcodeResult[],
  view: ViewSize,
): BarcodeResult | undefined {
  let best: BarcodeResult | undefined;
  let bestDistance = Infinity;
  for (const read of reads) {
    if (!readCountsInViewfinder(read.bounds, view)) continue;
    const distance = centreDistance(read.bounds);
    if (!best || distance < bestDistance) {
      best = read;
      bestDistance = distance;
    }
  }
  return best;
}

function centreDistance(bounds: BarcodeResult["bounds"]): number {
  if (!bounds) return Infinity;
  const { x, y, width, height } = bounds;
  if (!(width > 0) || !(height > 0) || width > 1 || height > 1) {
    return Infinity;
  }
  return Math.hypot(x + width / 2 - 0.5, y + height / 2 - 0.5);
}
