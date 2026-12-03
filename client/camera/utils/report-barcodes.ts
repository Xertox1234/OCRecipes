import type { BarcodeResult } from "../types";

interface BarcodeCallbacks {
  onBarcodeScanned?: (result: BarcodeResult) => void;
  onBarcodesScanned?: (results: BarcodeResult[]) => void;
}

/**
 * Reports the codes one frame decoded to the wrapper's caller. Shared by both
 * CameraView wrappers so the two platforms cannot drift.
 *
 * `onBarcodeScanned` keeps its long-standing contract: the first code only.
 * `onBarcodesScanned` gets every code in decoder order, for a caller that
 * chooses among them. An empty list reports nothing.
 */
export function reportBarcodes(
  results: BarcodeResult[],
  { onBarcodeScanned, onBarcodesScanned }: BarcodeCallbacks,
): void {
  if (results.length === 0) return;
  onBarcodesScanned?.(results);
  onBarcodeScanned?.(results[0]);
}
