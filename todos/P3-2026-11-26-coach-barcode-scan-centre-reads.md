---
title: "Coach barcode scanner: count only the code inside the viewfinder"
status: backlog
priority: low
created: 2026-11-26
updated: 2026-12-01
assignee:
labels: [deferred, camera]
github_issue:
---

# Coach barcode scanner: count only the code inside the viewfinder

## Summary

The paced Coach barcode scanner (`client/screens/CoachBarcodeScanScreen.tsx`)
locks when the same product code holds for `LOCK_THRESHOLD_FRAMES` frames.
It counts a read from anywhere in the camera frame, though the screen asks
the user to put the code in the 260×160 viewfinder. The mobile review of the
pacing change raised this as non-blocking.

## Background

- With two product barcodes in view (a shelf, a multipack), the decoder can
  report A, B, A, B on alternate frames. Each switch resets the hold to one
  frame, so the corners flap and the lock may never land.
- A code at the edge of the frame can lock while the viewfinder is empty.

`BarcodeResult` carries `bounds` (see `client/camera/components/CameraView.tsx`).

## Acceptance Criteria

- [ ] Only a code whose bounds centre falls inside the viewfinder counts, or
      the code nearest the centre wins when several are decoded.
- [ ] A test in `client/screens/__tests__/CoachBarcodeScanScreen.test.tsx`
      covers two alternating codes still locking on the centred one.

## Implementation Notes

- The hold count lives in `onBarcodeScanned` (`client/screens/CoachBarcodeScanScreen.tsx:169`). Put the "is it centred" maths in a pure helper (a `*-utils.ts` beside the screen) with its own Vitest cases: inside, outside, on the edge, two codes.
- `bounds` coordinates come from the camera frame, not the screen: check what units `CameraView.tsx` / `CameraView.ios.tsx` report on each platform before comparing them with the 260×160 viewfinder. If a platform reports no bounds, count the read as before (fail open to today's behaviour, never to "never locks").
- Review: mobile-reviewer.

## Scope Contract

- **Mechanisms to use:** the existing `BarcodeResult.bounds`; a pure helper.
- **Files in scope:** `client/screens/CoachBarcodeScanScreen.tsx`, a new `client/screens/CoachBarcodeScanScreen-utils.ts` (or an existing utils file beside it), `client/screens/__tests__/CoachBarcodeScanScreen.test.tsx`, a utils test under `client/screens/__tests__/`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- A wrong coordinate mapping makes the lock never land on one platform. The no-bounds fallback and a phone check before release cover it.

## Updates

### 2026-11-26

- Initial creation (mobile review of the pacing change, non-blocking).

### 2026-12-01

- Triage: rewritten to the template (Implementation Notes, Scope Contract, fixed `__tests__` paths).
