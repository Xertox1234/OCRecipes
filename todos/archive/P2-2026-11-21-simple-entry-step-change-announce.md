---
title: "Announce Simple Entry's estimate → review step change"
status: done
priority: medium
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Announce Simple Entry's estimate → review step change

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

`client/components/meal-plan/SimpleEntrySheet.tsx` (~:243-277, 444-538): when Estimate succeeds the Estimate button and input unmount and SimpleEntryReview mounts with only `snapToIndex(1)` as a signal; nothing announces the estimate, and focus lands on nothing meaningful. Same on the way back (Edit dish name). Deferred because the timing against the sheet snap animation wants a device check.

## Acceptance Criteria

- [x] After a successful estimate, screen readers hear the total (e.g. "Estimated, N kcal, M foods") or focus moves to the review heading
- [x] Edit dish name back to step 1 is announced too
- [ ] Checked with VoiceOver and TalkBack on device

## Implementation Notes

A delayed announce after the snap (announceTogether) is safest. Files: `client/components/meal-plan/SimpleEntrySheet.tsx`, its tests.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-01

- Owner triage: the code can be automated, but the PR must wait for the owner's phone check before it merges. Priority raised to medium so the auto-merge guard holds the PR (it holds every non-low PR). The executor marks the phone criterion `needs a person`.

### 2026-12-02

- Implemented: `announceAfterSnap` in SimpleEntrySheet.tsx speaks via announceTogether 400 ms after the snap ("Estimated, N kcal, M foods" / "Back to the dish name"); test added.
- Criterion 3 needs a person: VoiceOver and TalkBack check on a phone (the 400 ms delay may need tuning); hold the PR until then.
