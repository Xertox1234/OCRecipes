---
title: "The SESSION_COMPLETE effect can cancel its own navigation when one of its deps changes"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, camera, client]
github_issue:
---

# The SESSION_COMPLETE effect can cancel its own navigation when one of its deps changes

## Summary

Camera audit 2026-11-21 finding, deferred at triage by the owner. Source: `docs/audits/2026-11-21-camera.md` (local manifest).

## Background

In `client/screens/ScanScreen.tsx` (SESSION_COMPLETE effect, ~:418 on 2026-12-01; it moved after Snap anything #2097) a rerun's cleanup clears the 700 ms navigate timer and aborts the controller, then the rerun hits `if (sessionNavigatedRef.current) return;` and never restarts either. Today only a runtime reduced-motion toggle inside that 700 ms window triggers it (`refreshScanCount`, `navigation`, `haptics` are stable), leaving the user on SESSION_COMPLETE; in returnAfterLog mode the confirm card stays loading.

## Acceptance Criteria

- [x] A dependency change during the 700 ms window still navigates exactly once
- [x] A ScanScreen test toggles reduced motion mid-window and asserts the navigate
- [x] Existing SESSION_COMPLETE tests stay green

## Implementation Notes

Keep the timer and AbortController in refs owned outside this effect's deps, or split the one-shot navigate into an effect keyed only on the SESSION_COMPLETE transition. Files: `client/screens/ScanScreen.tsx`, `client/screens/__tests__/ScanScreen.test.tsx`.

## Updates

### 2026-11-21

- Filed from the camera audit (deferred at triage)

### 2026-12-01

- Triage: still current after the guided-scan / Snap anything merges (the `sessionNavigatedRef` early return is at ~:424). Line ref refreshed.

### 2026-12-02

- Fixed in `client/screens/ScanScreen.tsx`: timer and AbortController live in refs, torn down by a separate effect keyed on `scanPhase.type`.
- Criterion 1 evidence: ScanScreen.test.tsx "still navigates exactly once when reduced motion toggles inside the 700 ms window" and "keeps the returnAfterLog fetch alive across a reduced-motion toggle, and aborts it on unmount" (both red on the old code).
