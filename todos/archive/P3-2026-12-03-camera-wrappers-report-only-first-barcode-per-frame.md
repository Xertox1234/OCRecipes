---
title: "Camera wrappers report only the first barcode in each frame"
status: done
priority: low
created: 2026-12-03
updated: 2026-12-03
assignee:
labels: [deferred, camera]
github_issue:
---

# Camera wrappers report only the first barcode in each frame

## Summary

Both `CameraView` wrappers call `onBarcodeScanned` for the first decodable
code in a frame and drop the rest. The Coach barcode scanner now ignores a
read whose centre is outside the viewfinder (#2213), so on iOS a frame that
holds an off-centre code listed first and the wanted code second never
reports the wanted one.

## Background

Deferred from `todos/archive/P3-2026-11-26-coach-barcode-scan-centre-reads.md`:
its Scope Contract covered the screen and one helper, not the camera
wrappers, so "the code nearest the centre wins" could not be built.

- `client/camera/components/CameraView.ios.tsx` (about :118-124) and
  `client/camera/components/CameraView.tsx` (about :106-113) loop over the
  decoded codes and report the first one that maps to a result.
- With #2213, if an off-centre code stays first in the list for longer than
  `LOST_MS`, the Coach scanner does not lock until that code leaves the
  frame. Before #2213 it locked on the wrong code instead.
- Android is not affected today: #2213 counts every Android read, because
  ML Kit reports the box in frame pixels and no frame size reaches JS.
- `client/camera/components/CameraView.tsx:62`: the `boundingBox ? … :
undefined` ternary never takes the `undefined` side on Android
  (`HybridBarcode.kt` returns an all-zero rect for a missing box).

Not seen on a phone: the order vision-camera lists several codes in is
unknown, so how often this happens is unknown.

## Acceptance Criteria

- [x] With several codes in one frame, the Coach barcode scanner can lock on
      the one inside the viewfinder whatever order the decoder lists them in.
- [x] Other `onBarcodeScanned` callers (the main scan screen) behave as
      before, or the change in what they receive is stated and tested.
- [x] Tests cover a frame with an off-centre code listed first.
- [ ] A phone check on iOS with two barcodes in view is recorded in the PR
      (CI cannot exercise the camera).

## Implementation Notes

- Options: pick the code nearest the frame centre in the wrapper before
  calling `onBarcodeScanned`; or add a batch callback that hands every code
  in the frame to the screen and let `readCountsInViewfinder`
  (`client/screens/CoachBarcodeScanScreen-utils.ts`) choose.
- Check every caller of `onBarcodeScanned` first (LSP references), since the
  wrapper is shared with the main scan screen.
- If Android should get the centre filter too, the frame size has to reach
  JS; decide that here or leave Android counting every read.
- Files: the two `CameraView` wrappers, `client/camera` types,
  `client/screens/CoachBarcodeScanScreen.tsx` and its utils, their tests.
- Review: mobile-reviewer.

## Updates

### 2026-12-03

- Filed from the executor's deferred warning on #2213.
- Added optional `onBarcodesScanned(results)` to `CameraViewProps`, called by both wrappers (via `reportBarcodes`) with every mapped code in decoder order. `onBarcodeScanned` still gets only the first, so ScanScreen and BatchScanScreen receive what they did before (their tests pass unchanged). The Coach screen now uses the batch callback with `pickViewfinderRead` (product codes only, inside the viewfinder, nearest the frame centre).
- Android: the vision-camera barcode-scanner callback is `(barcodes: Barcode[]) => void` and the box is "relative to the input Frame" with no frame size passed, so Android still counts every read (unplaceable boxes keep listed order).
- Criterion 1 evidence: `client/screens/__tests__/CoachBarcodeScanScreen.test.tsx` "locks on the centred code when an edge code is listed first in every frame".
- Criterion 2 evidence: `client/camera/components/__tests__/CameraView.ios.test.tsx` and `CameraView.test.tsx` (first-only for `onBarcodeScanned`).
- Criterion 4 not met: needs a person: an iOS phone check with two barcodes in view; CI and the executor cannot run a phone camera.
