---
title: "Shutter looks armed but ignores taps while an earlier classification upload is still out"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, camera, client]
github_issue:
---

# Shutter looks armed but ignores taps while an earlier classification upload is still out

## Summary

Camera audit 2026-11-21 finding, deferred at triage by the owner. Source: `docs/audits/2026-11-21-camera.md` (local manifest).

## Background

`client/screens/ScanScreen.tsx` keeps `isCapturingRef` true for the whole `uploadPhotoForAnalysis(photoUri, "auto")` call in captureSmart (~:733-921 on 2026-12-01; the `uploadPhotoForAnalysis(photoUri, "auto")` call is at ~:847), which takes no AbortSignal. If the user leaves and returns (blur resets to HUNTING) while it is outstanding, the shutter shows armed but silently no-ops until the upload settles.

## Acceptance Criteria

- [x] Leaving Scan aborts (or detaches) the in-flight classification and releases the capture guard
- [x] Returning shows a shutter that works on the first tap
- [x] ScanScreen test covers leave-and-return mid-upload

## Implementation Notes

Pass an AbortSignal to `uploadPhotoForAnalysis` (it already accepts one) from a controller aborted on blur, and reset `isCapturingRef` on abort. Files: `client/screens/ScanScreen.tsx`, its test.

## Updates

### 2026-11-21

- Filed from the camera audit (deferred at triage)

### 2026-12-01

- Triage: still current after the Snap anything merge (no AbortSignal passed at ~:847). Line refs refreshed.

### 2026-12-02

- Implemented in client/screens/ScanScreen.tsx: blur and unmount call abandonCapture (abort the classification controller, bump a capture epoch, release isCapturingRef); an abandoned capture neither releases a newer capture guard nor dispatches a stale result.
- Criterion 3 evidence: `client/screens/__tests__/ScanScreen.test.tsx` "leaving Scan mid-classification releases the shutter".
