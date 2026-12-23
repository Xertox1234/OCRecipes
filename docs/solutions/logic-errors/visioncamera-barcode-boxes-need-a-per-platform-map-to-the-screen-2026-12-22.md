---
title: "VisionCamera barcode boxes are not screen positions — iOS gives a normalised sensor box, Android gives pixels turned upright for how the phone is held, so any position gate needs a per-platform map"
track: bug
category: logic-errors
tags: [react-native, camera, barcode, vision-camera, scanning]
module: camera
applies_to: ["client/camera/**/*.ts", "client/camera/**/*.tsx", "client/screens/ScanScreen.tsx"]
symptoms: ["The scanner locks a barcode anywhere on screen", "The scan frame moves, but not onto the barcode", "A position check works on iOS and does nothing on Android"]
created: 2026-12-22
severity: medium
---

# VisionCamera barcode boxes are not screen positions

## Problem

`ScanScreen` locked any barcode after a few matching frames, wherever it was, before the user had lined it up. A position check could not simply read `BarcodeResult.bounds`: that box is in a different space on each platform, and neither is the screen's.

## Root Cause

- **iOS** (`useObjectOutput`): a 0-1 box in un-rotated sensor space. A 1D code can come back as a thin line, so one side may be zero.
- **Android** (ML Kit): pixels of the analysed image, turned upright for how the **phone** is held (`output.outputOrientation`), although the app is portrait-locked.
- **Android preview**: it covers the view at 4:3 (CameraX's default, read from source, not measured), while the scanner's buffer is 16:9. Both show the full long side. Scaling by the buffer's own shape is right on tall phones and wrong on views wider than 9:16.

## Solution

The `CameraView` wrappers convert once and set `viewBounds`, in view points; `ScanScreen` reads only that. The Coach's scanner (`CoachBarcodeScanScreen-utils.ts`) still gates on the raw `bounds`: it checks the iOS 0-1 box and lets Android's pixel boxes through.

- iOS: `camera.convertCameraPointToViewPoint` on two opposite corners. It throws until the preview is ready: treat that as "no place known", never as "in the frame".
- Android: `frameBoxToViewRect` undoes the tilt, then applies the centred cover.
- "Has a place" means `width > 0 || height > 0` (`isPlaced`), not `width > 0`.
- Time held with no known place must not count toward the framed hold, or the code locks on its first placed read.

## Prevention

- Time a hold in milliseconds, not frames: frame rate differs per phone.
- Give a code with no place a longer hold, not an endless one, and report it with `logger.error`: `logger.warn` is silent in release builds.
- Unit tests only restate the native spaces. Check placement on a real iPhone and Android phone; the simulator has no camera.

## Related Files

- `client/camera/utils/barcode-framing.ts`
- `client/camera/components/CameraView.ios.tsx`
- `client/camera/components/CameraView.tsx`
- `client/screens/ScanScreen.tsx`

## See Also

- [visioncamera-v5-output-identity-and-callback-staleness](visioncamera-v5-output-identity-and-callback-staleness-2026-07-17.md)
- [js-rendered-feedback-not-evidence-native-call-succeeded](../conventions/js-rendered-feedback-not-evidence-native-call-succeeded-2026-07-25.md)
