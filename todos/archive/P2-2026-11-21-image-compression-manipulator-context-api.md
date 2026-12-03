---
title: "Move compressImage off the deprecated manipulateAsync"
status: done
priority: medium
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, camera, client, dependencies]
github_issue:
---

# Move compressImage off the deprecated manipulateAsync

## Summary

Camera audit 2026-11-21 finding, deferred at triage by the owner. Source: `docs/audits/2026-11-21-camera.md` (local manifest).

## Background

`client/lib/image-compression.ts:3, 75` uses `manipulateAsync`, which the Expo ImageManipulator docs mark deprecated in favour of the contextual API (`ImageManipulator.manipulate(uri).resize(...).renderAsync()` then `saveAsync({ compress, format })`). Works today; will break when Expo removes it.

## Acceptance Criteria

- [x] compressImage uses the contextual API with the same resize/quality/target-size behaviour
- [x] image-compression tests and the upload hooks' tests stay green
- [ ] Both platforms checked on device (resize + JPEG output)

## Implementation Notes

Keep the adaptive second pass and first-pass cleanup. Files: `client/lib/image-compression.ts`, `client/lib/__tests__/image-compression*.test.ts`.

## Updates

### 2026-11-21

- Filed from the camera audit (deferred at triage)

### 2026-12-01

- Owner triage: the code can be automated, but the PR must wait for the owner's phone check before it merges. Priority raised to medium so the auto-merge guard holds the PR (it holds every non-low PR). The executor marks the phone criterion `needs a person`.

### 2026-12-02

- Criterion 3 not met: needs a person: resize + JPEG output must be checked on the owner's phone (iOS and Android) before merge.
- Criterion 1 evidence: client/lib/image-compression.ts renderAndSave; client/lib/**tests**/image-compression.test.ts
