---
title: "Drop a scan capture that was abandoned before its upload started"
status: backlog
priority: low
created: 2026-12-02
updated: 2026-12-02
assignee:
labels: [deferred, camera, client]
github_issue:
blocked_until: 2026-12-09
blocked_reason: "Needs PR #2205 on main (captureEpochRef and abandonCapture do not exist before it). Re-check that #2205 merged before starting; if not, move the date."
---

# Drop a scan capture that was abandoned before its upload started

## Summary

Review suggestion on PR #2205 that was not applied there. Leaving the Scan screen abandons an in-flight capture only once its upload controller exists; a capture still in the photo or OCR step carries on and dispatches later.

## Background

PR #2205 (`todos/archive/P3-2026-11-21-scan-shutter-ignored-during-classification-upload.md`) added `abandonCapture` in `client/screens/ScanScreen.tsx`: on blur or unmount it aborts `classifyAbortRef`, bumps `captureEpochRef` and releases `isCapturingRef`. If the blur lands while `capturePhotoToFile` or the picked-intent OCR is still pending, `classifyAbortRef` is null, so nothing is aborted. That capture then creates a fresh, unaborted controller, dispatches `SMART_PHOTO_INITIATED` and later the upload result, on a screen the user already left. The window existed on main before #2205. The comment above `classifyAbortRef` in #2205 says an abandoned capture's tail never dispatches a stale result, which is wider than the code. Deferred because it is a different phase of the capture flow and was rated a suggestion. Blocked until #2205 merges: the refs it needs do not exist on main yet.

## Acceptance Criteria

- [ ] A capture whose epoch no longer matches `captureEpochRef` returns before dispatching `SMART_PHOTO_INITIATED`, and its temp photo is discarded
- [ ] A test blurs the screen while the photo capture (or picked-intent OCR) is pending and asserts no `SMART_PHOTO_INITIATED` and no upload
- [ ] The comment above `classifyAbortRef` matches what the code does

## Implementation Notes

In `captureSmart`, compare `captureEpochRef.current` with the capture's `epoch` after each await that precedes the upload (the photo capture and `resolveMenuLocalOCRText`), before `trackTempUri` / `dispatch({ type: "SMART_PHOTO_INITIATED" })` and before the picked-intent navigations. Discard the photo through the existing temp-URI cleanup instead of leaving it tracked. Do not edit `client/camera/`. Files: `client/screens/ScanScreen.tsx`, `client/screens/__tests__/ScanScreen.test.tsx`. Review: mobile-reviewer. No device is needed for the test, but the leave-and-return path has no on-device check.

## Updates

### 2026-12-02

- Filed from the `/todo` run (deferred finding of PR #2205)
