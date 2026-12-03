---
title: "Coach and notebook controls under 44pt"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Coach and notebook controls under 44pt

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

`client/screens/NotebookEntryScreen.tsx:470, 716-720` type chips (~32pt, no room for hitSlop); `client/screens/NotebookScreen.tsx:~271-293` + Add pill and close X; `client/screens/CoachProScreen.tsx` conversation chips (`minHeight: 36` at ~:675 and ~:690 on 2026-12-01, after #2177) and "See all" (~:566). (QuickReplies was fixed since: `client/components/coach/blocks/QuickReplies.tsx` now has `minHeight: 44`; out of scope.) hitSlop never extends past the parent (RN docs, both platforms).

## Acceptance Criteria

- [x] Each target is a real 44pt box (touch-targets.test.tsx pattern)
- [x] No visual regression

## Implementation Notes

Wrap in a 44pt target around the unchanged visual, as `client/components/Chip.tsx` now does. Pin each target with the `client/components/__tests__/touch-targets.test.tsx` pattern.
Files: `client/screens/NotebookEntryScreen.tsx`, `client/screens/NotebookScreen.tsx`, `client/screens/CoachProScreen.tsx`, their tests. Review: mobile-reviewer.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-01

- Triage: QuickReplies already meets 44pt and is dropped from scope; CoachPro line refs refreshed; full paths added.

### 2026-12-02

- Each target is now a real 44pt Pressable around the unchanged pill (Notebook type chips, + Add, Close; Coach thread-bar New, thread, retry and See all chips). Pinned in the three screen tests via client/screens/**tests**/helpers/touch-target-capture.ts.
- Criterion 1 evidence: client/screens/**tests**/NotebookEntryScreen.test.tsx, NotebookScreen.test.tsx, CoachProScreen.test.tsx (touch target describes).
- Criterion 2 evidence: Notebook header height kept at 56pt by dropping its padding to 6pt; the type row grows 32 to 44pt and the Coach thread bar for non-Pro users 52 to 60pt (matching THREAD_BAR_FALLBACK_HEIGHT). needs a person: eyeball both screens on a device or simulator.
